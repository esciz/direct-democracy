import { readVideoFeed } from "@/lib/debates/video/store";
import { HomeDebatePlayer } from "./home-debate-player";

export async function HomeDebates() {
  const { rounds } = await readVideoFeed();

  // The board is newest first. Keep this preview small and leave comments,
  // scoring and viewer permissions on the full debate page.
  const recent = rounds.filter(round => !round.sample).slice(0, 8);
  const preview = [...recent, ...rounds.filter(round => round.sample)].map(
    ({ id, topic, question, number, labels, clips, sample }) =>
      ({ id, topic, question, number, labels, clips, sample })
  );

  return <HomeDebatePlayer rounds={preview} />;
}
