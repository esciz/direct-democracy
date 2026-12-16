import { readVideoFile } from "@/lib/debates/video/store";

export async function GET(request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const { filename } = await params;
  const bytes = await readVideoFile(filename);
  if (!bytes) return new Response(null, { status: 404 });
  const headers = new Headers({
    "Content-Type": filename.endsWith(".mp4") ? "video/mp4" : "video/webm",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=300",
  });
  const range = request.headers.get("range");
  if (!range) {
    headers.set("Content-Length", String(bytes.length));
    return new Response(new Uint8Array(bytes), { headers });
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  const start = match?.[1] ? Number(match[1]) : Math.max(0, bytes.length - Number(match?.[2]));
  const end = match?.[1] && match[2] ? Math.min(bytes.length - 1, Number(match[2])) : bytes.length - 1;
  if (!match || start > end || !Number.isFinite(start)) {
    return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + bytes.length } });
  }
  headers.set("Content-Range", "bytes " + start + "-" + end + "/" + bytes.length);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(new Uint8Array(bytes.subarray(start, end + 1)), { status: 206, headers });
}
