const assert=require("node:assert/strict");
const {BlobNotFoundError}=require("@vercel/blob");
const {privateBlobForUpdate}=require("../../lib/private-blob.ts");

async function main() {
  const path="local-news/v1/carson-city.json";
  const order=[];
  const head=async pathname=>{
    order.push("metadata");
    assert.equal(pathname,path);
    return {pathname,etag:"write-version"};
  };
  const get=async (pathname,options)=>{
    order.push("get");
    assert.equal(pathname,path);
    assert.equal(options.access,"private");
    assert.equal(options.useCache,false);
    return {statusCode:200,stream:new Response("{}").body,blob:{size:2,etag:'"download-version"'}};
  };
  const result=await privateBlobForUpdate(path,500,{head,get});
  assert.deepEqual(order,["metadata","get"]);
  assert.equal(result.etag,"write-version");
  assert.equal(result.sameVersionHeader,false);
  assert.equal(await new Response(result.stream).text(),"{}");
  assert.equal(await privateBlobForUpdate(path,500,{head:async()=>{throw new BlobNotFoundError()},get}),null);
  assert.deepEqual(order,["metadata","get"]);
  await assert.rejects(()=>privateBlobForUpdate(path,500,{head,get:async()=>null}),/missing_blob_body/);
  await assert.rejects(()=>privateBlobForUpdate(path,500,{head:async()=>({pathname:"other.json",etag:"v"}),get}),/invalid_blob_metadata/);
  await assert.rejects(()=>privateBlobForUpdate(path,500,{head,get:async()=>({statusCode:304,stream:null})}),/missing_blob_body/);
  await assert.rejects(()=>privateBlobForUpdate(path,500,{head:async()=>({pathname:path}),get}),/invalid_blob_metadata/);
  await assert.rejects(()=>privateBlobForUpdate(path,500,{head:async()=>{throw new Error("unavailable")},get}),/unavailable/);
  console.log("Private writes use storage metadata, consistent reads and fail closed on missing or unavailable content.");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
