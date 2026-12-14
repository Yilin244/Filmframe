import {Worker} from 'node:worker_threads'
import {randomUUID} from 'node:crypto'
import path from 'node:path'
import test from 'node:test'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import sharp from 'sharp'
const entry=new URL('../src/main/render-worker.mjs',import.meta.url)
const send=(worker,type,payload,progress)=>new Promise((resolve,reject)=>{
  const id=randomUUID(),flag=new Int32Array(new SharedArrayBuffer(4))
  function handle(e){
    if(e.id!==id)return
    if(e.progress){progress?.(e.progress,()=>Atomics.store(flag,0,1));return}
    worker.off('message',handle)
    worker.off('error',reject)
    if(e.error)reject(Error(e.error))
    else resolve(e.value)
  }
  worker.on('message',handle)
  worker.once('error',reject)
  worker.postMessage({type,payload,id,cancel:flag.buffer})
})
test('两个真实线程，三档预览、正式渲染与共享信号取消',{timeout:90000},async t=>{
  const interactive=new Worker(entry),batch=new Worker(entry)
  const base=path.resolve('../../tmp')
  await fs.mkdir(base,{recursive:true})
  const dir=await fs.mkdtemp(path.join(base,'双线程 # [01] %-'))
  t.after(async()=>{await Promise.all([interactive.terminate(),batch.terminate()]);await fs.rm(dir,{recursive:true,force:true,maxRetries:5})})
  const file=path.join(dir,'冬日 # [01].jpg')
  await sharp({create:{width:940,height:680,channels:3,background:'#739db4'}}).extend({top:50,left:50,right:50,bottom:50,background:'#000'}).jpeg().toFile(file)
  await fs.writeFile(path.join(dir,'未支持.heic'),'')
  const call=(...args)=>send(interactive,...args)
  const [a,b]=await Promise.all([call('caps'),send(batch,'caps')])
  assert.notEqual(a.thread,b.thread)
  console.log(a.thread,b.thread,a.native)
  assert.equal((await call('inspect',file)).width,1040)
  const imported=await call('import',[dir])
  assert.equal(imported.photos.length,1)
  assert.ok(imported.warnings[0].includes('heic'))
  const {subject}=await call('subject',file)
  assert.ok(subject.left>=48)
  assert.equal((await call('palette',[file,subject,[.7,.2]])).length,4)
  const job={id:'photo',sources:[file]},plan={options:{profile:'art',concurrency:1},jobs:[job],output:path.join(dir,'成品')}
  for(const profile of ['art','master','video','abstract']){
    const p={plan,job,profile,dir,requestId:1}
    const dry=await call('dry',p),r=await call('preview',p)
    assert.ok(dry.photoRects.length)
    const m=await sharp(r.file).metadata()
    assert.ok(Math.max(m.width,m.height)<=1400)
    console.log(profile,m.width,m.height,r.elapsedMs)
  }
  const first=await send(batch,'batch',{plan})
  const manifest=JSON.parse(await fs.readFile(first.manifest))
  const art=manifest.items[0].outputs.art
  assert.equal(art.art.impl,'art-5.1')
  assert.equal(art.art.paper,'linen')
  assert.equal((await sharp(art.path).metadata()).width,art.width)
  plan.jobs.push({...job,id:'second'})
  const phases=[]
  await assert.rejects(send(batch,'batch',{plan},(p,abort)=>{
    phases.push(p.phase)
    if(p.currentJobId==='second')abort()
  }),/取消/)
  assert.equal(phases.at(-1),'cancelled')
  assert.ok(!(await fs.readdir(plan.output)).some(s=>s==='.filmframe.lock'||/^\.filmframe-[^.]+$/.test(s)))
  assert.equal((await send(batch,'batch',{plan})).cacheHits,1)
})
