import { createHash, randomUUID } from "node:crypto";
import { canUserCommentOnPosts } from "@/lib/auth/guards";
import type { UserRole } from "@/types/domain";

export const MAX_COMMENTS_PER_USER_PER_POST = 3;
export type LocalComment = {
  id: string; postId: string; authorKey: string; content: string; mediaUrl?: string; createdAt: string;
};

export function validCommentTarget(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,150}$/.test(value);
}

function safeLink(text: unknown) {
  if (typeof text !== "string" || text.length > 1024 || !URL.canParse(text)) return undefined;
  const url = new URL(text);
  if (!["https:", "http:"].includes(url.protocol) || !url.hostname || url.username || url.password) return undefined;
  return url.href;
}

// This only separates local per-member limits. A browser cookie is editable
// and must never establish authorship, profile visibility or reputation.
function key(postId: string, profileId: string) {
  return createHash("sha256").update(JSON.stringify([postId, profileId])).digest("hex").slice(0, 32);
}

export function parseLocalComments(raw: string | undefined): LocalComment[] {
  if (!raw) return [];
  try {
    const stored = JSON.parse(raw);
    if (!Array.isArray(stored)) return [];
    return stored.flatMap((item): LocalComment[] => {
      if (!item || !validCommentTarget(item.postId) || typeof item.id !== "string" || typeof item.content !== "string"
        || typeof item.createdAt !== "string" || !Number.isFinite(Date.parse(item.createdAt))) return [];
      const authorKey = typeof item.userId === "string" ? key(item.postId, item.userId) : item.authorKey;
      if (typeof authorKey !== "string" || !/^[a-f0-9]{32}$/.test(authorKey)) return [];
      return [{
        id: item.id, postId: item.postId, authorKey, content: item.content,
        mediaUrl: safeLink(item.mediaUrl), createdAt: new Date(item.createdAt).toISOString(),
      }];
    });
  } catch { return []; }
}

export function previewComment(comment: LocalComment) {
  return {
    id: key(comment.postId, comment.id), content: comment.content,
    ...(comment.mediaUrl ? { mediaUrl: comment.mediaUrl } : {}), createdAt: comment.createdAt,
  };
}

type Author = { id: string; role: UserRole };
export function prepareComment(form: FormData, member: Author | null, targetExists: boolean, stored: LocalComment[]) {
  if (!member || !canUserCommentOnPosts(member)) return { error: "denied" } as const;
  const postId = form.get("postId"), body = form.get("content"), attachment = form.get("mediaUrl") ?? "";
  if (!targetExists || !validCommentTarget(postId) || typeof body !== "string" || typeof attachment !== "string"
      || ["userId", "authorId", "authorRole", "authorName", "accountId", "profileUserId"].some(field => form.has(field))) {
    return { error: "invalid" } as const;
  }
  const content = body.normalize("NFC").trim();
  const mediaUrl = safeLink(attachment.trim());
  if (attachment.trim() && !mediaUrl) return { error: "media" } as const;
  if (!mediaUrl && !content) return { error: "empty" } as const;
  if (!mediaUrl && content.length < 8) return { error: "short" } as const;
  if (content.length > 280) return { error: "long" } as const;
  if (/[\u0000-\u0008\u202a-\u202e]/u.test(content)) return { error: "invalid" } as const;

  const authorKey = key(postId, member.id);
  const count = stored.filter(c => c.postId === postId && c.authorKey === authorKey).length;
  if (count >= MAX_COMMENTS_PER_USER_PER_POST) return { error: "limit" } as const;
  const next: LocalComment = { id: randomUUID(), postId, authorKey, content, mediaUrl, createdAt: new Date().toISOString() };
  const cookie = JSON.stringify([next, ...stored]);
  // Never evict prior comments or report success for a cookie the browser will discard.
  if (encodeURIComponent(cookie).length > 3900) return { error: "full" } as const;
  return { cookie } as const;
}

export function commentDestination(form: FormData, error?: string) {
  const postId = form.get("postId");
  const raw = form.get("returnPath");
  const destination = typeof raw === "string" ? raw.split("#")[0] : "";
  const detail = validCommentTarget(postId) && ["/posts/" + postId, "/news/" + postId].includes(destination);
  const list = /^\/(?:posts|feed)(?:\?view=(?:forYou|reliable|discussed))?$/.test(destination);
  const path = detail || list ? destination : "/posts";
  return path + (path.includes("?") ? "&" : "?") + (error ? "commentError=" + encodeURIComponent(error) : "comment=success");
}
