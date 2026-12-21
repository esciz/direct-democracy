import "server-only";
import { prisma } from "@/lib/prisma";
import { publicNames } from "@/lib/participation/member";
import { publicCitation } from "@/lib/statements/ratings";
import { statementHref, type CivicStatement } from "@/lib/statements/subject";
import type { Round, Side } from "./rounds";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { del, get, put } from "@vercel/blob";
import { privateBlobForUpdate } from "@/lib/private-blob";
import { getVoiceAccess } from "@/lib/voices/access";
import { profileMediaBlobStorageIsConfigured } from "@/lib/profile/media-storage";
import { examples } from "./examples";
import { applyRoundChange, emptyBoard, feedFor, maxVideoBytes, RoundError, videoExtension, type Board, type Viewer } from "./rounds";

const cloud = !!process.env.VERCEL_ENV;
const folder = "debate-video/" + (process.env.VERCEL_ENV || "local");
const localPath = (file: string) => path.join(process.cwd(), ".local", folder, file);
const indexFile = "rounds-v1.json";

async function getViewer(): Promise<Viewer | null> {
  const actor = await getVoiceAccess();
  if (!actor) return null;
  return {
    id: actor.accountId,
    name: actor.anonymous ? (actor.trusted ? "Trusted voice" : "Community member") : actor.name,
    trusted: actor.trusted, moderator: actor.moderator,
  };
}

async function readBoard(forUpdate=false): Promise<{ board: Board; version?: string }> {
  if (!cloud) {
    const raw = await readFile(localPath(indexFile), "utf8").catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
      return null;
    });
    return { board: raw ? JSON.parse(raw) : emptyBoard() };
  }
  if (!profileMediaBlobStorageIsConfigured()) throw new Error("storage_unavailable");
  if (forUpdate) {
    const current = await privateBlobForUpdate(folder + "/" + indexFile);
    return current ? { board: await new Response(current.stream).json(), version: current.etag } : { board: emptyBoard() };
  }
  const data = await get(folder + "/" + indexFile, { access: "private", useCache: false, abortSignal: AbortSignal.timeout(5000) });
  if (!data) return { board: emptyBoard() };
  if (data.statusCode !== 200) throw new Error("rounds_unavailable");
  return { board: await new Response(data.stream).json() };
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

function transcript(round: Round, side: Side, profileId?: string, name?: string): CivicStatement | undefined {
  const clip = round.clips[side];
  if (round.sample || !clip?.publishedAt || !profileId || !name || ["Community member", "Trusted voice"].includes(clip.speaker)) return;
  return {
    kind: "video", key: round.id + "." + side, text: clip.transcript, form: "original",
    authorId: profileId, author: name, date: clip.publishedAt, context: "Video transcript · " + round.question,
    href: "/debates?round=" + encodeURIComponent(round.id), source: clip.source ? publicCitation(clip.source) ?? undefined : undefined,
  };
}

async function speakers(ids: string[]) {
  const people = new Map<string, { id: string; name: string }>();
  if (!ids.length) return people;
  const rows = await prisma.identityAccount.findMany({
    where: { id: { in: ids }, status: "active", disabledAt: null }, select: { id: true, userId: true },
  }).catch(() => []);
  const names = await publicNames(rows.flatMap(r => r.userId ? [r.userId] : []));
  for (const row of rows) {
    const name = row.userId && names.get(row.userId);
    if (row.userId && name) people.set(row.id, { id: row.userId, name });
  }
  return people;
}

export async function resolveVideoStatement(key: string) {
  const [id, side, extra] = key.split(".");
  if ((side !== "a" && side !== "b") || extra !== undefined) return;
  const { board } = await readBoard();
  const entry = board.entries.find(e => e.round.id === id);
  const owner = entry?.speakers[side];
  if (!owner || !entry) return;
  const actor = (await speakers([owner])).get(owner);
  const item = transcript(entry.round, side, actor?.id, actor?.name);
  return item && { ...item, ownerIds: [owner] };
}

// Re-evaluate display names before rendering. Never persist display links or
// substitute an account name for a clip originally published anonymously.
async function displayFeed(board: Board, viewer: Viewer | null) {
  const ids = new Set<string>(board.comments.map(c => c.author));
  for (const e of board.entries) for (const id of Object.values(e.speakers)) if (id) ids.add(id);
  const people = await speakers([...ids]);
  for (const entry of board.entries) for (const side of ["a", "b"] as const) {
    const clip = entry.round.clips[side];
    if (!clip) continue;
    const person = people.get(entry.speakers[side] ?? "");
    const statement = transcript(entry.round, side, person?.id, person?.name);
    if (statement) clip.checkHref = statementHref(statement);
    clip.speaker = person && !["Community member", "Trusted voice"].includes(clip.speaker) ? person.name : "Trusted voice";
  }
  for (const c of board.comments) {
    const name = people.get(c.author)?.name;
    c.name = name && !["Community member", "Trusted voice"].includes(c.name) ? name : "Community member";
  }
  return feedFor(board, examples, viewer);
}

export async function publicVideoWork(people: Map<string, string>, names: Map<string, string>) {
  const { board } = await readBoard();
  return board.entries.flatMap(({ round, speakers }) => (["a", "b"] as const).flatMap(side => {
    const profileId = people.get(speakers[side] ?? "");
    const statement = transcript(round, side, profileId, names.get(profileId ?? ""));
    if (!statement?.date || !profileId) return [];
    return [{ kind: "Video" as const, profileId, title: round.question, text: statement.text,
      date: statement.date, href: statement.href, statement }];
  }));
}

export async function readVideoFeed() {
  try {
    const [{ board }, viewer] = await Promise.all([readBoard(), getViewer().catch(() => null)]);
    return {
      rounds: await displayFeed(board, viewer),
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
  const { board, version } = await readBoard(true);
  const id = randomUUID();
  const file = data.get("video");
  let media: { filename: string; bytes: Buffer; type: string } | undefined;
  if (["start", "reply", "continue"].includes(String(data.get("action")))) {
    if (!viewer.trusted) throw new RoundError("Publishing a clip requires current trusted voice access.");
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
  return { roundId, rounds: await displayFeed(board, viewer) };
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
