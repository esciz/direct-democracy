"use server";

import { headers } from "next/headers";
import { IntakeError, readSuggestion, submitSource } from "@/lib/records/source-inbox";

export type SourceResult = { saved?: boolean; error?: string };
const errors: Record<string,string> = {
  topic: "Please open the form from a record and try again.",
  url: "Use a public HTTPS document link without a password, access token or private network address.",
  reference: "Identify the record in 2 to 140 characters.",
  note: "Describe what the source shows in 10 to 600 characters.",
  limit: "We’ve received several submissions recently. Please try again in an hour.",
};

export async function offerRecord(_previous: SourceResult, form: FormData): Promise<SourceResult> {
  try {
    const h = await headers();
    if (h.get("sec-fetch-site")==="cross-site" || (process.env.VERCEL && !h.get("origin"))) {
      return {error:"Open the form on Direct Your Democracy and try again."};
    }
    const input = readSuggestion(form);
    const network = (h.get("x-vercel-forwarded-for") ?? h.get("x-forwarded-for") ?? "").split(",")[0].trim();
    await submitSource(input,network);
    return {saved:true};
  } catch (error) {
    if (error instanceof IntakeError && Object.hasOwn(errors,error.message)) return {error:errors[error.message]};
    return {error:"We couldn’t confirm that your record was saved. Please try again."};
  }
}
