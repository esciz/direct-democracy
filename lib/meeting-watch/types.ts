// Normalized, source-backed observations. Dates and times are local to the community.
export type WatchItem={title:string;item?:string;page?:number;href?:string};
export type WatchMeeting={
  id:string; // stable provider event key, lowercase letters, digits and hyphens, up to 160
  body:string; day:string; // YYYY-MM-DD
  label?:string;
  commentClose?:string; // explicit local eComment cutoff YYYY-MM-DDTHH:mm
  time?:string; // local, 24-hour HH:mm when confirmed
  url:string; // official calendar or detail link
  status:"listed"|"cancelled"|"rescheduled";
  agendaUrl?:string; // only a verified, meeting-specific official agenda
  items:WatchItem[]; // agenda items with evidence, never guessed from title or news
};
export type Observation={
  meetings:WatchMeeting[];
  partial:boolean; // true for failed or incomplete reads
  sources:string[]; // official listing URLs successfully read
};
