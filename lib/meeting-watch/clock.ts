// Date-only values come from the publisher. Timestamps must first be read
// in the board's IANA zone, even when a runner is on UTC.
const clocks=new Map<string,Intl.DateTimeFormat>();
export function wallMinute(value:Date|string|number,timeZone:string) {
  let clock=clocks.get(timeZone);
  if(!clock){
    clock=new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit",hourCycle:"h23",hour:"2-digit",minute:"2-digit"});
    clocks.set(timeZone,clock);
  }
  const parts=Object.fromEntries(clock.formatToParts(new Date(value)).map(p=>[p.type,p.value]));
  return parts.year+"-"+parts.month+"-"+parts.day+"T"+parts.hour+":"+parts.minute;
}
export function localDay(value:Date|string|number,timeZone:string){return wallMinute(value,timeZone).slice(0,10);}
