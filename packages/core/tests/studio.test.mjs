import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs/promises'
import sharp from 'sharp'
import * as core from '../src/index.mjs'
const {checkOptions,hashFile,execute,detectSubject,samplePalette,inspectAbstractAsset,renderPreview}=core
const guide=[{kind:'sky',box:[0,0,1,.6]}]
async function setup(t){
  const dir=await fs.mkdtemp(path.join(import.meta.dirname,'studio 空格 # [01] %-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:5}))
  const file=path.join(dir,'原片 # [01].jpg')
  const src=Buffer.from('<svg width="800" height="500" xmlns="http://www.w3.org/2000/svg"><rect width="800" height="500" fill="#6798bd"/><path d="M0 380L300 90L800 440V500H0Z" fill="#445455"/></svg>')
  await sharp(src).extend({top:30,bottom:30,left:30,right:30,background:'#080807'}).withMetadata({orientation:6}).jpeg().toFile(file)
  const job={id:'test',sources:[file]}
  const plan={output:path.join(dir,'成品'),options:{profile:'master'},jobs:[job]}
  return {dir,file,job,plan}
}
test('共享参数、5 类标注、非法坐标及去私有化',()=>{
  assert.equal(core.ART_IMPL,'art-5.2')
  assert.equal(core.ABSTRACT_IMPL,'abstract-2.0')
  assert.equal(core.EDITORIAL_IMPL,'editorial-2.0')
  assert.equal(core.getOptionSchema().choices.style.length,5)
  assert.deepEqual(core.defaults.chapterGroups,[])
  assert.equal(Object.keys(core.fonts).length,6)
  for(const kind of core.getOptionSchema().guideKinds)checkOptions({artGuide:[{kind,box:[0,.1,1,1]}]})
  for(const artGuide of [null,{},[{kind:'bad',box:[0,0,1,1]}],...[[-1,0,1,1],[0,0,1,2],[0,1,1,1],[.2,0,.2,1]].map(box=>[{kind:'snow',box}])])
    assert.throws(()=>checkOptions({artGuide}),/Guide/)
  for(const artAccent of [null,1,[],[0,1,1],[1,-.1],[NaN,0]])assert.throws(()=>checkOptions({artAccent}),/Accent/)
})
test('带黑边 Orient 6 取景、色卡与正式 Art 一致',async t=>{
  const {plan,file}=await setup(t)
  const d=await detectSubject(file)
  assert.deepEqual([d.width,d.height],[560,860])
  assert.ok(d.subject.left>=28&&d.subject.width<=504)
  const point=[.72,.6]
  const q=await samplePalette(file,d.subject,point)
  assert.deepEqual(q.map(x=>x.role),['shadow','mid','light','accent'])
  const res=await execute(plan,{profile:'art',artAccent:point,artGuide:guide})
  const {art}=JSON.parse(await fs.readFile(res.manifest)).items[0].outputs.art
  assert.deepEqual(art.subject,d.subject)
  assert.deepEqual(art.guide,guide)
  assert.deepEqual(art.palette,q)
})
test('无插图的两种指纹写法、标注优先级与错误指纹',async t=>{
  const {plan,job,file}=await setup(t)
  const sourceSha256=await hashFile(file)
  for(const fields of [{sourceSha256},{abstract:{sourceSha256}}]){
    const entry={workTitle:'试样',accent:[.2,.4],guide,...fields}
    const editorialMapData={schemaVersion:'1.0',sourceRoot:path.dirname(file),photos:{[path.basename(file)]:entry}}
    const run=()=>execute(plan,{profile:'art'},true,{editorialMapData})
    delete job.artGuide;delete job.artAccent
    assert.deepEqual((await run()).jobs[0].art.guide,guide)
    Object.assign(job,{artGuide:[],artAccent:[1,0]})
    const {art}= (await run()).jobs[0]
    assert.equal(art.title,'试样')
    assert.deepEqual(art.guide,[])
    assert.deepEqual(art.accent,[1,0])
    entry.sourceSha256='a'.repeat(64)
    await assert.rejects(run(),/指纹/)
  }
})
test('四档真预览和三联逐拍隔离，不写输出或缓存',async t=>{
  const {file,job,plan}=await setup(t)
  for(const profile of ['art','abstract','video','master']){
    const r=await renderPreview(job,{},{profile,maxEdge:510})
    const m=await sharp(r.dataBuffer).metadata()
    assert.equal(r.quality,84)
    assert.equal(m.width,r.width)
    assert.ok(Math.max(m.width,m.height)<=510)
    if(profile==='abstract'){
      assert.equal(r.abstract.impl,'abstract-2.0')
      assert.ok(r.layout.abstract?.artworkRect&&r.layout.abstract?.textRect)
    }
  }
  const spread={...job,preset:'spread_pair',sources:[file,file,file],progressive:true}
  const frame=frameStep=>renderPreview(spread,{},{profile:'video',maxEdge:650,frameStep})
  const a=await frame(1),b=await frame(3)
  assert.equal(a.sequenceFrames.length,3)
  assert.ok(!a.dataBuffer.equals(b.dataBuffer))
  await assert.rejects(fs.access(plan.output),/ENOENT/)
})
test('取消清理锁和工作目录，保留已提交缓存，可重试',async t=>{
  const {plan,job,file}=await setup(t)
  const source=await hashFile(file),first=await execute(plan)
  const cache=path.join(plan.output,'.filmframe-cache.json'),old=await hashFile(cache)
  const events=[],abort=new AbortController()
  plan.jobs.push({...job,id:'next'})
  await assert.rejects(execute(plan,{concurrency:1},false,{signal:abort.signal,onProgress:e=>{
    events.push(e)
    if(e.phase==='rendering'&&e.completed===1)abort.abort()
  }}),{name:'AbortError'})
  assert.equal(events[0].phase,'preparing')
  assert.equal(events.at(-1).phase,'cancelled')
  assert.equal(events.at(-1).cacheHits,1)
  assert.equal(await hashFile(cache),old)
  assert.ok(!(await fs.readdir(first.output)).some(s=>s==='.filmframe.lock'||s.startsWith('.filmframe-')&&s!=='.filmframe-cache.json'))
  const retry=await execute(plan,{},false,{onProgress:e=>events.push(e)})
  assert.equal(retry.cacheHits,1)
  assert.equal(events.at(-1).phase,'done')
  assert.equal(await hashFile(file),source)
})
test('透明 PNG、无损 WebP、alpha > 8 与有损素材拒绝',async t=>{
  const {dir}=await setup(t)
  const im=sharp(Buffer.from('<svg width="300" height="200" xmlns="http://www.w3.org/2000/svg"><rect width="300" height="200" opacity=".02"/><rect x="10" y="24" width="50" height="60"/></svg>'))
  for(const ext of ['png','webp']){
    const file=path.join(dir,'插画.'+ext)
    await im.clone()[ext]({lossless:true}).toFile(file)
    const q=await inspectAbstractAsset(file)
    assert.deepEqual(q.alphaBounds,{x:10,y:24,width:50,height:60})
    assert.equal(q.sha256,await hashFile(file))
    assert.ok(q.hasAlpha&&q.warnings.length)
  }
  const bad=path.join(dir,'bad.webp')
  await im.webp({lossless:false}).toFile(bad)
  await assert.rejects(inspectAbstractAsset(bad),/无损/)
})
test('无默认商标及地域标签，支持自定义卷材与铭牌',async t=>{
  const {plan}=await setup(t)
  const out=await execute(plan,{preset:'gallery_card',filmStock:'Portra800',withExif:true,filmCameraLabel:'Analog',style:'minimal'})
  const item=JSON.parse(await fs.readFile(out.manifest)).items[0]
  assert.equal(item.tag,'KODAK PORTRA 800')
  assert.equal(item.outputs.master.logoRect,undefined)
  assert.ok(item.outputs.master.labels.includes('Analog'))
})
