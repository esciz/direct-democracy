export type NewsSubject = {
  communityId: string;
  title: string;
  sourceUrl: string;
  publishedAt: string;
  category: string;
  excerpt?: string;
};

export type NewsEvidence = {
  kind: "decision" | "agenda" | "official" | "authorization" | "payment";
  title: string;
  detail: string;
  href: string;
  sourceUrl: string;
  date?: string;
};
