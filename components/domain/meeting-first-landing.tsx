import Link from "next/link";
import styles from "./civic-home.module.css";

const meetingCategories = [
  { id: "schools", title: "School boards", description: "School budgets, district policies, and decisions that shape the classroom." },
  { id: "planning", title: "Planning and zoning", description: "Land use, new development, and changes to your neighborhood." },
  { id: "committees", title: "Committees and advisory boards", description: "Subcommittees, working groups, and recommendations before a final decision." },
  { id: "council", title: "City councils and county boards", description: "Local budgets, public services, ordinances, and community priorities." },
];

const participationSteps = [
  { title: "Read the agenda", description: "Find the board, the meeting, and the item you care about. Open the official agenda to understand what is being considered." },
  { title: "Take part through the official channel", description: "Check the meeting notice for where to attend or watch, how to submit a comment, and any deadlines or speaking rules." },
  { title: "Come back for the outcome", description: "Look for posted minutes, recordings, and official actions. See what was decided and what still needs follow-up." },
];

export function MeetingFirstLanding({ communityId }: { communityId: string }) {
  const calendar = "/events?source=official&communityId=" + encodeURIComponent(communityId);
  return (
    <>
      <div className={styles.categories}>
        {meetingCategories.map(c=><Link key={c.id} href={calendar + "&meetingCategory=" + c.id} title={c.description}>{c.title}</Link>)}
      </div>
      <div className={styles.actions}><Link href={calendar}>Find local meetings →</Link><Link href="/events?source=official">Browse all meetings →</Link></div>
      <details className={styles.how}>
        <summary>How to take part</summary>
        {participationSteps.map(step=><p key={step.title}><b>{step.title}</b> · {step.description}</p>)}
      </details>
    </>
  );
}
