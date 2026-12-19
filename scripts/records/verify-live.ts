import "../../lib/env/load-local-env";
import { reviewedCases, timelineAreas, timelineDigest, timelineUrl } from "../../lib/financials/timelines";
import { readRuntime, runtimeDigest } from "../../lib/financials/nevada-records";

async function verify() {
  const origin = process.argv[2] ?? process.env.DIRECT_DEMOCRACY_PUBLIC_URL;
  if (!origin || !/^(https:\/\/|http:\/\/127\.0\.0\.1:\d+$)/.test(origin)) throw new Error("Missing site URL");
  const runtime = readRuntime();
  if (!runtime) throw new Error("Cannot verify a missing or obsolete Nevada records candidate");
  const response = await fetch(new URL("/records", origin), {
    cache: "no-store", signal: AbortSignal.timeout(20000),
  });
  const digest = runtimeDigest(runtime);
  if (!response.ok || !(await response.text()).includes('data-records-digest="' + digest + '"')) {
    throw new Error("Served /records data differs from the validated release");
  }
  console.log("Verified /records digest", digest);
  for (const area of timelineAreas) {
    const cases = reviewedCases(area, runtime);
    const page = await fetch(new URL(timelineUrl(area), origin), {
      cache: "no-store", signal: AbortSignal.timeout(20000),
    });
    const html = await page.text();
    if (!page.ok || !html.includes('data-records-digest="' + digest + '"') ||
        !html.includes('data-timeline-digest="' + timelineDigest(cases) + '"') ||
        (cases.length > 0 && !html.includes('data-case="' + cases[0].id + '"'))) {
      throw new Error("Served timeline differs from the validated release for " + area.id);
    }
    console.log("Verified", area.id, cases.length, "reviewed timelines");
  }
}

verify().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
