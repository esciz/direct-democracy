import Link from "next/link";
import { communityName, topicHref, type Topic } from "@/lib/issue-tracker/topics";
import { updateIssuePetition } from "@/lib/petitions/issue-actions";
import {
  issuePetitionAccess, issuePetitionBoard, petitionsHref, publicIssuePetitions, startHref,
} from "@/lib/petitions/issue-petitions";

const primary = "dd-button-primary inline-flex min-h-11 items-center justify-center px-4 py-2 text-sm";
const secondary = "dd-button-secondary inline-flex min-h-11 items-center justify-center px-4 py-2 text-sm";
const link = "font-semibold text-[var(--dd-blue)] underline-offset-4 hover:underline";
const muted = "text-sm leading-6 text-[var(--dd-muted)]";
const field = "mt-2 block w-full rounded-xl border border-[var(--dd-border)] bg-[var(--dd-panel)] p-3 text-base font-normal";
const countLabel = (count: number) => count.toLocaleString("en-US") + (count === 1 ? " signature" : " signatures");
const notices = new Map(Object.entries({
  verification: "You need current voter verification in this community to publish or sign.",
  signin: "Sign in again before continuing.",
  unavailable: "We couldn’t confirm your change. Check the petition board before trying again.",
  invalid: "Check your text and confirm your choice before continuing.",
  duplicate: "A petition with this title already exists. Check the board for an existing request.",
  rate: "You can publish up to three petitions per issue in an hour. Try again later.",
  restricted: "This action isn’t available for your account.",
  changed: "This petition or your sign-in changed. Review the current details before continuing.",
}));

function Notice({ result }: { result?: string }) {
  const copy = result && notices.get(result);
  return copy ? <p role="alert" className="dd-chip-warning rounded-xl p-4 text-sm">{copy}</p> : null;
}

function Unavailable() {
  return <p className={muted} role="status">Petitions are temporarily unavailable. Try again later.</p>;
}

function Access({ member, path, topic }: { member: boolean; path: string; topic: Topic }) {
  return <div className="space-y-3">
    <p>Only verified {communityName(topic)} voters can publish or sign a petition on this issue.</p>
    {member
      ? <Link className={primary} href="/account/verification#voter-review">Check voter verification</Link>
      : <>
        <Link className={primary} href={"/auth?next=" + encodeURIComponent(path)}>Sign in to participate</Link>
        <p className={muted}>Already signed in? Check your <Link className={link} prefetch={false} href="/account/verification">email and voter verification</Link> or complete your <Link className={link} prefetch={false} href="/account/security/mfa/challenge">two-step sign-in</Link> if required, then return here.</p>
      </>}
  </div>;
}

// Compact, public-only view on an issue. No session lookup or private controls.
export async function IssuePetitions({ topic }: { topic: Topic }) {
  const rows = await publicIssuePetitions(topic).catch(() => null);
  return <section className="dd-panel space-y-4 p-5 sm:p-6" id="petitions">
    <h2 className="text-xl font-bold">Community petitions</h2>
    {!rows ? <Unavailable /> : !rows.length
      ? <p className={muted}>No one has published a petition here yet. Verified {communityName(topic)} voters can start one.</p>
      : <ul className="space-y-3">{rows.slice(0, 3).map(row =>
        <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-x-4">
          <Link className={link + " [overflow-wrap:anywhere]"} href={petitionsHref(topic) + "#petition-" + row.id}>{row.title}</Link>
          <span className={muted}>{countLabel(row.count)}</span>
        </li>)}</ul>}
    <div className="flex flex-wrap gap-2">
      <Link className={secondary} href={petitionsHref(topic)}>View petitions</Link>
      {rows && <Link className={primary} href={startHref(topic)}>Start a petition</Link>}
    </div>
  </section>;
}

export async function IssuePetitionCreate({ topic, result }: { topic: Topic; result?: string }) {
  const access = await issuePetitionAccess(topic).catch(() => null);
  return <div className="mx-auto max-w-3xl space-y-5 py-8">
    <Link className={link} href={topicHref(topic)}>← Back to {topic.title}</Link>
    <header className="space-y-2">
      <p className="dd-kicker">{communityName(topic)}</p>
      <h1 className="dd-title">Start a community petition</h1>
      <p>{topic.question}</p>
      <p className={muted}>Check what others have proposed before writing your own request. <Link className={link} href={petitionsHref(topic)}>View petitions</Link></p>
    </header>
    <Notice result={result} />
    <section className="dd-panel space-y-5 p-5 sm:p-7">
      {!access ? <Unavailable /> : !access.revision ? <Access topic={topic} member={access.member} path={startHref(topic)} /> :
        <form action={updateIssuePetition} className="space-y-5">
          <input type="hidden" name="action" value="create" />
          <input type="hidden" name="issue" value={topic.id} />
          <input type="hidden" name="revision" value={access.revision} />
          <label className="block font-semibold">Petition title
            <input className={field} name="title" minLength={8} maxLength={140} required placeholder="Summarize the action you want" />
          </label>
          <label className="block font-semibold">What are you asking for?
            <textarea className={field} name="request" minLength={40} maxLength={2400} rows={7} required
              placeholder="Name who should act, what you want them to do and why. Use 40–2,400 characters." />
          </label>
          <p className={muted}>Anyone can read the title and request. Leave out private information. You can withdraw your petition, but you can’t change the text people sign. Publishing does not add your signature or send anything to officials.</p>
          <label className="flex items-start gap-3 text-sm">
            <input className="mt-1" type="checkbox" name="confirm" value="yes" required />
            I reviewed my request and want to publish it publicly on this issue.
          </label>
          <button className={primary}>Publish community petition</button>
        </form>}
    </section>
  </div>;
}

type Row = Awaited<ReturnType<typeof issuePetitionBoard>>["rows"][number];
const controls = {
  sign: ["Sign petition", "I support this request and want to add my signature to the public count."],
  unsign: ["Remove my signature", "Remove my signature from this petition and its count."],
  withdraw: ["Withdraw petition", "Remove this petition and its signatures permanently."],
  report: ["Report petition", "Flag this petition for moderator review."],
  remove: ["Remove reported petition", "Permanently remove this reported petition and its signatures as a moderator."],
} as const;

function Control({ topic, row, action }: { topic: Topic; row: Row; action: keyof typeof controls }) {
  const [label, confirmation] = controls[action];
  return <details className="rounded-xl border border-[var(--dd-border)] px-4">
    <summary className="cursor-pointer py-3 text-sm font-semibold">{label}</summary>
    <form action={updateIssuePetition} className="space-y-3 pb-4">
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="issue" value={topic.id} />
      <input type="hidden" name="petition" value={row.id} />
      <input type="hidden" name="revision" value={row.revision} />
      <label className="flex items-start gap-3 text-sm">
        <input className="mt-1" type="checkbox" name="confirm" value="yes" required />{confirmation}
      </label>
      <button className={action === "sign" ? primary : secondary}>{label}</button>
    </form>
  </details>;
}

export async function IssuePetitionList({ topic, result }: { topic: Topic; result?: string }) {
  const board = await issuePetitionBoard(topic).catch(() => null);
  if (!board) return <Unavailable />;
  return <>
    <Notice result={result} />
    {board.accessUnavailable ? <p role="status">Account access is temporarily unavailable. You can still read the petitions.</p>
      : board.eligible ? <Link className={primary} href={startHref(topic)}>Start a petition</Link>
      : <Access member={board.member} path={petitionsHref(topic)} topic={topic} />}
    {!board.rows.length && <p className="dd-panel p-5">No community petitions have been published for this issue yet.</p>}
    {board.rows.map(row =>
      <article key={row.id} id={"petition-" + row.id} className="dd-panel scroll-mt-28 space-y-4 p-5 sm:p-7">
        <p className={muted}>
          <strong>{countLabel(row.count)}</strong> · Published <time dateTime={row.created}>{new Date(row.created).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" })}</time>
          {row.signed && " · You signed"}{row.owner && " · Your petition"}
        </p>
        <h2 className="text-xl font-bold [overflow-wrap:anywhere]">{row.title}</h2>
        <p className="whitespace-pre-wrap leading-7 [overflow-wrap:anywhere]">{row.request}</p>
        {row.signed ? <Control action="unsign" topic={topic} row={row} /> :
          board.eligible && <Control action="sign" topic={topic} row={row} />}
        {row.owner ? <Control action="withdraw" topic={topic} row={row} /> : row.reported
          ? <p className={muted}>You flagged this petition for review.</p>
          : board.member && <Control action="report" topic={topic} row={row} />}
        {row.canRemove && <Control action="remove" topic={topic} row={row} />}
      </article>)}
  </>;
}
