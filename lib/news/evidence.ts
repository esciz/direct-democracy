export type NewsSubject = {
  communityId: string;
  title: string;
  sourceUrl: string;
  publishedAt: string;
  category: string;
};

export type NewsEvidence = {
  kind: "agenda" | "official" | "authorization" | "payment";
  title: string;
  detail: string;
  href: string;
  sourceUrl: string;
  date?: string;
};
