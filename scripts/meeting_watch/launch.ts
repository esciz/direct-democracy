import {regions} from "../../lib/news/regions";
import {topics} from "../../lib/issue-tracker/topics";
import timelines from "../../data/seed/timeline-jurisdictions.json";
import {watches} from "../../lib/meeting-watch/registry";
import {plans} from "../../lib/meeting-watch/plans";
import {verifyLaunch} from "../../lib/meeting-watch/onboarding";

const ids=[...regions,...topics,...timelines].map(r=>r.communityId);
verifyLaunch(ids,watches,plans).then(()=>console.log("Calendar launch requirements passed."))
  .catch(e=>{console.error("Calendar launch verification failed.",e.message);process.exitCode=1;});
