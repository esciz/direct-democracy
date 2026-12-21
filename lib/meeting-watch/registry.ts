import {validCarson,validCarsonSource} from "./carson-policy";
import {validWashoe,validWashoeSource} from "./washoe-policy";

export const watches=[
  {id:"carson-city",name:"Carson City",calendar:"https://carsoncity.granicus.com/ViewPublisher.php?view_id=2",
    valid:validCarson,source:validCarsonSource},
  {id:"washoe-county",name:"Washoe County",calendar:"https://washoe-nv.legistar.com/Calendar.aspx",
    valid:validWashoe,source:validWashoeSource},
] as const;

export type WatchRegion=typeof watches[number];
export const watchRegion=(id:string)=>watches.find(w=>w.id===id);
export const watchPath=(region:WatchRegion)=>"meeting-watch/v1/"+region.id+".json";
export const watchHref=(id:string,meeting?:string)=>"/events/watch?communityId="+encodeURIComponent(id)+
  (meeting?"&meeting="+encodeURIComponent(meeting)+"#notice-"+encodeURIComponent(meeting):"");
