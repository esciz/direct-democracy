import Link from "next/link";
import { PageIntro } from "@/components/ui/page-intro";
import { accent, secondary } from "@/components/domain/participation";
import { actionPaths } from "@/lib/issue-tracker/organize";
import { communityName, topicHref, trackerHref, type Topic } from "@/lib/issue-tracker/topics";

export function IssueDebateIntro({ issue, video = false }: { issue: Topic; video?: boolean }) {
  const paths = actionPaths(issue);
  return <PageIntro eyebrow={communityName(issue) + (video ? " · Video debate" : " · Text debates")}
    title={issue.title} description={issue.question}
    actions={<>
      <Link className={secondary} href={topicHref(issue)}>Issue timeline</Link>
      <Link className={secondary} href={video ? paths.discussions : paths.debates}>{video ? "Join the text debate" : "Video debate prompt"}</Link>
      <Link className={secondary} href={paths.organize}>Organize around this issue</Link>
    </>} />;
}

export function IssueUnavailable() {
  return <div className="dd-panel mx-auto max-w-5xl space-y-3 p-6">
    <h1 className="text-xl font-bold">This issue isn’t available in this community</h1>
    <Link className={accent} href={trackerHref()}>Browse tracked issues</Link>
  </div>;
}
