import { join } from "node:path";
import { loadCarsonEvidence } from "./lib/carson-brief-evidence";
import { generateInterpretation, prepareInterpretation, validateDraft } from "./lib/carson-interpretation";
import { examples } from "./fixtures/carson-brief-examples";

async function main() {
  const [date, item, mode = "--inspect", ...extra] = process.argv.slice(2);
  if (!/^20\d\d-\d\d-\d\d$/.test(date) || !/^\d{1,2}\.[a-z]$/.test(item) ||
    extra.length || !["--inspect", "--example", "--generate"].includes(mode)) {
    throw new Error("Use npm run carson:brief -- YYYY-MM-DD 17.a [--inspect|--example|--generate]");
  }
  const source = await loadCarsonEvidence(date, item);
  const plan = prepareInterpretation(source);
  const report = {
    meeting: source.meetingId, date, item,
    sources: source.pages.map(({id, role, url, page, sha256}) => ({id, role, page, sha256, url: url.split("#")[0] + "#page=" + page})),
    requestBytes: plan.bytes, model: plan.request.model, fingerprint: plan.key,
  };
  if (mode === "--inspect") {
    console.log(JSON.stringify({ ...report, mode: "offline", evidence: JSON.parse(plan.request.input).pages }, null, 2));
    return;
  }
  if (mode === "--example" && (date !== "2026-03-19" || !examples[item])) throw new Error("No editorial example for this item");
  const draft = mode === "--example" ? validateDraft(source, examples[item]) :
    await generateInterpretation(source, join(process.cwd(), ".local/carson-interpretation"), process.env.OPENAI_API_KEY ?? "");
  console.log(JSON.stringify({ ...report, mode: mode === "--example" ? "editorial_example" : "model_draft",
    status: "needs_human_review", ...draft }, null, 2));
}
main().catch(error => {
  console.error(error instanceof SyntaxError ? "Invalid model response or archive JSON" : error.message);
  process.exitCode = 1;
});
