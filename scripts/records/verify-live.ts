import "../../lib/env/load-local-env";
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
}

verify().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
