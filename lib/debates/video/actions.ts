"use server";

import { revalidatePath } from "next/cache";
import { RoundError } from "./rounds";
import { writeVideoFeed } from "./store";

export async function updateVideoRound(data: FormData) {
  try {
    const result = await writeVideoFeed(data);
    revalidatePath("/debates");
    return { ok: true as const, ...result };
  } catch (e) {
    return {
      ok: false as const,
      error: e instanceof RoundError ? e.message : "Couldn’t save this change. Refresh the round and try again.",
    };
  }
}
