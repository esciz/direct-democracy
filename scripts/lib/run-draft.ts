import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const maxRequests = 10;
function requireCheck(valid: unknown, message: string): asserts valid {
  if (!valid) throw new Error(message);
}

// Paid, explicit CLI mode only. The caller provides a separate cache for each pilot.
// Reserve before sending, revalidate both live responses and successful cache hits.
export async function runDraft<T>(
  plan: { key: string; bytes: number; request: object }, directory: string, key: string,
  validate: (raw: unknown) => T, send: typeof fetch = fetch,
): Promise<T> {
  requireCheck(/^[a-f0-9]{64}$/.test(plan.key), "Invalid evidence fingerprint");
  requireCheck(plan.bytes <= 40000, "Evidence exceeds the 40,000-byte pilot request limit. Review locally.");
  const target = join(directory, plan.key + ".json");
  if (existsSync(target)) return validate(JSON.parse(readFileSync(target, "utf8")));
  requireCheck(key.trim(), "OPENAI_API_KEY is required only for --generate");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  let reserved = false;
  for (let i = 1; i <= maxRequests; i++) {
    try {
      writeFileSync(join(directory, "request-" + i), plan.key, { flag: "wx", mode: 0o600 });
      reserved = true;
      break;
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
  }
  requireCheck(reserved, "Local pilot has used all ten request slots");
  const response = await send("https://api.openai.com/v1/responses", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(65000),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key }, body: JSON.stringify(plan.request),
  });
  requireCheck(response.ok, "Model request failed with HTTP " + response.status);
  const result = await response.json() as { status?: string; output?: Array<{ type: string; content?: Array<{ type: string; text?: string }> }> };
  const parts = result.output?.filter(row => row.type === "message").flatMap(row => row.content ?? []) ?? [];
  requireCheck(result.status === "completed" && parts.length === 1 && parts[0].type === "output_text" && parts[0].text, "Refused or incomplete model response");
  const draft = validate(JSON.parse(parts[0].text));
  writeFileSync(target, JSON.stringify(draft), { mode: 0o600, flag: "wx" });
  return draft;
}
