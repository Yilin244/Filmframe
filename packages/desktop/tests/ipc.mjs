import {launch} from './launch.mjs'
import path from 'node:path'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
const {app,page,dir,source,output,photos,asset,dialog,errors,caps}=await launch(process.argv[2])
try{
  const api=(method,...args)=>page.evaluate(([m,a])=>window.filmframe[m](...a),[method,args])
  await assert.rejects(api('importPaths',[dir]),/未授权/)
  await assert.rejects(api('readJson',path.join(dir,'x.json'),'plan'),/未授权/)
  await dialog(source)
  const result=await api('importPaths',[await api('pickDirectory')])
  assert.equal(result.photos.length,4)
  assert.equal(result.warnings.length,2)
  const load=url=>page.evaluate(url=>new Promise(resolve=>{
    const i=new Image()
    i.onload=()=>resolve(i.naturalWidth);i.onerror=()=>resolve(0);i.src=url
  }),url)
  const {thumb,original}=result.photos[0]
  assert.equal(await load(thumb),480)
  assert.equal(await load(thumb),480)
  assert.ok(await load(original))
  const blocked='filmframe-media://preview?path='+encodeURIComponent(asset)
  assert.equal(await load(blocked),0)
  assert.equal(await load('filmframe-media://thumb?path='+encodeURIComponent(asset)),0)
  const {subject}=await api('detectSubject',photos[0])
  assert.ok(subject.left>30)
  const now=Date.now()
  assert.equal((await api('samplePalette',photos[0],subject,[.3,.4])).length,4)
  console.log('protocol ok, palette ms',Date.now()-now)
  await dialog(output)
  const job={id:'first',sources:[photos[0]]}
  const plan={output:await api('pickDirectory',true),options:{profile:'art',concurrency:1},jobs:[job]}
  for(const profile of ['master','video','art','abstract']){
    const q={requestId:1,profile,job,plan}
    assert.equal((await api('dryRun',q)).photoRects.length,1)
    const r=await api('renderPreview',q)
    assert.equal(await load(r.url),r.width)
    console.log(profile,r.width,r.height,r.elapsedMs)
  }
  const batch=()=>page.evaluate(plan=>new Promise((resolve,reject)=>{
    const api=window.filmframe
    const events=[]
    const off=api.onProgress(e=>{events.push(e);if(plan.jobs.length>1&&e.completed)api.cancelBatch(e.batchId)})
    const done=api.onFinished(r=>{off();done();resolve({r,events})})
    api.startBatch({plan}).catch(reject)
  }),plan)
  const {r,events}=await batch()
  console.log('batch',r,events.map(e=>e.phase))
  assert.equal(r.rendered,1)
  const doc=await api('readJson',r.manifest,'manifest')
  assert.ok(doc.manifest.items[0].outputs.art.path)
  plan.jobs.push({id:'second',sources:[photos[1]]},{id:'third',sources:[photos[2]]})
  const stopped=await batch()
  assert.ok(stopped.r.cancelled)
  await assert.rejects(fs.access(path.join(output,'.filmframe.lock')))
  assert.deepEqual(errors.filter(e=>!e.includes('Failed to load resource')),[])
  console.log('IPC PASS',dir)
}finally{await app.close()}
