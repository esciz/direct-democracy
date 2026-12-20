export type Side = "a" | "b";
export type Clip = {
  speaker: string;
  publishedAt?: string;
  checkHref?: string;
  transcript: string;
  src: string;
  poster?: string;
  seconds?: number;
  source?: string;
};
export type Round = {
  id: string;
  topic: string;
  question: string;
  number: number;
  labels: Record<Side, string>;
  clips: Partial<Record<Side, Clip>>;
  sample?: boolean;
};

export type Viewer = { id: string; name: string; trusted: boolean; moderator: boolean };
type Comment = { text: string; name: string; author: string };
type Entry = { round: Round; speakers: Partial<Record<Side, string>> };
export type Board = {
  entries: Entry[];
  picks: { roundId: string; author: string; side: Side }[];
  comments: (Comment & { roundId: string; id: string })[];
};
export const emptyBoard = (): Board => ({ entries: [], picks: [], comments: [] });

export class RoundError extends Error {}
export const maxVideoBytes = 4_000_000;

function field(data: FormData, name: string, min: number, max: number) {
  const value = data.get(name);
  const text = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (text.length < min || text.length > max) throw new RoundError("Check the length of your " + name + ".");
  return text;
}

function countPicks(picks: Board["picks"]) {
  return { a: picks.filter(v => v.side === "a").length, b: picks.filter(v => v.side === "b").length };
}

function responseSide(entry: Entry, viewer: Viewer | null) {
  if (!viewer?.trusted || entry.round.sample) return null;
  const { clips } = entry.round;
  const side: Side = entry.speakers.a === viewer.id ? "a" : "b";
  if (clips[side] || (entry.speakers[side] && entry.speakers[side] !== viewer.id)) return null;
  return side;
}

// Only send display names and the viewer's own choice to the browser.
export function feedFor(board: Board, samples: Round[], viewer: Viewer | null) {
  const entries: Entry[] = [...board.entries, ...samples.map(round => ({ round, speakers: {} }))];
  return entries.map(entry => {
    const { round, speakers } = entry;
    const isSpeaker = !!viewer && Object.values(speakers).includes(viewer.id);
    const picks = board.picks.filter(v => v.roundId === round.id);
    const choice = picks.find(v => v.author === viewer?.id)?.side;
    const comments = board.comments.filter(c => c.roundId === round.id).map(c => ({
      id: c.id, text: c.text, name: c.name, mine: c.author === viewer?.id,
    }));
    return {
      ...round, choice, comments, isSpeaker,
      counts: choice || isSpeaker ? countPicks(picks) : null,
      reply: responseSide(entry, viewer),
      canContinue: isSpeaker && !!viewer?.trusted && !!round.clips.a && !!round.clips.b &&
        !entries.some(e => e.round.topic === round.topic && e.round.number > round.number),
    };
  });
}
export type FeedRound = ReturnType<typeof feedFor>[number];

export function videoExtension(bytes: Uint8Array) {
  if (bytes.length >= 16 && bytes.length <= maxVideoBytes) {
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3 &&
        new TextDecoder().decode(bytes.subarray(0, 128)).includes("webm")) return "webm";
    if (new TextDecoder().decode(bytes.subarray(4, 8)) === "ftyp" &&
        /^(iso[0-9m]|mp4[12]|avc1|M4V |MSNV|dash)/.test(new TextDecoder().decode(bytes.subarray(8, 12)))) return "mp4";
  }
  throw new RoundError("Choose an MP4 or WebM up to 4 MB.");
}

export function applyRoundChange(board: Board, samples: Round[], viewer: Viewer, data: FormData, newId: string, video?: string) {
  const action = data.get("action");
  const id = data.get("roundId");
  const entry = board.entries.find(e => e.round.id === id);
  const current = entry?.round ?? samples.find(r => r.id === id);
  const author = viewer.id;
  if (action !== "start" && !current) throw new RoundError("This round is unavailable. Refresh the page.");
  if (current && action === "pick") {
    const side = data.get("side");
    if (!current.clips.a || !current.clips.b || (side !== "a" && side !== "b")) throw new RoundError("Both responses must be published first.");
    if (entry && Object.values(entry.speakers).includes(author)) throw new RoundError("Speakers cannot score their own round.");
    board.picks = board.picks.filter(v => v.roundId !== current.id || v.author !== author);
    board.picks.push({ roundId: current.id, author, side });
    return current.id;
  }
  if (current && action === "comment") {
    const text = field(data, "comment", 1, 500);
    board.comments = board.comments.filter(c => c.roundId !== current.id || c.author !== author);
    board.comments.unshift({ id: newId, roundId: current.id, text, name: viewer.name, author });
    return current.id;
  }
  if (current && action === "remove-comment") {
    board.comments = board.comments.filter(c => !(c.id === data.get("commentId") && c.roundId === current.id && (c.author === author || viewer.moderator)));
    return current.id;
  }
  if (!viewer.trusted || !video) throw new RoundError("Video responses require current trusted voice access.");
  const transcript = field(data, "transcript", 8, 1200);
  const source = field(data, "source", 0, 500);
  if (source) {
    const url = URL.parse(source);
    if (!url || url.protocol !== "https:" || url.username || url.password) throw new RoundError("Use a public HTTPS link for your source.");
  }
  const clip: Clip = { speaker: viewer.name, publishedAt: new Date().toISOString(), src: video, transcript, source };
  if (action === "reply" && entry) {
    const side = responseSide(entry, viewer);
    if (!side) throw new RoundError("This response belongs to another speaker or has already been filled.");
    entry.speakers[side] = author;
    entry.round.clips[side] = clip;
    return entry.round.id;
  }
  if (board.entries.length >= 100) throw new RoundError("The video pilot has reached its round limit.");
  if (action === "continue" && entry) {
    const { question, topic, number, labels, clips } = entry.round;
    const side = entry.speakers.a === author ? "a" : entry.speakers.b === author ? "b" : null;
    if (!side || !clips.a || !clips.b || board.entries.some(e => e.round.topic === topic && e.round.number > number)) {
      throw new RoundError("Only an original speaker can open the next round of a completed exchange.");
    }
    board.entries.unshift({ speakers: { ...entry.speakers }, round: {
      id: newId, topic, question, number: number + 1, labels, clips: { [side]: clip },
    } });
    return newId;
  }
  if (action !== "start") throw new RoundError("Choose an available response.");
  const question = field(data, "question", 8, 140);
  const labels = { a: field(data, "position", 2, 48), b: field(data, "counterpoint", 2, 48) };
  if (labels.a.toLowerCase() === labels.b.toLowerCase()) throw new RoundError("Give each side its own position.");
  board.entries.unshift({ speakers: { a: author }, round: {
    id: newId, topic: newId, number: 1, question, labels, clips: { a: clip },
  } });
  return newId;
}
