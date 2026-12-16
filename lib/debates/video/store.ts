import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { del, get, put } from "@vercel/blob";
import { cookies } from "next/headers";
import { getActivePreviewContext } from "@/lib/admin-preview/context";
import { MOCK_AUTH_COOKIE } from "@/lib/auth/constants";
import { canUserCreateDebate } from "@/lib/auth/guards";
import { isGuestUser } from "@/lib/auth/session";
import { getDurableAuthUserById } from "@/lib/identity/durable-accounts";
import { resolveDurableSession } from "@/lib/identity/durable-sessions";
import { profileMediaBlobStorageIsConfigured } from "@/lib/profile/media-storage";
import { getRawCurrentSessionUser } from "@/lib/server/auth-session";
import { examples } from "./examples";
import { applyRoundChange, emptyBoard, feedFor, maxVideoBytes, RoundError, videoExtension, type Board, type Viewer } from "./rounds";

const cloud = !!process.env.VERCEL_ENV;
const folder = "debate-video/" + (process.env.VERCEL_ENV || "local");
const localPath = (file: string) => path.join(process.cwd(), ".local", folder, file);
const indexFile = "rounds-v1.json";

async function getViewer(): Promise<Viewer | null> {
  if (await getActivePreviewContext()) return null;
  const session = await resolveDurableSession((await cookies()).get(MOCK_AUTH_COOKIE)?.value);
  // Public writes must never rely on a switchable demo profile, a role preview or a verification cookie.
  const user = session ? await getDurableAuthUserById(session.accountId)
    : cloud ? null : await getRawCurrentSessionUser();
  if (!user || isGuestUser(user)) return null;
  const trusted = canUserCreateDebate(user);
  return {
    id: user.id,
    name: user.isAnonymousPublic ? (trusted ? "Trusted Citizen" : "Community member") : user.name,
    trusted,
    moderator: ["moderator", "admin", "platform_admin"].includes(user.role),
  };
}

async function readBoard(): Promise<{ board: Board; version?: string }> {
  if (!cloud) {
    const raw = await readFile(localPath(indexFile), "utf8").catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
      return null;
    });
    return { board: raw ? JSON.parse(raw) : emptyBoard() };
  }
  if (!profileMediaBlobStorageIsConfigured()) throw new Error("storage_unavailable");
  const data = await get(folder + "/" + indexFile, { access: "private", abortSignal: AbortSignal.timeout(5000) });
  if (!data) return { board: emptyBoard() };
  if (data.statusCode !== 200) throw new Error("rounds_unavailable");
  return { board: await new Response(data.stream).json(), version: data.blob.etag };
}

async function storeBoard(board: Board, version?: string) {
  const json = JSON.stringify(board);
  if (cloud) {
    // Check the version on every write. Never overwrite a concurrent vote or a filled speaker slot.
    await put(folder + "/" + indexFile, json, {
      access: "private", contentType: "application/json", addRandomSuffix: false,
      ...(version ? { allowOverwrite: true, ifMatch: version } : { allowOverwrite: false }),
    });
  } else {
    const temp = localPath(randomUUID() + ".tmp");
    await writeFile(temp, json);
    await rename(temp, localPath(indexFile));
  }
}

export async function readVideoFeed() {
  try {
    const [{ board }, viewer] = await Promise.all([readBoard(), getViewer()]);
    return {
      rounds: feedFor(board, examples, viewer),
      viewer: viewer && { name: viewer.name, trusted: viewer.trusted, moderator: viewer.moderator },
      available: true,
    };
  } catch {
    return { rounds: feedFor(emptyBoard(), examples, null), viewer: null, available: false };
  }
}

export async function readVideoFile(file: string) {
  if (!/^[a-f0-9-]{36}\.(mp4|webm)$/.test(file)) return null;
  if (!cloud) return readFile(localPath(file)).catch(() => null);
  const blob = await get(folder + "/" + file, { access: "private" });
  return blob?.statusCode === 200 ? Buffer.from(await new Response(blob.stream).arrayBuffer()) : null;
}

async function change(viewer: Viewer, data: FormData) {
  const { board, version } = await readBoard();
  const id = randomUUID();
  const file = data.get("video");
  let media: { filename: string; bytes: Buffer; type: string } | undefined;
  if (["start", "reply", "continue"].includes(String(data.get("action")))) {
    if (!viewer.trusted) throw new RoundError("Only verified Trusted Citizens can publish a clip.");
    if (!(file instanceof File) || file.size > maxVideoBytes) throw new RoundError("Choose a video up to 4 MB.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const ext = videoExtension(bytes);
    media = { filename: id + "." + ext, type: "video/" + ext, bytes };
  }
  const roundId = applyRoundChange(board, examples, viewer, data, id, media && "/api/debate-video/" + media.filename);
  if (media) {
    if (cloud) {
      await put(folder + "/" + media.filename, media.bytes, {
        access: "private", contentType: media.type, maximumSizeInBytes: maxVideoBytes, addRandomSuffix: false,
      });
    } else {
      await writeFile(localPath(media.filename), media.bytes, { flag: "wx" });
    }
  }
  try {
    await storeBoard(board, version);
  } catch (error) {
    // Only discard an upload if a rejected conditional write is certain.
    if (media && !cloud) await unlink(localPath(media.filename)).catch(() => {});
    if (media && cloud && error instanceof Error && error.name === "BlobPreconditionFailedError") {
      await del(folder + "/" + media.filename).catch(() => {});
    }
    throw error;
  }
  return { roundId, rounds: feedFor(board, examples, viewer) };
}

export async function writeVideoFeed(data: FormData) {
  const viewer = await getViewer();
  if (!viewer) throw new RoundError("Sign in with your own account to participate.");
  if (cloud) return change(viewer, data);
  await mkdir(localPath(""), { recursive: true });
  const lock = localPath("board.lock");
  await writeFile(lock, "", { flag: "wx" });
  try {
    return await change(viewer, data);
  } finally {
    await unlink(lock);
  }
}
