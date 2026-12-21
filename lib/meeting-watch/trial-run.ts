import {boards,sampleBoard,type Sample} from "./reliability";

// Limit parallel trials, even when several candidates share a provider.
// A board that exceeds its time budget yields incomplete evidence.
export async function collectTrials(){
  const queue=[...boards],results:Sample[]=[];
  async function next(){
    for(let b=queue.shift();b;b=queue.shift()){
      const sample=await sampleBoard(b,Date.now());
      results.push(sample);
      console.log("Calendar trial",b.id,sample.complete?"complete":"incomplete",sample.future.length,"future");
    }
  }
  await Promise.all(Array.from({length:Math.min(3,boards.length)},next));
  return results;
}
