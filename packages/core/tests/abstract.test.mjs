import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {pathToFileURL} from 'node:url'
import sharp from 'sharp'
import exifr from 'exifr'
import * as core from '../src/index.mjs'

const run=promisify(execFile)
const cliEntry=path.resolve(import.meta.dirname,'../../cli/bin/filmframe.mjs')
const offlineHref=pathToFileURL(path.join(import.meta.dirname,'offline.mjs')).href
const callCli=async(...args)=>{
  const {stdout}=await run(process.execPath,['--import',offlineHref,cliEntry,...args,'--json'],{cwd:path.resolve(import.meta.dirname,'../../..'),windowsHide:true,maxBuffer:12e6})
  return JSON.parse(stdout)
}

async function makeScenicPhoto(file,w=900,h=600){
  await fs.mkdir(path.dirname(file),{recursive:true})
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs>
      <linearGradient id="sky" x2="0" y2="1"><stop offset="0%" stop-color="#3a688c"/><stop offset="100%" stop-color="#c9d9e4"/></linearGradient>
      <linearGradient id="lake" x2="0" y2="1"><stop offset="0%" stop-color="#5d8393"/><stop offset="100%" stop-color="#223b47"/></linearGradient>
    </defs>
    <rect width="${w}" height="${h*.52}" fill="url(#sky)"/>
    <circle cx="${w*.72}" cy="${h*.22}" r="${h*.09}" fill="#e69f56"/>
    <path d="M0 ${h*.50} L${w*.22} ${h*.26} L${w*.42} ${h*.42} L${w*.65} ${h*.19} L${w*.86} ${h*.38} L${w} ${h*.32} V${h*.56} H0 Z" fill="#4f5f66"/>
    <path d="M${w*.54} ${h*.28} L${w*.65} ${h*.19} L${w*.74} ${h*.29} L${w*.64} ${h*.25} Z" fill="#f1efe9"/>
    <rect y="${h*.54}" width="${w}" height="${h*.46}" fill="url(#lake)"/>
    <path d="M0 ${h*.72} L${w*.38} ${h*.86} L0 ${h*.95} Z" fill="#8f6c48"/>
  </svg>`
  await sharp(Buffer.from(svg))
    .withMetadata({orientation:1})
    .withExifMerge({IFD0:{Make:'FUJIFILM',Model:'GFX100 II'},IFD2:{LensModel:'GF55mm',FocalLength:'55/1',FNumber:'8/1',ExposureTime:'1/250',ISOSpeedRatings:'80',DateTimeOriginal:'2026:12:14 08:30:00'}})
    .jpeg({quality:94,chromaSubsampling:'4:4:4'}).toFile(file)
}

const meanAbsDiff=(a,b)=>{
  let s=0
  for(let i=0;i<a.length;i++)s+=Math.abs(a[i]-b[i])
  return s/a.length
}

test('abstract-2.0 · Schema 校验与多档/CLI 参数解析',async t=>{
  assert.equal(core.ABSTRACT_IMPL,'abstract-2.0')
  assert.deepEqual(core.ABSTRACT_STYLES.map(s=>s.id),['woodblock','swiss','topo','mineral'])
  assert.deepEqual(core.ABSTRACT_LAYOUTS.map(l=>l.id),['asymmetric','monograph','gallery'])
  assert.deepEqual(core.ABSTRACT_PALETTES.map(p=>p.id),['faithful','muted','mineral'])
  assert.deepEqual(core.ABSTRACT_PAPERS.map(p=>p.id),['chalk','warm_cotton','gallery_grey'])
  assert.equal(core.ABSTRACT_DENSITY_LEVELS.length,5)
  assert.equal(core.ABSTRACT_FIDELITY_LEVELS.length,5)

  const schema=core.getOptionSchema()
  assert.ok(schema.choices.profile.includes('abstract'))
  assert.deepEqual(schema.ranges.abstractDensity,[1,5])
  assert.deepEqual(schema.ranges.abstractFidelity,[1,5])
  assert.deepEqual(schema.choices.artPaper,['linen','postcard','album','cotton','xuan'])
  assert.deepEqual(schema.choices.artDecor,['rich','minimal'])

  assert.equal(core.checkOptions({abstractDensity:'4',abstractFidelity:'5'}).abstractDensity,4)
  assert.equal(core.checkOptions({abstractFidelity:'5'}).abstractFidelity,5)
  assert.deepEqual(core.checkOptions({deliverProfiles:'abstract,video,master,video'}).deliverProfiles,['video','master','abstract'])
  for(const bad of ['0','6','2.5','','   ',NaN,null])assert.throws(()=>core.checkOptions({abstractDensity:bad}),/abstractDensity/)
  for(const bad of ['0','6','2.5','','   ',NaN,null])assert.throws(()=>core.checkOptions({abstractFidelity:bad}),/abstractFidelity/)
  for(const bad of ['invalid','',123])assert.throws(()=>core.checkOptions({abstractStyle:bad}),/abstractStyle/)
  assert.throws(()=>core.checkOptions({abstractLayout:'bad'}),/abstractLayout/)
  assert.throws(()=>core.checkOptions({abstractPalette:'bad'}),/abstractPalette/)
  assert.throws(()=>core.checkOptions({abstractPaper:'bad'}),/abstractPaper/)
  assert.throws(()=>core.checkOptions({abstractShowPalette:'yes'}),/abstractShowPalette/)
  for(const bad of ['',[],['bad'],['video','unknown']])assert.throws(()=>core.checkOptions({deliverProfiles:bad}),/deliverProfiles/)

  const dir=await fs.mkdtemp(path.join(import.meta.dirname,'abs-cli-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:5}))
  const f=path.join(dir,'样片.jpg')
  await makeScenicPhoto(f,450,300)
  await assert.rejects(callCli('plan',f,'--deliver-profiles',''))
  const dry=await callCli('render',f,'--profile','abstract','--abstract-style','topo','--abstract-layout','monograph','--abstract-density','4','--abstract-fidelity','4','--abstract-palette','mineral','--abstract-paper','warm_cotton','--no-abstract-show-palette','--dry-run')
  assert.equal(dry.jobs[0].abstract.style,'topo')
  assert.equal(dry.jobs[0].abstract.layout,'monograph')
  assert.equal(dry.jobs[0].abstract.density,4)
  assert.equal(dry.jobs[0].abstract.fidelity,4)
  assert.equal(dry.jobs[0].abstract.paletteMode,'mineral')
  assert.equal(dry.jobs[0].abstract.paper,'warm_cotton')
  assert.equal(dry.jobs[0].abstract.showPalette,false)
})

test('abstract-2.0 · 四大半具象流派双跑确定性、原图结构可辨识度及互异度',async t=>{
  const dir=await fs.mkdtemp(path.join(import.meta.dirname,'abs-gen-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:5}))
  const f=path.join(dir,'山湖 # [01].jpg')
  await makeScenicPhoto(f,900,600)

  const pearson=(a,b)=>{
    let sa=0,sb=0
    for(let i=0;i<a.length;i++){sa+=a[i];sb+=b[i]}
    const ma=sa/a.length,mb=sb/b.length
    let num=0,da=0,db=0
    for(let i=0;i<a.length;i++){const x=a[i]-ma,y=b[i]-mb;num+=x*y;da+=x*x;db+=y*y}
    return num/Math.max(1e-6,Math.sqrt(da*db))
  }
  const origGray=await sharp(f).resize(48,32,{fit:'fill'}).greyscale().raw().toBuffer()

  const bufs={}
  for(const style of ['woodblock','swiss','topo','mineral']){
    const r1=await core.generateAbstractArtwork(f,null,640,400,{abstractStyle:style,abstractDensity:3,abstractFidelity:3,abstractPalette:'faithful'},false)
    const r2=await core.generateAbstractArtwork(f,null,640,400,{abstractStyle:style,abstractDensity:3,abstractFidelity:3,abstractPalette:'faithful'},false)
    assert.ok(r1.png.equals(r2.png),style+' 双跑必须逐字节一致')
    assert.equal(r1.seed,r2.seed)
    assert.equal(r1.info.fidelity,3)
    assert.equal(r1.palette4.length,4)
    const meta=await sharp(r1.png).metadata()
    assert.equal(meta.hasAlpha,true)
    assert.deepEqual([meta.width,meta.height],[640,400])
    const rgba=await sharp(r1.png).ensureAlpha().raw().toBuffer()
    let nonEmpty=0
    for(let i=3;i<rgba.length;i+=4)if(rgba[i]>8)nonEmpty++
    const cov=nonEmpty/(640*400)
    assert.ok(cov>=0.12&&cov<=0.92,`${style} 有效透明覆盖率应在合理留白范围内，实测 ${cov.toFixed(3)}`)
    // 合成到统一柔白底后比较各流派显著像素差异及与原图的结构相关性
    const comp=await sharp({create:{width:640,height:400,channels:3,background:'#F3F2EE'}}).composite([{input:r1.png,left:0,top:0}]).removeAlpha().raw().toBuffer()
    bufs[style]=comp
    const artGray=await sharp(comp,{raw:{width:640,height:400,channels:3}}).extract({left:44,top:30,width:552,height:340}).resize(48,32,{fit:'fill'}).greyscale().raw().toBuffer()
    const corr=pearson(origGray,artGray)
    assert.ok(corr>=0.38,`${style} 默认半具象档应保留明显原图明暗结构（相关性 >= 0.38），实测 ${corr.toFixed(3)}`)
  }
  const styles=['woodblock','swiss','topo','mineral']
  for(let i=0;i<styles.length;i++)for(let j=i+1;j<styles.length;j++){
    const diff=meanAbsDiff(bufs[styles[i]],bufs[styles[j]])
    assert.ok(diff>8,`${styles[i]} 与 ${styles[j]} 必须显著互异，实测平均差异 ${diff.toFixed(2)}`)
  }
  // 还原度 1 < 3 < 5 对原图贴合单调变化，密度与色调模式亦产生有效变化
  const f1=await core.generateAbstractArtwork(f,null,480,300,{abstractStyle:'swiss',abstractDensity:3,abstractFidelity:1,abstractPalette:'faithful'},true)
  const f5=await core.generateAbstractArtwork(f,null,480,300,{abstractStyle:'swiss',abstractDensity:3,abstractFidelity:5,abstractPalette:'faithful'},true)
  assert.ok(!f1.png.equals(f5.png))
  const d1=await core.generateAbstractArtwork(f,null,480,300,{abstractStyle:'topo',abstractDensity:1,abstractFidelity:2,abstractPalette:'faithful'},true)
  const d5=await core.generateAbstractArtwork(f,null,480,300,{abstractStyle:'topo',abstractDensity:5,abstractFidelity:5,abstractPalette:'mineral'},true)
  assert.ok(!d1.png.equals(d5.png))
})

test('abstract-2.0 · 三版式三纸底、1:1 原图直通、零碰撞与外部 PNG 覆写恢复',async t=>{
  const dir=await fs.mkdtemp(path.join(import.meta.dirname,'abs 空格 # [01] %-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:5}))
  const f=path.join(dir,'高原.jpg'),extPng=path.join(dir,'外插画.png'),out=path.join(dir,'out')
  await makeScenicPhoto(f,960,640)
  await sharp(Buffer.from('<svg width="420" height="240" xmlns="http://www.w3.org/2000/svg"><circle cx="210" cy="120" r="95" fill="#1e78c8"/></svg>')).png().toFile(extPng)

  // 验证 3 版式与 3 纸底
  const paperCorner={}
  for(const [layout,paper] of [['asymmetric','chalk'],['monograph','warm_cotton'],['gallery','gallery_grey']]){
    const res=await core.execute({output:out,options:{profile:'abstract',abstractLayout:layout,abstractPaper:paper},jobs:[{id:'j-'+layout,sources:[f],workTitle:'冬日山脊 Winter Ridge'}]},{force:true})
    const item=JSON.parse(await fs.readFile(res.manifest,'utf8')).items[0]
    const ab=item.outputs.abstract
    assert.equal(ab.style,'abstract')
    assert.equal(ab.photoScale,1)
    assert.equal(ab.abstract.impl,'abstract-2.0')
    assert.equal(ab.abstract.source,'generated')
    assert.equal(ab.abstract.layout,layout)
    assert.equal(ab.abstract.paper,paper)

    const p=ab.photoRects[0],ar=ab.abstract.artworkRect,tr=ab.abstract.textRect
    assert.deepEqual([p.width,p.height],[960,640])
    assert.ok(p.y+p.height<ar.y&&p.y+p.height<tr.y,'照片严格位于上方且无碰撞')
    if(layout==='asymmetric')assert.ok(ar.x+ar.width<tr.x,'非对称布局左图右文无重叠')
    else assert.ok(ar.y+ar.height<tr.y,'图录与居中布局图上文下无重叠')
    assert.ok(tr.x+tr.width<=ab.width&&tr.y+tr.height<=ab.height)

    // 1:1 像素校验
    const srcPx=await sharp(f).extract({left:420,top:280,width:24,height:24}).removeAlpha().raw().toBuffer()
    const outPx=await sharp(ab.path).extract({left:p.x+420,top:p.y+280,width:24,height:24}).removeAlpha().raw().toBuffer()
    assert.ok(meanAbsDiff(srcPx,outPx)<5)
    const ex=await exifr.parse(ab.path,{translateValues:false})
    assert.deepEqual([ex.Orientation,ex.ExifImageWidth,ex.ExifImageHeight],[1,ab.width,ab.height])
    assert.equal((await sharp(ab.path).metadata()).chromaSubsampling,'4:4:4')
    paperCorner[paper]=await sharp(ab.path).extract({left:4,top:4,width:4,height:4}).removeAlpha().raw().toBuffer()
  }
  assert.ok(meanAbsDiff(paperCorner.chalk,paperCorner.warm_cotton)>3)
  assert.ok(meanAbsDiff(paperCorner.chalk,paperCorner.gallery_grey)>6)

  // inspect 支持 abstract
  const ins=await core.inspect(f,{profile:'abstract'})
  assert.ok(ins.abstract?.artworkRect&&ins.abstract?.textRect)

  // 外部透明 PNG 覆写与解除恢复
  const map1=await core.bindAbstract(null,f,extPng)
  const plan={output:path.join(dir,'out-ext'),options:{profile:'abstract'},jobs:[{id:'ext1',sources:[f],workTitle:'外覆测试'}]}
  const rExt=await core.execute(plan,{force:true},false,{editorialMapData:map1})
  const abExt=JSON.parse(await fs.readFile(rExt.manifest,'utf8')).items[0].outputs.abstract
  assert.equal(abExt.abstract.source,'external')
  assert.equal(abExt.abstract.assetPath,path.resolve(extPng))
  assert.ok(abExt.abstract.alphaBounds.width>150)

  const map2=await core.bindAbstract(map1,f,null)
  const rGen=await core.execute(plan,{force:true},false,{editorialMapData:map2})
  const abGen=JSON.parse(await fs.readFile(rGen.manifest,'utf8')).items[0].outputs.abstract
  assert.equal(abGen.abstract.source,'generated')
  assert.equal(abGen.abstract.assetPath,undefined)
})

test('deliverProfiles 多档组合、跨页安全跳过与缓存严格隔离',async t=>{
  const dir=await fs.mkdtemp(path.join(import.meta.dirname,'abs-cache-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:5}))
  const f1=path.join(dir,'1.jpg'),f2=path.join(dir,'2.jpg')
  await makeScenicPhoto(f1,600,400)
  await makeScenicPhoto(f2,600,400)

  // 1. 多档组合导出 master + art + abstract
  const multiPlan={output:path.join(dir,'out-multi'),options:{deliverProfiles:['master','art','abstract'],artPaper:'cotton',abstractStyle:'swiss'},jobs:[{id:'m1',sources:[f1],workTitle:'Multi'}]}
  const mRes=await core.execute(multiPlan)
  const mItem=JSON.parse(await fs.readFile(mRes.manifest,'utf8')).items[0]
  assert.deepEqual(Object.keys(mItem.outputs).sort(),['abstract','art','master'])
  const html=await fs.readFile(mRes.preview,'utf8')
  assert.match(html,/Abstract/)

  // 2. 跨页任务显式 deliverProfiles 安全跳过 art/abstract 并写 warnings
  const spreadPlan={output:path.join(dir,'out-spread'),options:{deliverProfiles:['video','art','abstract'],videoBase:'640x360',videoScale:1},jobs:[{id:'sp1',preset:'spread_pair',sources:[f1,f2]}]}
  const spRes=await core.execute(spreadPlan)
  const spItem=JSON.parse(await fs.readFile(spRes.manifest,'utf8')).items[0]
  assert.deepEqual(Object.keys(spItem.outputs),['video'])
  assert.ok(spItem.warnings.some(w=>w.includes('跨页任务已跳过仅支持单图的档位: art')))
  assert.ok(spItem.warnings.some(w=>w.includes('跨页任务已跳过仅支持单图的档位: abstract')))
  await assert.rejects(core.execute({...spreadPlan,options:{deliverProfiles:['art','abstract']}}),/跨页任务不支持仅单图档位/)
  await assert.rejects(core.execute({output:dir,options:{profile:'abstract'},jobs:[{id:'sp2',preset:'spread_pair',sources:[f1,f2]}]}),/艺术\/抽象画档仅支持单图/)

  // 3. 缓存隔离：非 art 档改 artPaper 不破缓存；非 abstract 档改全部 abstract* 参数 100% 命中
  const cPlan={output:path.join(dir,'out-cache'),options:{profile:'master'},jobs:[{id:'c1',sources:[f1]}]}
  assert.equal((await core.execute(cPlan)).rendered,1)
  const hit1=await core.execute(cPlan,{artPaper:'xuan',artDecor:'minimal',abstractStyle:'mineral',abstractLayout:'gallery',abstractDensity:5,abstractFidelity:5,abstractPalette:'muted',abstractPaper:'gallery_grey',abstractShowPalette:false})
  assert.equal(hit1.cacheHits,1);assert.equal(hit1.rendered,0)

  const artPlan={output:path.join(dir,'out-cache-art'),options:{profile:'art'},jobs:[{id:'a1',sources:[f1]}]}
  assert.equal((await core.execute(artPlan)).rendered,1)
  const hit2=await core.execute(artPlan,{abstractStyle:'topo',abstractLayout:'monograph',abstractDensity:1,abstractFidelity:1,abstractPalette:'mineral',abstractPaper:'warm_cotton',abstractShowPalette:false})
  assert.equal(hit2.cacheHits,1);assert.equal(hit2.rendered,0)

  const absPlan={output:path.join(dir,'out-cache-abs'),options:{profile:'abstract'},jobs:[{id:'b1',sources:[f1]}]}
  assert.equal((await core.execute(absPlan)).rendered,1)
  const hit3=await core.execute(absPlan,{artPaper:'xuan',artDecor:'minimal',artStyle:5,artExtend:4,artNotes:'忽略',artLocation:'忽略',artDate:'2020-01-01'})
  assert.equal(hit3.cacheHits,1);assert.equal(hit3.rendered,0)
})
