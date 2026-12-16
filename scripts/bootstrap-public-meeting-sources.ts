import { createHash } from "node:crypto";
import { attemptKey, browserRefreshState, saveBrowserRefresh } from "../lib/public-meetings/browser-refresh";
import { isDocumentErrorPage, validatedDocumentType } from "../lib/public-meetings/document-download";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

import { chromium, type BrowserContext, type Page, type Response } from "playwright";

type ManifestEntry = {
  providerId: string;
  sourceName: string;
  officialSourceUrl: string | null;
  downloadedAt: string | null;
  fileType: string;
  meetingDate: string | null;
  meetingTitle: string | null;
  governingBody: string | null;
  sourceKind: "agenda" | "packet" | "minutes" | "video" | "vote" | "bill" | "journal" | "rawHtml" | "apiJson";
  localPath: string;
  notes: string | null;
  parserStatus: "cached" | "parsed" | "partially_parsed" | "needs_review" | "needs_parser" | "source_missing" | "unavailable" | "skip";
};

type ManifestFailure = {
  url: string;
  label: string;
  sourceKind: ManifestEntry["sourceKind"] | null;
  reason: string;
  attemptedAt: string;
};

export type ProviderConfig = {
  id: string;
  sourceName: string;
  governingBody: string;
  officialSourceUrl: string;
  folderMap: Record<ManifestEntry["sourceKind"], string>;
  pages: Array<{
    url: string;
    sourceKind: ManifestEntry["sourceKind"];
    titleHint: string;
    notes: string;
  }>;
  includeHosts: string[];
};

type PublicMeetingSourceSeed = {
  id: string;
  name: string;
  jurisdiction: string;
  website?: string | null;
  meetingIndexUrl: string | null;
  agendaArchiveUrl?: string | null;
  minutesArchiveUrl?: string | null;
  packetArchiveUrl?: string | null;
  videoArchiveUrl?: string | null;
  discoveryUrls?: string[];
  allowedHosts?: string[];
  platformHints?: string[];
};

type SavedStats = {
  pagesSaved: number;
  filesSaved: number;
  jsonSaved: number;
  manifestEntries: number;
  skipped: number;
  failed: number;
  needsReview: number;
};

const ROOT = process.cwd();
const CACHE_ROOT = path.join(ROOT, "data/manual-sources/public-meetings");
const FORCE = process.argv.includes("--force");
const INTERACTIVE = process.argv.includes("--interactive");
const HEADED = process.argv.includes("--headed") || INTERACTIVE;
const SAVE_STORAGE_STATE = process.argv.includes("--save-storage-state") || INTERACTIVE;
const BLOCKED_RETRY = process.argv.includes("--blocked-retry") || INTERACTIVE;
const storageStateArg = process.argv.find((arg) => arg.startsWith("--storage-state="))?.split("=").slice(1).join("=");
const providerArg = process.argv.find((arg) => arg.startsWith("--provider="))?.split("=").slice(1).join("=");
const DEFAULT_STORAGE_STATE = path.join(CACHE_ROOT, "_browser-state", "public-meetings-storage-state.json");
const STORAGE_STATE = path.resolve(ROOT, storageStateArg ?? DEFAULT_STORAGE_STATE);
const MAX_LINK_DOWNLOADS_PER_PROVIDER = Number(process.env.PLAYWRIGHT_MEETING_BOOTSTRAP_MAX_DOWNLOADS ?? "16");
const MAX_DISCOVERY_PAGES_PER_PROVIDER = Number(process.env.PLAYWRIGHT_MEETING_BOOTSTRAP_MAX_PAGES ?? "5");
const MAX_DISCOVERY_DEPTH = Number(process.env.PLAYWRIGHT_MEETING_BOOTSTRAP_MAX_DEPTH ?? "2");
const SCHEDULED = process.argv.includes("--scheduled");
const ALL_SOURCE_SHARDS = process.argv.includes("--all-source-shards");
const PENDING_FIRST_PASS = process.argv.includes("--pending-first-pass");
const SCHEDULE_SHARDS = Math.max(1, Number(process.env.PLAYWRIGHT_MEETING_BOOTSTRAP_SHARDS ?? "7"));
export class BootstrapBudgetExceeded extends Error {
  constructor() { super("Scheduled browser collection time budget reached; remaining work is deferred."); }
}

export function createBootstrapBudget(durationMs: number, now = Date.now) {
  if (!Number.isFinite(durationMs) || durationMs < 0) throw new Error("Browser collection duration must be a finite non-negative number.");
  const deadline = now() + durationMs;
  const remaining = () => Math.max(0, deadline - now());
  const timeout = (cap: number) => {
    const left = remaining();
    if (left <= 0) throw new BootstrapBudgetExceeded();
    return Math.max(1, Math.min(cap, left));
  };
  return {
    remaining, timeout,
    async run<T>(operation: () => Promise<T>, cap = 45000): Promise<T> {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const duration = timeout(cap);
      const deadlineLimited = remaining() <= cap;
      try {
        return await Promise.race([operation(), new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(deadlineLimited ? new BootstrapBudgetExceeded() : new Error(`Public source operation timed out after ${duration} ms`)), duration);
        })]);
      } finally { if (timer) clearTimeout(timer); }
    },
  };
}
type BootstrapBudget = ReturnType<typeof createBootstrapBudget>;

export function scheduledBootstrapDuration(commandTimeoutMs: number, requestedMs = 720000) {
  return Math.max(1, Math.min(requestedMs, Math.max(1, commandTimeoutMs - 90000)));
}

export function orderBootstrapWork<T>(values: T[], attemptedAt: (value: T) => string | null | undefined) {
  const timestamp = (value: T) => { const time = Date.parse(attemptedAt(value) ?? ""); return Number.isFinite(time) ? time : 0; };
  return [...values].sort((left, right) => timestamp(left) - timestamp(right));
}
const nsheArchiveHost = ["nshe", "nevada", "edu"].join(".");
const nsheArchiveUrl = `https://${nsheArchiveHost}/regents/archive/`;

const CIVIC_FOLDER_MAP: Record<ManifestEntry["sourceKind"], string> = {
  agenda: "agendas",
  packet: "agenda-packets",
  minutes: "minutes",
  video: "raw-pages",
  vote: "metadata",
  bill: "metadata",
  journal: "metadata",
  rawHtml: "raw-pages",
  apiJson: "metadata",
};

const LEGISLATIVE_FOLDER_MAP: Record<ManifestEntry["sourceKind"], string> = {
  agenda: "raw-pages",
  packet: "raw-pages",
  minutes: "minutes",
  video: "raw-pages",
  vote: "votes",
  bill: "bills",
  journal: "journals",
  rawHtml: "raw-pages",
  apiJson: "metadata",
};

const BASE_PROVIDERS: ProviderConfig[] = [
  {
    id: "reno-city-council",
    sourceName: "Reno City Council",
    governingBody: "Reno City Council",
    officialSourceUrl: "https://reno.primegov.com/public/portal",
    includeHosts: ["reno.primegov.com"],
    folderMap: CIVIC_FOLDER_MAP,
    pages: [
      {
        url: "https://reno.primegov.com/public/portal",
        sourceKind: "rawHtml",
        titleHint: "Reno City Council PrimeGov public portal",
        notes: "Rendered public PrimeGov portal page. Review for City Council regular meeting archive links.",
      },
    ],
  },
  {
    id: "nv-legislature",
    sourceName: "Nevada Legislature",
    governingBody: "Nevada Legislature",
    officialSourceUrl: "https://www.leg.state.nv.us/App/Calendar/A/",
    includeHosts: ["www.leg.state.nv.us", "leg.state.nv.us"],
    folderMap: LEGISLATIVE_FOLDER_MAP,
    pages: [
      {
        url: "https://www.leg.state.nv.us/App/Calendar/A/",
        sourceKind: "agenda",
        titleHint: "Nevada Legislature meeting calendar",
        notes: "Rendered public legislative calendar page.",
      },
      {
        url: "https://www.leg.state.nv.us/App/NELIS/REL/83rd2025",
        sourceKind: "bill",
        titleHint: "Nevada Legislature 83rd Session NELIS",
        notes: "Rendered public NELIS session page for bill actions and session materials.",
      },
    ],
  },
  {
    id: "nv-senate",
    sourceName: "Nevada Senate",
    governingBody: "Nevada Senate",
    officialSourceUrl: "https://www.leg.state.nv.us/",
    includeHosts: ["www.leg.state.nv.us", "leg.state.nv.us"],
    folderMap: LEGISLATIVE_FOLDER_MAP,
    pages: [
      {
        url: "https://www.leg.state.nv.us/App/NELIS/REL/83rd2025/House/Senate",
        sourceKind: "rawHtml",
        titleHint: "Nevada Senate 83rd Session page",
        notes: "Rendered public Senate session page if available; otherwise saved for review.",
      },
      {
        url: "https://www.leg.state.nv.us/App/Legislator/A/Senate/Current",
        sourceKind: "rawHtml",
        titleHint: "Nevada Senate current public page",
        notes: "Rendered public Senate page for session/source discovery.",
      },
    ],
  },
  {
    id: "nv-assembly",
    sourceName: "Nevada Assembly",
    governingBody: "Nevada Assembly",
    officialSourceUrl: "https://www.leg.state.nv.us/",
    includeHosts: ["www.leg.state.nv.us", "leg.state.nv.us"],
    folderMap: LEGISLATIVE_FOLDER_MAP,
    pages: [
      {
        url: "https://www.leg.state.nv.us/App/NELIS/REL/83rd2025/House/Assembly",
        sourceKind: "rawHtml",
        titleHint: "Nevada Assembly 83rd Session page",
        notes: "Rendered public Assembly session page if available; otherwise saved for review.",
      },
      {
        url: "https://www.leg.state.nv.us/App/Legislator/A/Assembly/Current",
        sourceKind: "rawHtml",
        titleHint: "Nevada Assembly current public page",
        notes: "Rendered public Assembly page for session/source discovery.",
      },
    ],
  },
];

const BLOCKED_RETRY_PROVIDERS: ProviderConfig[] = [
  {
    id: "nv-governor-executive-boards",
    sourceName: "Nevada Governor Boards and Commissions",
    governingBody: "Nevada Boards and Commissions",
    officialSourceUrl: "https://gov.nv.gov/Boards/",
    includeHosts: ["gov.nv.gov"],
    folderMap: CIVIC_FOLDER_MAP,
    pages: [
      {
        url: "https://gov.nv.gov/Boards/",
        sourceKind: "rawHtml",
        titleHint: "Nevada Governor boards and commissions",
        notes: "Rendered public executive boards page for manual review and archive discovery.",
      },
    ],
  },
  {
    id: "sparks-city-council",
    sourceName: "Sparks City Council",
    governingBody: "Sparks City Council",
    officialSourceUrl: "https://www.cityofsparks.us/your_government/departments/city_clerk_and_records_management/city_council_meeting_agendas_and_minutes/index.php",
    includeHosts: ["www.cityofsparks.us", "cityofsparks.us"],
    folderMap: CIVIC_FOLDER_MAP,
    pages: [
      {
        url: "https://www.cityofsparks.us/your_government/departments/city_clerk_and_records_management/city_council_meeting_agendas_and_minutes/index.php",
        sourceKind: "rawHtml",
        titleHint: "Sparks City Council agendas and minutes",
        notes: "Rendered public Sparks agenda/minutes archive page.",
      },
    ],
  },
  {
    id: "clark-county-commission",
    sourceName: "Clark County Commission",
    governingBody: "Clark County Commission",
    officialSourceUrl: "https://clark.legistar.com/Calendar.aspx",
    includeHosts: ["clark.legistar.com"],
    folderMap: CIVIC_FOLDER_MAP,
    pages: [
      {
        url: "https://clark.legistar.com/Calendar.aspx",
        sourceKind: "rawHtml",
        titleHint: "Clark County Legistar calendar",
        notes: "Rendered public Legistar calendar page for commission meeting discovery.",
      },
    ],
  },
  {
    id: "las-vegas-city-council",
    sourceName: "Las Vegas City Council",
    governingBody: "Las Vegas City Council",
    officialSourceUrl: "https://lasvegas.primegov.com/public/portal",
    includeHosts: ["lasvegas.primegov.com"],
    folderMap: CIVIC_FOLDER_MAP,
    pages: [
      {
        url: "https://lasvegas.primegov.com/public/portal",
        sourceKind: "rawHtml",
        titleHint: "Las Vegas PrimeGov public portal",
        notes: "Rendered public PrimeGov portal page for council meeting discovery.",
      },
    ],
  },
  {
    id: "henderson-city-council",
    sourceName: "Henderson City Council",
    governingBody: "Henderson City Council",
    officialSourceUrl: "https://www.cityofhenderson.com/government/public-meeting-agendas",
    includeHosts: ["www.cityofhenderson.com", "cityofhenderson.com"],
    folderMap: CIVIC_FOLDER_MAP,
    pages: [
      {
        url: "https://www.cityofhenderson.com/government/public-meeting-agendas",
        sourceKind: "rawHtml",
        titleHint: "Henderson public meeting agendas",
        notes: "Rendered public Henderson meeting agenda archive page.",
      },
    ],
  },
  {
    id: "north-las-vegas-city-council",
    sourceName: "North Las Vegas City Council",
    governingBody: "North Las Vegas City Council",
    officialSourceUrl: "https://cityofnorthlasvegas.primegov.com/public/portal",
    includeHosts: ["cityofnorthlasvegas.primegov.com"],
    folderMap: CIVIC_FOLDER_MAP,
    pages: [
      {
        url: "https://cityofnorthlasvegas.primegov.com/public/portal",
        sourceKind: "rawHtml",
        titleHint: "North Las Vegas PrimeGov public portal",
        notes: "Rendered public PrimeGov portal page for council meeting discovery.",
      },
    ],
  },
  {
    id: "clark-county-school-district",
    sourceName: "Clark County School District Board",
    governingBody: "Clark County School District Board of Trustees",
    officialSourceUrl: "https://go.boarddocs.com/nv/ccsdlv/Board.nsf/Public",
    includeHosts: ["go.boarddocs.com"],
    folderMap: CIVIC_FOLDER_MAP,
    pages: [
      {
        url: "https://go.boarddocs.com/nv/ccsdlv/Board.nsf/Public",
        sourceKind: "rawHtml",
        titleHint: "Clark County School District BoardDocs public page",
        notes: "Rendered public BoardDocs page for board agenda and minutes discovery.",
      },
    ],
  },
  {
    id: "carson-city-school-district",
    sourceName: "Carson City School District Board",
    governingBody: "Carson City School District Board of Trustees",
    officialSourceUrl: "https://www.carsoncityschools.com/our-district/school-board",
    includeHosts: ["www.carsoncityschools.com", "drive.google.com"],
    folderMap: CIVIC_FOLDER_MAP,
    pages: [
      {
        url: "https://www.carsoncityschools.com/our-district/school-board",
        sourceKind: "rawHtml",
        titleHint: "Carson City School District official school board page",
        notes: "Official dated board calendar and linked public agenda/minutes folders. Legacy BoardDocs is not counted as coverage.",
      },
    ],
  },
  {
    id: "nshe-board-of-regents",
    sourceName: "NSHE Board of Regents",
    governingBody: "Nevada System of Higher Education Board of Regents",
    officialSourceUrl: nsheArchiveUrl,
    includeHosts: [nsheArchiveHost],
    folderMap: CIVIC_FOLDER_MAP,
    pages: [
      {
        url: nsheArchiveUrl,
        sourceKind: "rawHtml",
        titleHint: "NSHE Board of Regents archive",
        notes: "Rendered public Board of Regents archive page.",
      },
    ],
  },
];

function hostFor(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function sourceKindForSeedUrl(seed: PublicMeetingSourceSeed, url: string): ManifestEntry["sourceKind"] {
  if (url === seed.minutesArchiveUrl) return "minutes";
  if (url === seed.packetArchiveUrl) return "packet";
  if (url === seed.videoArchiveUrl) return "video";
  if (url === seed.agendaArchiveUrl) return "agenda";
  return "rawHtml";
}

function providerFromSeed(seed: PublicMeetingSourceSeed): ProviderConfig | null {
  const urls = [
    seed.meetingIndexUrl,
    seed.agendaArchiveUrl,
    seed.minutesArchiveUrl,
    seed.packetArchiveUrl,
    seed.videoArchiveUrl,
    ...(seed.discoveryUrls ?? []),
  ].filter((url, index, urls): url is string => Boolean(url) && urls.indexOf(url) === index);
  if (!urls.length) return null;
  const hosts = [...new Set([...urls, seed.website].map((url) => (url ? hostFor(url) : "")).filter(Boolean).concat(seed.allowedHosts ?? []))];
  return {
    id: seed.id,
    sourceName: seed.name,
    governingBody: seed.name,
    officialSourceUrl: seed.meetingIndexUrl ?? urls[0],
    includeHosts: hosts,
    folderMap: CIVIC_FOLDER_MAP,
    pages: urls.map((url) => ({
      url,
      sourceKind: sourceKindForSeedUrl(seed, url),
      titleHint: `${seed.name} public meeting source`,
      notes: `Rendered official ${seed.jurisdiction} meeting or discovery source from the statewide Nevada source catalog.`,
    })),
  };
}

function seedProviders() {
  try {
    const seeds = JSON.parse(readFileSync(path.join(ROOT, "data", "seed", "public-meeting-sources.json"), "utf8")) as PublicMeetingSourceSeed[];
    return seeds.map(providerFromSeed).filter((provider): provider is ProviderConfig => Boolean(provider));
  } catch {
    return [];
  }
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
}

function safeFileBase(value: string) {
  return slugify(value) || "saved-source";
}

function providerRoot(providerId: string) {
  return path.join(CACHE_ROOT, providerId);
}

function manifestPath(providerId: string) {
  return path.join(providerRoot(providerId), "manifest.json");
}

async function readManifest(providerId: string): Promise<{ entries: ManifestEntry[]; failures: ManifestFailure[]; [key: string]: unknown }> {
  const filePath = manifestPath(providerId);
  if (!existsSync(filePath)) return { entries: [], failures: [] };
  const parsed = JSON.parse(await readFile(filePath, "utf8"));
  return { ...parsed, entries: Array.isArray(parsed.entries) ? parsed.entries : [], failures: Array.isArray(parsed.failures) ? parsed.failures : [] };
}

async function writeManifest(providerId: string, manifest: { entries: ManifestEntry[]; failures?: ManifestFailure[]; [key: string]: unknown }) {
  const target = manifestPath(providerId);
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  await rename(temporary, target);
}

async function ensureProviderFolders(provider: ProviderConfig) {
  await mkdir(providerRoot(provider.id), { recursive: true });
  for (const folder of new Set(Object.values(provider.folderMap))) {
    await mkdir(path.join(providerRoot(provider.id), folder), { recursive: true });
  }
}

function relativeProviderPath(provider: ProviderConfig, sourceKind: ManifestEntry["sourceKind"], filename: string) {
  return path.join(provider.folderMap[sourceKind], filename);
}

function absoluteProviderPath(provider: ProviderConfig, localPath: string) {
  return path.join(providerRoot(provider.id), localPath);
}

async function writeIfNeeded(filePath: string, content: Buffer | string, stats: SavedStats) {
  if (existsSync(filePath) && !FORCE) {
    stats.skipped += 1;
    return false;
  }
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content);
  return true;
}

function upsertManifestEntry(manifest: { entries: ManifestEntry[] }, entry: ManifestEntry, stats: SavedStats) {
  const existingIndex = manifest.entries.findIndex((candidate) => candidate.localPath === entry.localPath);
  if (existingIndex >= 0) {
    manifest.entries[existingIndex] = { ...manifest.entries[existingIndex], ...entry };
  } else {
    manifest.entries.push(entry);
    stats.manifestEntries += 1;
  }
}

function recordManifestFailure(manifest: { failures?: ManifestFailure[] }, failure: ManifestFailure) {
  const failures = manifest.failures ?? [];
  const existingIndex = failures.findIndex((candidate) => candidate.url === failure.url && candidate.sourceKind === failure.sourceKind);
  if (existingIndex >= 0) failures[existingIndex] = failure;
  else failures.push(failure);
  manifest.failures = failures.slice(-120);
}

function inferDateFromText(value: string) {
  const text = value.replace(/\s+/g, " ");
  const iso = text.match(/\b(20\d{2})[-/](1[0-2]|0?[1-9])[-/](3[01]|[12]\d|0?[1-9])(?!\d)(?:[T\s]+(\d{1,2}):(\d{2}))?/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}${iso[4] ? `T${iso[4].padStart(2, "0")}:${iso[5] ?? "00"}:00-07:00` : "T09:00:00-07:00"}`;
  const numeric = text.match(/\b(1[0-2]|0?[1-9])[-_.\s](3[01]|[12]\d|0?[1-9])[-_.\s](20\d{2}|\d{2})\b/);
  if (numeric) {
    const year = numeric[3].length === 2 ? `20${numeric[3]}` : numeric[3];
    return `${year}-${numeric[1].padStart(2, "0")}-${numeric[2].padStart(2, "0")}T09:00:00-07:00`;
  }
  const longDate = text.match(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2},?\s+20\d{2}(?:\s+\d{1,2}:\d{2}\s*(?:AM|PM))?/i);
  if (!longDate) return null;
  const parsed = Date.parse(`${longDate[0]} GMT-0700`);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function classifyLink(url: string, label: string): ManifestEntry["sourceKind"] | null {
  const haystack = `${url} ${label}`.toLowerCase();
  if (/\bminutes?\b/.test(haystack)) return "minutes";
  if (/\bagenda\s*packet|packet|supporting\s+material|aada\b/.test(haystack)) return "packet";
  if (/\bagenda|meeting\/\d+/.test(haystack)) return "agenda";
  if (/\bjournal\b/.test(haystack)) return "journal";
  if (/\broll\s*call|vote|voting|votes\b/.test(haystack)) return "vote";
  if (/\bbill|nelis|bdrapi|legislation\b/.test(haystack)) return "bill";
  return null;
}

function isOutOfRequestedDateScope(url: string, label = "") {
  const text = `${url} ${label}`;
  if (/\b(?:75th2009|76th2011|77th2013|78th2015|79th2017|80th2019|81st2021|82nd2023)\b/i.test(text)) return true;
  const year = text.match(/\b(20\d{2})\b/)?.[1];
  return Boolean(year && Number(year) < 2024);
}

function markOutOfScopeManifestEntries(manifest: { entries: ManifestEntry[] }) {
  for (const entry of manifest.entries) {
    if (!isOutOfRequestedDateScope(`${entry.officialSourceUrl ?? ""} ${entry.localPath}`, entry.meetingTitle ?? "")) continue;
    entry.parserStatus = "skip";
    entry.notes = `${entry.notes ?? "Saved public source."} Skipped by Playwright bootstrap because it is outside the requested 2024-present collection window.`;
  }
}

function fileTypeFromUrl(url: string, contentType = "") {
  const lower = `${url} ${contentType}`.toLowerCase();
  if (lower.includes("pdf")) return "pdf";
  if (lower.includes("json")) return "json";
  if (lower.includes("xml")) return "xml";
  if (lower.includes("csv")) return "csv";
  if (lower.includes("text/plain")) return "txt";
  if (lower.includes("html")) return "html";
  const extension = path.extname(new URL(url).pathname).replace(/^\./, "").toLowerCase();
  if (extension) return extension;
  if (/boarddocs\.com/i.test(url) && /BD-GET/i.test(url)) return "json";
  return "html";
}

function filenameFor(provider: ProviderConfig, sourceKind: ManifestEntry["sourceKind"], title: string, url: string, extension: string) {
  const year = inferDateFromText(`${title} ${url}`)?.slice(0, 10) ?? "undated";
  return `${year}-${safeFileBase(title)}-${safeFileBase(new URL(url).pathname).slice(0, 32)}.${extension || "html"}`;
}

export function validateRenderedMeetingPage(html: string, status: number) {
  if (status >= 400) throw new Error(`official_page_http_${status}`);
  if (isDocumentErrorPage(Buffer.from(html))) throw new Error("official_page_challenge_or_error; source access needs review");
}

async function saveRenderedPage(provider: ProviderConfig, page: Page, pageConfig: ProviderConfig["pages"][number], manifest: { entries: ManifestEntry[] }, stats: SavedStats, budget: BootstrapBudget) {
  const response = await page.goto(pageConfig.url, { waitUntil: "domcontentloaded", timeout: budget.timeout(45000) });
  await page.waitForLoadState("networkidle", { timeout: budget.timeout(15000) }).catch(() => undefined);
  const title = (await budget.run(() => page.title())) || pageConfig.titleHint;
  const text = await page.locator("body").innerText({ timeout: budget.timeout(10000) }).catch(() => "");
  const html = await budget.run(() => page.content());
  // A challenge may have a long body and even HTTP 200. Never advance source
  // freshness or save it as public meeting evidence just because it rendered.
  validateRenderedMeetingPage(html, response?.status() ?? 0);
  const meetingDate = inferDateFromText(`${title} ${text}`);
  const filename = filenameFor(provider, pageConfig.sourceKind, title || pageConfig.titleHint, pageConfig.url, "html");
  const localPath = relativeProviderPath(provider, pageConfig.sourceKind, filename);
  const saved = await writeIfNeeded(absoluteProviderPath(provider, localPath), html, stats);
  if (saved) stats.pagesSaved += 1;
  if (!text || text.length < 200) stats.needsReview += 1;
  upsertManifestEntry(
    manifest,
    {
      providerId: provider.id,
      sourceName: provider.sourceName,
      officialSourceUrl: pageConfig.url,
      downloadedAt: new Date().toISOString(),
      fileType: "html",
      meetingDate,
      meetingTitle: title || pageConfig.titleHint,
      governingBody: provider.governingBody,
      sourceKind: pageConfig.sourceKind,
      localPath,
      notes: pageConfig.notes,
      parserStatus: text.length >= 200 ? "cached" : "needs_review",
    },
    stats,
  );
}

function sameAllowedHost(provider: ProviderConfig, rawUrl: string) {
  try {
    const parsed = new URL(rawUrl);
    if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) return false;
    const host = parsed.host;
    return (
      provider.includeHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`)) ||
      [
        "legistar.com",
        "primegov.com",
        "boarddocs.com",
        "granicus.com",
        "civicclerk.com",
        "municode.com",
        "novusagenda.com",
        "agendaquick.com",
      ].some((allowed) => host === allowed || host.endsWith(`.${allowed}`))
    );
  } catch {
    return false;
  }
}

function normalizePublicUrl(provider: ProviderConfig, rawUrl: string) {
  const url = new URL(rawUrl, provider.officialSourceUrl);
  if (url.host === "www.boarddocs.com") url.host = "go.boarddocs.com";
  url.hash = "";
  return url.toString();
}

async function discoverLinks(provider: ProviderConfig, page: Page) {
  const links = await page.$$eval("a[href]", (anchors) =>
    anchors.map((anchor) => ({
      href: (anchor as HTMLAnchorElement).href,
      label: (anchor.textContent ?? "").replace(/\s+/g, " ").trim(),
    })),
  );
  const seen = new Set<string>();
  return links
    .filter((link) => URL.canParse(link.href, provider.officialSourceUrl))
    .map((link) => ({ ...link, href: normalizePublicUrl(provider, link.href) }))
    .filter((link) => link.href && sameAllowedHost(provider, link.href))
    .filter((link) => !isOutOfRequestedDateScope(link.href, link.label))
    .map((link) => ({ ...link, sourceKind: classifyLink(link.href, link.label) }))
    .filter((link): link is { href: string; label: string; sourceKind: ManifestEntry["sourceKind"] } => Boolean(link.sourceKind))
    .filter((link) => {
      const key = `${link.sourceKind}:${link.href}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function isNavigableMeetingPage(url: string, label: string) {
  const haystack = `${url} ${label}`.toLowerCase();
  if (/^(mailto|tel|javascript):/i.test(url)) return false;
  if (/\.(?:pdf|docx?|xlsx?|csv|zip)(?:$|[?#])/i.test(url)) return false;
  if (/compileddocument|document(?:s)?\/download|viewfile|downloadfile|attachment/i.test(url)) return false;
  return /\b(meetings?|agendas?|minutes?|calendar|council|commission|commissioners|board|trustees|public[-_\s]+notices?|legislative)\b/i.test(
    haystack,
  );
}

async function discoverNavigationLinks(provider: ProviderConfig, page: Page) {
  const links = await page.$$eval("a[href]", (anchors) =>
    anchors.map((anchor) => ({
      href: (anchor as HTMLAnchorElement).href,
      label: (anchor.textContent ?? "").replace(/\s+/g, " ").trim(),
    })),
  );
  const seen = new Set<string>();
  return links
    .filter((link) => URL.canParse(link.href, provider.officialSourceUrl))
    .map((link) => ({ ...link, href: normalizePublicUrl(provider, link.href) }))
    .filter((link) => sameAllowedHost(provider, link.href) && isNavigableMeetingPage(link.href, link.label))
    .filter((link) => !isOutOfRequestedDateScope(link.href, link.label))
    .filter((link) => {
      if (seen.has(link.href)) return false;
      seen.add(link.href);
      return true;
    });
}

function detectPlatforms(value: string) {
  const text = value.toLowerCase();
  return [
    ["legistar", /\blegistar\b/],
    ["primegov", /\bprimegov\b/],
    ["boarddocs", /\bboarddocs\b/],
    ["granicus", /\bgranicus\b/],
    ["civicclerk", /\bcivicclerk\b/],
    ["onbase", /\bonbase(?:agendaonline)?\b/],
    ["municode_meetings", /\bmunicode\b/],
    ["novusagenda", /\bnovusagenda\b/],
    ["agendaquick", /\bagendaquick\b/],
    ["civicplus", /\bcivicplus\b/],
  ]
    .filter(([, pattern]) => (pattern as RegExp).test(text))
    .map(([platform]) => platform as string);
}

function meetingRecordsFromJson(body: Buffer) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString("utf8"));
  } catch {
    return [];
  }
  const records: Array<{ id: string; title: string; meetingDate: string; value: Record<string, unknown> }> = [];
  const seen = new Set<string>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    const titleValue = record.title ?? record.meetingTitle ?? record.name ?? record.committeeName ?? record.bodyName;
    const dateValue = record.dateTime ?? record.meetingDate ?? record.startDateTime ?? record.startDate ?? record.date;
    const idValue = record.id ?? record.meetingId ?? record.meetingTemplateId ?? record.eventId;
    const title = typeof titleValue === "string" ? titleValue.trim() : "";
    const meetingDate = inferDateFromText(typeof dateValue === "string" ? dateValue : "");
    if (title && meetingDate && idValue != null) {
      const key = `${idValue}:${meetingDate}:${title}`;
      if (!seen.has(key)) {
        seen.add(key);
        records.push({ id: String(idValue), title, meetingDate, value: record });
      }
    }
    Object.values(record).forEach(visit);
  };
  visit(parsed);
  return records.slice(0, 100);
}

async function fetchPublicLinkedFile(provider: ProviderConfig, context: BrowserContext, link: { href: string; label: string; sourceKind: ManifestEntry["sourceKind"] }, budget: BootstrapBudget) {
  const href = normalizePublicUrl(provider, link.href);
  const requestOptions = {
    headers: {
      "user-agent": "Direct Democracy Playwright public-record preservation",
      accept: "application/pdf,application/json,text/html,text/plain,*/*",
    },
    timeout: budget.timeout(45000),
  };
  const first = await context.request.get(href, requestOptions);
  if (first.ok() || ![408, 500, 502, 503, 504].includes(first.status())) return first;
  await first.dispose();
  await budget.run(() => new Promise((resolve) => setTimeout(resolve, 750)));
  return context.request.get(href, { ...requestOptions, timeout: budget.timeout(45000) });
}

async function saveLinkedFile(provider: ProviderConfig, context: BrowserContext, link: { href: string; label: string; sourceKind: ManifestEntry["sourceKind"] }, manifest: { entries: ManifestEntry[]; failures?: ManifestFailure[] }, stats: SavedStats, budget: BootstrapBudget) {
  const href = normalizePublicUrl(provider, link.href);
  const response = await fetchPublicLinkedFile(provider, context, { ...link, href }, budget);
  let body: Buffer;
  let contentType: string;
  try {
    if (!response.ok() || response.status() === 206) throw new Error("HTTP " + response.status() + " " + response.statusText());
    if (!sameAllowedHost(provider, response.url())) throw new Error("Unrecognized document host");
    const limit = Number(process.env.DATAOPS_MAX_DOWNLOAD_BYTES ?? 50_000_000);
    if (!Number.isSafeInteger(limit) || limit < 1 || Number(response.headers()["content-length"]) > limit) throw new Error("download_size_limit_exceeded");
    body = await budget.run(() => response.body());
    if (!body.length || body.length > limit) throw new Error("invalid_document_size");
    contentType = validatedDocumentType(body, href, response.headers()["content-type"] ?? null) ?? "";
  } finally { await response.dispose(); }
  const fileType = contentType === "application/pdf" ? "pdf" : /text\/html/i.test(contentType) ? "html" : fileTypeFromUrl(href, contentType);
  const title = link.label || new URL(href).pathname.split("/").filter(Boolean).at(-1) || provider.sourceName;
  // Different query IDs often share a label and endpoint. Preserve each
  // response immutably so a corrected PDF cannot point at stale bytes.
  const version = createHash("sha256").update(href).update("\n").update(body).digest("hex").slice(0, 20);
  const extension = ["pdf", "json", "xml", "csv", "txt"].includes(fileType) ? fileType : "html";
  const filename = filenameFor(provider, link.sourceKind, title, href, `${version}.${extension}`);
  const localPath = relativeProviderPath(provider, link.sourceKind, filename);
  const saved = await writeIfNeeded(absoluteProviderPath(provider, localPath), body, stats);
  if (saved) stats.filesSaved += 1;
  const notes = "Downloaded from a public link visible on an official source page.";
  const meetingDate = inferDateFromText(`${link.label} ${link.href}`);
  const existing = manifest.entries.find(entry => entry.officialSourceUrl === href && entry.sourceKind === link.sourceKind
    && entry.meetingDate === meetingDate && entry.notes === notes && ["needs_parser", "cached"].includes(entry.parserStatus));
  if (existing) existing.localPath = localPath;
  if (manifest.failures) manifest.failures = manifest.failures.filter(row => row.url !== href || row.sourceKind !== link.sourceKind);
  if (manifest.entries.some(entry => entry.localPath === localPath && !["needs_parser", "cached"].includes(entry.parserStatus))) return;
  upsertManifestEntry(
    manifest,
    {
      providerId: provider.id,
      sourceName: provider.sourceName,
      officialSourceUrl: href,
      downloadedAt: new Date().toISOString(),
      fileType,
      meetingDate,
      meetingTitle: title,
      governingBody: provider.governingBody,
      sourceKind: link.sourceKind,
      localPath,
      notes,
      parserStatus: fileType === "pdf" ? "needs_parser" : "cached",
    },
    stats,
  );
}

function shouldCaptureJson(provider: ProviderConfig, url: string, contentType: string) {
  return sameAllowedHost(provider, url) && /\bjson\b/i.test(contentType) && !/sockjs|hot-update|_next|favicon/i.test(url);
}

export async function collectProvider(provider: ProviderConfig, context: BrowserContext, budget: BootstrapBudget) {
  await ensureProviderFolders(provider);
  const manifest = await readManifest(provider.id);
  const rotation = browserRefreshState(ROOT)[provider.id];
  const attempts = { ...rotation?.attempts };
  const previousCollection = (manifest.collection ?? {}) as { lastSucceededAt?: string | null };
  const startedAt = new Date().toISOString();
  if (FORCE) {
    manifest.failures = [];
    manifest.entries = manifest.entries.filter(
      (entry) => entry.notes !== "Expanded from a dated public meeting record returned by an official page JSON response.",
    );
  }
  const stats: SavedStats = { pagesSaved: 0, filesSaved: 0, jsonSaved: 0, manifestEntries: 0, skipped: 0, failed: 0, needsReview: 0 };
  const page = await context.newPage();
  const capturedJson = new Set<string>();
  const discoveredPlatforms = new Set<string>();
  const visitedPages = new Set<string>();
  const downloadedLinks = new Set<string>();
  const deferredLinks = new Set<string>();
  let successfulPages = 0;
  let budgetReached = false;
  let acceptingResponses = true;
  const responseTasks = new Set<Promise<void>>();
  const pageAttempts: Record<string, string> = { ...((manifest.collection as { pageAttempts?: Record<string, string> } | undefined)?.pageAttempts ?? {}) };
  const checkpoint = async (status: "running" | "partial" | "completed") => {
    const lastSucceededAt = successfulPages > 0 ? new Date().toISOString() : previousCollection.lastSucceededAt ?? rotation?.lastSucceededAt ?? null;
    manifest.collection = {
      ...previousCollection,
      lastAttemptedAt: startedAt,
      lastSucceededAt,
      updatedAt: new Date().toISOString(), status, budgetReached,
      pagesVisited: visitedPages.size, pagesSucceeded: successfulPages,
      linkedFilesAttempted: downloadedLinks.size, publicJsonResponsesCaptured: capturedJson.size,
      linkedFilesDeferred: deferredLinks.size,
      failuresThisAttempt: stats.failed, pageAttempts,
      discoveredPlatforms: [...discoveredPlatforms].sort(),
      strategy: ["rendered_browser_discovery", "trusted_platform_handoff", "official_link_following", "public_json_capture", "linked_document_download"],
    };
    await writeManifest(provider.id, manifest);
    await saveBrowserRefresh(ROOT, provider.id, {
      lastAttemptedAt: startedAt, lastSucceededAt, attempts,
      pagesVisited: visitedPages.size, pagesSucceeded: successfulPages, failuresThisAttempt: stats.failed,
    });
  };
  await checkpoint("running");
  const captureResponse = (response: Response) => {
    const task = (async () => {
      try {
      if (!acceptingResponses || budget.remaining() <= 0) return;
      const url = response.url();
      const contentType = response.headers()["content-type"] ?? "";
      if (!response.ok() || !shouldCaptureJson(provider, url, contentType) || capturedJson.has(url)) return;
      capturedJson.add(url);
      const body = await budget.run(() => response.body());
      if (!acceptingResponses || budget.remaining() <= 0) return;
      const filename = filenameFor(provider, "apiJson", `api-json-${capturedJson.size}`, url, "json");
      const localPath = relativeProviderPath(provider, "apiJson", filename);
      const saved = await writeIfNeeded(absoluteProviderPath(provider, localPath), body, stats);
      if (saved) stats.jsonSaved += 1;
      upsertManifestEntry(
        manifest,
        {
          providerId: provider.id,
          sourceName: provider.sourceName,
          officialSourceUrl: url,
          downloadedAt: new Date().toISOString(),
          fileType: "json",
          meetingDate: inferDateFromText(url),
          meetingTitle: `${provider.sourceName} public JSON response`,
          governingBody: provider.governingBody,
          sourceKind: "apiJson",
          localPath,
          notes: "Captured from a public JSON response loaded naturally by the official page.",
          parserStatus: "cached",
        },
        stats,
      );
      for (const meetingRecord of meetingRecordsFromJson(body)) {
        const meetingFilename = `${meetingRecord.meetingDate.slice(0, 10)}-api-meeting-${safeFileBase(meetingRecord.id)}-${safeFileBase(meetingRecord.title).slice(0, 48)}.json`;
        const meetingLocalPath = relativeProviderPath(provider, "apiJson", meetingFilename);
        const meetingSaved = await writeIfNeeded(
          absoluteProviderPath(provider, meetingLocalPath),
          `${JSON.stringify(meetingRecord.value, null, 2)}\n`,
          stats,
        );
        if (meetingSaved) stats.jsonSaved += 1;
        upsertManifestEntry(
          manifest,
          {
            providerId: provider.id,
            sourceName: provider.sourceName,
            officialSourceUrl: url,
            downloadedAt: new Date().toISOString(),
            fileType: "json",
            meetingDate: meetingRecord.meetingDate,
            meetingTitle: meetingRecord.title,
            governingBody: meetingRecord.title.replace(/\s+meetings?$/i, "").trim() || provider.governingBody,
            sourceKind: "apiJson",
            localPath: meetingLocalPath,
            notes: "Expanded from a dated public meeting record returned by an official page JSON response.",
            parserStatus: "cached",
          },
          stats,
        );
      }
      } catch {
        stats.failed += 1;
      }
    })();
    responseTasks.add(task);
    void task.finally(() => responseTasks.delete(task));
  };
  page.on("response", captureResponse);

  const pageAttempt = (url: string) => pageAttempts[url] ?? attempts[attemptKey("page", url)];
  const queue = orderBootstrapWork(provider.pages, (config) => pageAttempt(config.url)).map((pageConfig) => ({ pageConfig, depth: 0 }));
  while (queue.length && visitedPages.size < MAX_DISCOVERY_PAGES_PER_PROVIDER) {
    if (budget.remaining() <= 0) { budgetReached = true; break; }
    const next = queue.shift();
    if (!next || visitedPages.has(next.pageConfig.url)) continue;
    const { pageConfig, depth } = next;
    visitedPages.add(pageConfig.url);
    pageAttempts[pageConfig.url] = new Date().toISOString();
    attempts[attemptKey("page", pageConfig.url)] = pageAttempts[pageConfig.url];
    try {
      await saveRenderedPage(provider, page, pageConfig, manifest, stats, budget);
      successfulPages += 1;
      await checkpoint("running");
      const pageContent = await budget.run(() => page.content());
      for (const platform of detectPlatforms(`${page.url()} ${pageContent}`)) discoveredPlatforms.add(platform);
      const links = orderBootstrapWork(await budget.run(() => discoverLinks(provider, page)), (link) => {
        const failure = manifest.failures.find((candidate) => candidate.url === link.href);
        const saved = manifest.entries.find((entry) => entry.officialSourceUrl === link.href);
        return [failure?.attemptedAt, saved?.downloadedAt, attempts[attemptKey("link", link.href)]].filter(Boolean).sort().at(-1);
      });
      for (const link of links) {
        if (downloadedLinks.has(link.href)) continue;
        if (budget.remaining() <= 0 || downloadedLinks.size >= MAX_LINK_DOWNLOADS_PER_PROVIDER) {
          if (budget.remaining() <= 0) budgetReached = true;
          deferredLinks.add(link.href);
          continue;
        }
        downloadedLinks.add(link.href);
        attempts[attemptKey("link", link.href)] = new Date().toISOString();
        deferredLinks.delete(link.href);
        for (const platform of detectPlatforms(link.href)) discoveredPlatforms.add(platform);
        await saveLinkedFile(provider, context, link, manifest, stats, budget).catch((error) => {
          if (error instanceof BootstrapBudgetExceeded) budgetReached = true;
          stats.failed += 1;
          recordManifestFailure(manifest, {
            url: normalizePublicUrl(provider, link.href),
            label: link.label,
            sourceKind: link.sourceKind,
            reason: error instanceof Error ? error.message : String(error),
            attemptedAt: new Date().toISOString(),
          });
        });
        await checkpoint("running");
      }
      if (depth < MAX_DISCOVERY_DEPTH) {
        const navigationLinks = orderBootstrapWork(await budget.run(() => discoverNavigationLinks(provider, page)), (link) => pageAttempt(link.href));
        for (const link of navigationLinks) {
          if (visitedPages.has(link.href) || queue.some((entry) => entry.pageConfig.url === link.href)) continue;
          queue.push({
            depth: depth + 1,
            pageConfig: {
              url: link.href,
              sourceKind: classifyLink(link.href, link.label) ?? "rawHtml",
              titleHint: link.label || `${provider.sourceName} discovered meeting page`,
              notes: `Discovered from a public link on an official ${provider.sourceName} source page.`,
            },
          });
        }
      }
    } catch (error) {
      if (error instanceof BootstrapBudgetExceeded) budgetReached = true;
      stats.failed += 1;
      recordManifestFailure(manifest, {
        url: pageConfig.url,
        label: pageConfig.titleHint,
        sourceKind: pageConfig.sourceKind,
        reason: error instanceof Error ? error.message : String(error),
        attemptedAt: new Date().toISOString(),
      });
      console.error(`[${provider.id}] failed ${pageConfig.url}:`, error instanceof Error ? error.message : String(error));
    }
    await checkpoint("running");
  }
  page.off("response", captureResponse);
  try { await budget.run(() => Promise.allSettled([...responseTasks])); }
  catch (error) {
    if (error instanceof BootstrapBudgetExceeded) budgetReached = true;
    else stats.failed += 1;
  }
  acceptingResponses = false;
  await page.close().catch(() => undefined);
  await Promise.allSettled([...responseTasks]);
  markOutOfScopeManifestEntries(manifest);
  await checkpoint(budgetReached || queue.length || deferredLinks.size ? "partial" : "completed");
  return stats;
}

export function providersForRun(rotation: ReturnType<typeof browserRefreshState>, requestedProvider = providerArg) {
  const includeAllNevada = process.argv.includes("--all-nevada");
  const seeded = includeAllNevada ? seedProviders() : [];
  if (!BLOCKED_RETRY && !includeAllNevada && !requestedProvider) return BASE_PROVIDERS;
  const byId = new Map<string, ProviderConfig>();
  for (const provider of [...seeded, ...BLOCKED_RETRY_PROVIDERS, ...BASE_PROVIDERS]) byId.set(provider.id, provider);
  let providers = [...byId.values()];
  if (requestedProvider) {
    const selected = providers.filter((provider) => provider.id === requestedProvider);
    if (!selected.length) throw new Error(`Unknown public meeting provider: ${requestedProvider}`);
    return selected;
  }
  if (PENDING_FIRST_PASS) {
    providers = providers.filter((provider) => {
      const manifest = existsSync(manifestPath(provider.id))
        ? (JSON.parse(readFileSync(manifestPath(provider.id), "utf8")) as { collection?: { lastAttemptedAt?: string | null } })
        : null;
      return !manifest?.collection?.lastAttemptedAt && !rotation[provider.id]?.lastAttemptedAt;
    });
    console.log(`Pending first advanced collection pass: ${providers.length} providers`);
  }
  if (SCHEDULED && !ALL_SOURCE_SHARDS) {
    const currentShard = Math.floor(Date.now() / 86_400_000) % SCHEDULE_SHARDS;
    providers = providers.filter((provider) => {
      let hash = 0;
      for (const character of provider.id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
      return hash % SCHEDULE_SHARDS === currentShard;
    });
    console.log(`Scheduled advanced collection shard ${currentShard + 1}/${SCHEDULE_SHARDS}: ${providers.length} providers`);
  }
  if (SCHEDULED && ALL_SOURCE_SHARDS) console.log(`Manual catch-up selects all ${providers.length} providers; scheduled time budgets and oldest-attempt ordering still apply.`);
  return providers;
}

async function pauseForInteractiveSession(context: BrowserContext, providers: ProviderConfig[]) {
  if (!INTERACTIVE) return;
  const rl = createInterface({ input, output });
  const page = await context.newPage();
  const firstUrl = providers[0]?.officialSourceUrl ?? "about:blank";
  await page.goto(firstUrl, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => undefined);
  console.log(`Interactive public-record bootstrap opened ${firstUrl}`);
  console.log("Complete any normal browser session step, then press Enter in terminal to continue.");
  await rl.question("");
  rl.close();
  await page.close().catch(() => undefined);
}

async function main() {
  const rotation = browserRefreshState(ROOT);
  const providers = orderBootstrapWork(providersForRun(rotation), (provider) => {
    if (rotation[provider.id]) return rotation[provider.id].lastAttemptedAt;
    try {
      return JSON.parse(readFileSync(manifestPath(provider.id), "utf8")).collection?.lastAttemptedAt;
    } catch { return null; }
  });
  if (!providers.length) { console.log("No browser collection providers are due in this scheduled shard."); return; }
  const duration = SCHEDULED ? scheduledBootstrapDuration(
    Number(process.env.DATAOPS_COMMAND_TIMEOUT_MS ?? 900000),
    Number(process.env.PLAYWRIGHT_MEETING_BOOTSTRAP_MAX_DURATION_MS ?? 720000),
  ) : Number(process.env.PLAYWRIGHT_MEETING_BOOTSTRAP_MAX_DURATION_MS ?? 86400000);
  const budget = createBootstrapBudget(duration);
  const providerDuration = Number(process.env.PLAYWRIGHT_MEETING_BOOTSTRAP_PROVIDER_DURATION_MS ?? (SCHEDULED ? 180000 : duration));
  await mkdir(path.dirname(STORAGE_STATE), { recursive: true });
  const browser = await chromium.launch({ headless: !HEADED, timeout: budget.timeout(45000) });
  const context = await browser.newContext({
    acceptDownloads: true,
    ...(existsSync(STORAGE_STATE) ? { storageState: STORAGE_STATE } : {}),
  });
  const totals: SavedStats = { pagesSaved: 0, filesSaved: 0, jsonSaved: 0, manifestEntries: 0, skipped: 0, failed: 0, needsReview: 0 };
  try {
    await pauseForInteractiveSession(context, providers);
    if (SAVE_STORAGE_STATE) {
      await context.storageState({ path: STORAGE_STATE });
      console.log(`Saved Playwright storage state: ${path.relative(ROOT, STORAGE_STATE)}`);
    }
    for (const provider of providers) {
      if (budget.remaining() <= 0) {
        console.log(`Browser collection time budget reached; ${providers.slice(providers.indexOf(provider)).map((row) => row.id).join(", ")} remain due.`);
        break;
      }
      console.log(`Collecting ${provider.sourceName}...`);
      const stats = await collectProvider(provider, context, createBootstrapBudget(Math.min(providerDuration, budget.remaining())));
      for (const key of Object.keys(totals) as Array<keyof SavedStats>) totals[key] += stats[key];
      console.log(
        `- ${provider.id}: pages=${stats.pagesSaved} files=${stats.filesSaved} json=${stats.jsonSaved} manifest=${stats.manifestEntries} skipped=${stats.skipped} failed=${stats.failed} needsReview=${stats.needsReview}`,
      );
    }
    if (SAVE_STORAGE_STATE) await context.storageState({ path: STORAGE_STATE });
  } finally {
    await context.close();
    await browser.close();
  }
  console.log("Playwright public meeting bootstrap complete");
  console.log(`Pages saved: ${totals.pagesSaved}`);
  console.log(`PDF/files saved: ${totals.filesSaved}`);
  console.log(`JSON responses saved: ${totals.jsonSaved}`);
  console.log(`Manifest entries created: ${totals.manifestEntries}`);
  console.log(`Skipped existing files: ${totals.skipped}`);
  console.log(`Failed downloads/pages: ${totals.failed}`);
  console.log(`Needs review: ${totals.needsReview}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
