import {collectCarson} from "./carson";
import {collectNevadaNotices} from "./nevada-notices";
import {collectWashoeNotices} from "./washoe-notices";
import {collectWashoe} from "./washoe";
import type {CollectionPlan} from "./combine";
import type {WatchRegion} from "./registry";

// Collection code stays out of the public render path. Every live
// registration must have a plan. Trials never enter this map.
export const plans:Record<WatchRegion["id"],CollectionPlan>={
  "carson-city":[
    {name:"local calendars and agenda archive",collect:collectCarson},
    {name:"state public notices and authority calendar",collect:collectNevadaNotices},
  ],
  "washoe-county":[{name:"commission calendars, notices and agendas",collect:collectWashoe},
    {name:"state commission and grant notices",collect:collectWashoeNotices}],
};
