import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

const GENERATED_DIR = path.join(process.cwd(), "data", "generated");
const OUTPUT_PATH = path.join(GENERATED_DIR, "dataops-ocr-capabilities.json");

const tools = ["pdfinfo", "pdftotext", "pdftoppm", "tesseract", "ocrmypdf"] as const;

function detect(command: string) {
  try {
    // `command` is a shell builtin on Linux, not an executable. Pass the fixed
    // tool name as a positional argument so detection also works on workers.
    const binaryPath = execFileSync("/bin/sh", ["-c", 'command -v "$1"', "ocr-tool-detection", command], { encoding: "utf8", timeout: 3000 }).trim();
    let version: string | null = null;
    try {
      const output = execFileSync(binaryPath, [command === "tesseract" || command === "ocrmypdf" ? "--version" : "-v"], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"] });
      version = output.split("\n")[0]?.trim() || null;
    } catch (error) {
      const stderr = error && typeof error === "object" && "stderr" in error ? String((error as { stderr?: Buffer | string }).stderr ?? "") : "";
      version = stderr.split("\n")[0]?.trim() || null;
    }
    return { command, available: true, path: binaryPath, version };
  } catch {
    return { command, available: false, path: null, version: null };
  }
}

const generatedAt = new Date().toISOString();
const records = tools.map((tool) => detect(tool));
const byCommand = new Map(records.map((record) => [record.command, record.available]));
const canRunPageOcr = Boolean(byCommand.get("pdfinfo") && byCommand.get("pdftoppm") && byCommand.get("tesseract"));
const audit = {
  generatedAt,
  tools: records,
  capabilities: {
    canInspectPdfPages: Boolean(byCommand.get("pdfinfo")),
    canExtractNativePdfText: Boolean(byCommand.get("pdftotext")),
    canRenderPdfPages: Boolean(byCommand.get("pdftoppm")),
    canRunTesseract: Boolean(byCommand.get("tesseract")),
    canRunOcrMyPdf: Boolean(byCommand.get("ocrmypdf")),
    canRunPageOcr,
  },
  limits: {
    maxFileSizeBytes: Number(process.env.DATAOPS_OCR_MAX_FILE_SIZE_BYTES ?? 50_000_000),
    maxPagesPerDocument: Number(process.env.DATAOPS_OCR_MAX_PAGES ?? 10),
    subprocessTimeoutMs: Number(process.env.DATAOPS_OCR_TIMEOUT_MS ?? 30_000),
  },
  installHint: canRunPageOcr ? null : "Install Poppler utilities and Tesseract, then rerun npm run meetings:documents:ocr.",
};

writeFileSync(OUTPUT_PATH, `${JSON.stringify(audit, null, 2)}\n`);
console.log(`Generated OCR capability audit at ${OUTPUT_PATH}`);
console.log(JSON.stringify(audit.capabilities, null, 2));
