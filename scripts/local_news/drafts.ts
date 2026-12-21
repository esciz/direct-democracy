import {readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {get,put} from "@vercel/blob";
import {privateBlobForUpdate} from "../../lib/private-blob";
import {requireRegion} from "../../lib/news/regions";
import {editionFor,isFeature,validatedEdition,type Headline} from "../../lib/news/coverage";
import {activeDraft,blankDrafts,clipping,draftPath,recipe,validInterpretation,type DraftFile} from "../../lib/news/interpretation";
import {screen} from "../../lib/news/screen";

async function main(){
  const [mode,id,dir]=process.argv.slice(2);
  const region=requireRegion(id);
  const local=mode==="sample"||mode==="inspect";
  if (!dir || !["plan","save","sample","inspect"].includes(mode)) throw Error("invalid_mode");
  if (!local && (process.env.GITHUB_REPOSITORY!=="esciz/direct-democracy" ||
      process.env.GITHUB_REF!=="refs/heads/main" || !process.env.BLOB_READ_WRITE_TOKEN)) throw Error("wrong_environment");
  const path=draftPath(region);
  async function read(key:string) {
    const data=await get(key,{access:"private",useCache:false,abortSignal:AbortSignal.timeout(15000)});
    if (!data) return null;
    if(data.statusCode!==200 || !data.stream || data.blob.size>400000) throw Error("invalid_data");
    return new Response(data.stream).json();
  }
  const file=async(name:string)=>{
    const bytes=await readFile(join(dir,name));
    if(bytes.length>400000) throw Error("input_size");
    return JSON.parse(bytes.toString("utf8"));
  };
  const edition=validatedEdition(local?await file(id+".json"):await read(editionFor(id)),Date.now(),region);
  const prev=mode==="save"?await privateBlobForUpdate(path,15000):null;
  const source:DraftFile|null=prev?await new Response(prev.stream).json():mode==="plan"?await read(path):null;
  if (source && (source.communityId!==id || typeof source.rows!=="object" || !source.rows)) throw Error("inventory");
  const next=blankDrafts(region);
  const pending:Headline[]=[];
  for (const item of edition.stories) {
    const {key}=clipping(item,region);
    const old=source?.recipe===recipe?source.rows[key]:undefined;
    const cached=activeDraft(source,item,region);
    if(old && (cached || (old.result===null && Date.now()-Date.parse(old.at)<86400000))) next.rows[key]=old;
    else if(item.excerpt && !/[<>\u0000-\u001f\u007f@]|https?:|www\.|ignore (?:all |previous )*instructions|system prompt/i.test(item.title+" "+item.excerpt)) pending.push(item);
  }
  if (mode==="plan"||mode==="sample"){
    const rank=(item:Headline)=>screen(item,[],region).priority+(isFeature(item)?3:0);
    const jobs=pending.sort((a,b)=>rank(b)-rank(a)).slice(0,12).map(item=>clipping(item,region));
    await writeFile(join(dir,"jobs.json"),JSON.stringify(jobs),{mode:0o600});
    console.log(id,"headlines",edition.stories.length,"cached",Object.keys(next.rows).length,"AI tasks",jobs.length);
    return;
  }
  const raw=await file("answers.json");
  if (!raw || typeof raw!=="object" || Array.isArray(raw)) throw Error("answers");
  let accepted=0,held=0;
  for(const item of pending) {
    const {key}=clipping(item,region);
    if (!Object.hasOwn(raw,key)) continue;
    const result=validInterpretation(raw[key],item);
    next.rows[key]={at:new Date().toISOString(),result};
    if (result) accepted++; else held++;
  }
  if (local) await writeFile(join(dir,"private-drafts.json"),JSON.stringify(next),{mode:0o600});
  else if (accepted+held>0) {
    const body=JSON.stringify(next);
    if (Buffer.byteLength(body)>400000) throw Error("output_size");
    await put(path,body,{access:"private",addRandomSuffix:false,contentType:"application/json",abortSignal:AbortSignal.timeout(15000),
      ...(prev?{allowOverwrite:true,ifMatch:prev.etag}:{allowOverwrite:false})});
    if(JSON.stringify(await read(path))!==body) throw Error("verification");
  }
  console.log(id,local?"Validated privately":"Verified private AI drafts","accepted",accepted,"held",held,
    "pending",pending.length-accepted-held,"current drafts",Object.values(next.rows).filter(x=>x.result).length);
  if(!local && pending.length && !accepted) console.log("::warning::No new AI drafts passed this check. Use the source and manual review.");
}
main().catch(()=>{console.error("Private interpretation check failed. Public headlines are maintained separately.");process.exitCode=1;});
