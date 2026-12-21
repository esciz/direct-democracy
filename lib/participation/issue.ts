import { actionPaths } from "../issue-tracker/organize";
import { communityName, topicById, topicHref, type Topic } from "../issue-tracker/topics";

// Canonical tracker links are resolved from the public registry on every read
// and write. A query string cannot attach a thread to a different community.
export function localIssue(id: unknown, communityId: unknown) {
  const issue = typeof id === "string" ? topicById(id) : undefined;
  return issue && issue.communityId === communityId ? issue : undefined;
}

export function issueSubject(value: unknown, communityId: unknown) {
  const match = typeof value === "string" && /^\/issues\/tracker\/([a-z0-9-]+)\?communityId=([a-z0-9-]+)$/.exec(value);
  if (!match || match[2] !== communityId) return;
  const issue = localIssue(match[1], communityId);
  return issue && topicHref(issue) === value ? issue : undefined;
}

export function issueForumPath(page: "groups" | "discussions" | "debates", issue: Topic, group?: string) {
  if (!group || page === "debates") return actionPaths(issue)[page];
  return "/" + page + "?" + new URLSearchParams({ communityId: issue.communityId, group, issue: issue.id });
}

// This is an editable discussion starter, never a claim about a hearing,
// a resident’s position, a vote, or a question approved by the newsroom.
export function issueMotion(issue: Topic) {
  const question = "Should " + communityName(issue) + " hold a separate public hearing on “" + issue.title + "”?";
  return {
    question: question.length <= 140 ? question : "Should the community hold a separate public hearing on this issue?",
    a: "Hold a separate public hearing",
    b: "Use a regular meeting agenda",
  };
}
