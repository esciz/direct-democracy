import type { Clip, Round } from "./rounds";

// Original illustrated demonstrations. Never included in official records or civic votes.
const scripts: Record<string, [string, number, string]> = {
  "school-1-a": ["Leo", 11, "When a teacher leaves in October, who takes that class on Monday? Offer a retention bonus now, while teachers are deciding whether to stay."],
  "school-1-b": ["Maya", 9, "A bonus buys one semester. What happens next fall? Start with the hardest jobs to fill, then budget for a raise that lasts."],
  "school-2-a": ["Leo", 10, "You want to target vacancies. So do I. But a vacancy means we already lost someone. Offer the bonus before they walk."],
  "school-2-b": ["Maya", 9, "Then ask the teachers who stayed. Was it money, or time to plan? If a smaller class keeps them here, that’s where I’d spend the money."],
  "homes-1-a": ["Maya", 10, "Imagine four homes on one empty lot. They meet every safety rule. Why spend another year getting permission? Give projects like that a faster yes."],
  "homes-1-b": ["Leo", 12, "Now imagine your lease ends next month. That empty lot can’t house you yet. Give renters more notice of a rent hike, so they have time to find a home."],
  "homes-2-a": ["Maya", 9, "More notice helps. But what if every listing costs too much? Let homeowners add a small apartment without a second public hearing."],
  "homes-2-b": ["Leo", 10, "Fine, speed up those permits. But if a project displaces renters, give them the first chance to move back at a rent they can afford."],
};

function clip(id: string): Clip {
  const [speaker, seconds, transcript] = scripts[id];
  return { speaker, seconds, transcript, src: "/debates/" + id + ".mp4", poster: "/debates/" + id + ".webp" };
}

function example(topic: string, question: string, a: string, b: string): Round[] {
  return [1, 2].map(number => {
    const id = topic + "-" + number;
    return {
      id, topic, number, question, sample: true, labels: { a, b },
      clips: { a: clip(id + "-a"), b: clip(id + "-b") },
    };
  });
}

export const examples = [
  ...example("school", "Should schools pay teachers a bonus to stay?", "Offer bonuses now", "Fund lasting changes"),
  ...example("homes", "What would help renters most right now?", "Build homes faster", "Protect tenants first"),
];
