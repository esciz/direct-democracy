import { newsAgendas } from "./news-agendas";
import { newsAccountability } from "./news-accountability";
import type { Headline } from "./coverage";
import type { NewsEvidence } from "./evidence";
import { carsonCenter } from "./featured";
import type { Research } from "./review";

function supported(link:NewsEvidence) {
  return /^\/(?:events|officials|accountability)[/?]/.test(link.href) && !/[\s\\]/.test(link.href)
    && /^https:\/\/[a-z0-9.-]+\//i.test(link.sourceUrl) && !/[\s\\]/.test(link.sourceUrl);
}

// Re-evaluate the latest local release at read time so a new agenda, a removed
// item or an amended payment does not require another publisher refresh.
export async function researchNews(stories:Headline[],now=Date.now()) {
  const subjects=stories.map(item=>({...item,communityId:carsonCenter.communityId}));
  const [meetings,records]=await Promise.all([
    newsAgendas(subjects,now).catch(()=>null),
    newsAccountability(subjects,now).catch(()=>null),
  ]);
  const results=new Map<string,Research>();
  for (const item of stories) {
    const key=item.sourceUrl;
    const agendas=meetings?.get(key)??[], other=records?.get(key)??[];
    results.set(key,{
      links:[...agendas,...other].filter(supported),
      agendasAvailable:!!meetings && agendas.every(supported),
      accountabilityAvailable:!!records && other.every(supported),
    });
  }
  return results;
}
