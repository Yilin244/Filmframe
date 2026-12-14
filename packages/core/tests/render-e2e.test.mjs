import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import exifr from 'exifr'
import {hashFile} from '../src/planner.mjs'

const run=promisify(execFile),here=path.dirname(fileURLToPath(import.meta.url)),root=path.dirname(here)
const ref=path.resolve(root,'../../licenses'),cli=path.resolve(root,'../cli/bin/filmframe.mjs')
import {scenery} from './scenery.mjs'
const read=f=>fs.readFile(f,'utf8').then(JSON.parse)
let logoDir
async function call(...args){
  if(logoDir)args.push('--logo-dir',logoDir)
  const {stdout}=await run(process.execPath,['--import',pathToFileURL(path.join(here,'offline.mjs')).href,cli,...args,'--json'],{cwd:path.dirname(root),windowsHide:true,maxBuffer:12e6})
  return JSON.parse(stdout)
}
async function tree(dir){
  // Distinguish an absent checkout from an empty or unreadable tree.
  if(dir===ref){
    try{await fs.lstat(dir)}catch(e){if(e.code==='ENOENT')return ['absent',dir];throw e}
  }
  const files=[]
  async function walk(at){
    for(const e of await fs.readdir(at,{withFileTypes:true})){
      const f=path.join(at,e.name)
      if(e.isDirectory())await walk(f)
      else files.push([path.relative(dir,f),await hashFile(f),(await fs.stat(f)).mtimeMs])
    }
  }
  await walk(dir);return [files.length,createHash('sha256').update(JSON.stringify(files.sort((a,b)=>a[0].localeCompare(b[0])))).digest('hex')]
}
async function photo(f,w,h,n=29,brand,orientation=1){
  await fs.mkdir(path.dirname(f),{recursive:true})
  let im=sharp(scenery(n)).resize(w,h,{fit:'cover'})
  if(brand){
    im=im.withMetadata({orientation}).withExifMerge({IFD0:{Make:brand,Model:brand==='SONY'?'ILCE-7RM5':'GFX100 II'},
      IFD2:{LensModel:'Test 55mm',FocalLength:'55/1',FNumber:'8/1',ExposureTime:'1/250',ISOSpeedRatings:'80',DateTimeOriginal:'2026:12:01 09:42:15'}})
  }
  await im.jpeg({quality:88}).toFile(f)
}
const size=p=>[p.width,p.height]
async function patch(file,x,y){
  return sharp(file,{limitInputPixels:false}).extract({left:x,top:y,width:8,height:8}).removeAlpha().raw().toBuffer()
}
async function assertSize(output,w,h){
  const m=await sharp(output.path,{limitInputPixels:false}).metadata()
  assert.deepEqual(size(m),[w,h]);assert.deepEqual(size(output),[w,h])
  assert.equal(m.space,'srgb');assert.ok(m.icc);assert.equal(m.chromaSubsampling,'4:4:4')
  const e=await exifr.parse(output.path,{translateValues:false})
  assert.deepEqual([e.Orientation,e.ExifImageWidth,e.ExifImageHeight,e.ImageWidth,e.ImageHeight],[1,w,h,w,h])
}
async function luma(out,source){
  const r=out.logoRect
  assert.ok(r)
  const mask=await sharp(source).trim({background:'#00000000',threshold:8}).resize(r.width,r.height,{fit:'fill'}).ensureAlpha().raw().toBuffer()
  const rgb=await sharp(out.path).extract({left:r.x,top:r.y,width:r.width,height:r.height}).removeAlpha().raw().toBuffer()
  let sum=0,n=0
  for(let i=0;i<r.width*r.height;i++)if(mask[4*i+3]>=220){
    sum+=rgb[3*i]*.2126+rgb[3*i+1]*.7152+rgb[3*i+2]*.0722;n++
  }
  assert.ok(n>50);return {value:+(sum/n).toFixed(2),inkPixels:n}
}
test('任务书第 10 节 · 实际 CLI、完整分辨率和留存样张',async t=>{
  const tmp=await fs.mkdtemp(path.join(here,'run-')),input=path.join(tmp,'input'),out=path.join(tmp,'out')
  logoDir=path.join(tmp,'marks')
  await fs.mkdir(logoDir)
  for(const name of ['Fujifilm_logo_logotype.png','sony-logo.png']){
    const mark=Buffer.from('<svg width="340" height="120" xmlns="http://www.w3.org/2000/svg"><path fill="#222" d="M10 10h300v35h-120v65H90V45H10Z"/></svg>')
    await sharp(mark).png().toFile(path.join(logoDir,name))
  }
  const srcSig=await tree(ref),before=new Map(),results=[],items=new Map(),checks={}
  async function remember(f){before.set(f,await hashFile(f))}
  async function manifest(res){return (await read(res.manifest)).items}
  function record(name,i){
    const data=p=>p&&({width:p.width,height:p.height,bytes:p.bytes,ms:p.elapsedMs,rects:p.photoRects,overlay:p.overlayMode})
    results.push({name,input:i.nativeDimensions.map(size),video:data(i.outputs.video),master:data(i.outputs.master)})
    items.set(name,i)
  }
  async function one(name,w,h,n,brand,opts=[],orient=1){
    const f=path.join(input,name+'.jpg');await photo(f,w,h,n,brand,orient);await remember(f)
    const [i]=await manifest(await call('render',f,'-o',out,...opts))
    record(name,i);return i
  }
  async function body(i,w,h){
    const q=i.outputs.master,r=q.photoRects[0];assert.equal(q.photoScale,1);assert.deepEqual(size(r),[w,h])
    const x=Math.floor(w*.43),y=Math.floor(h*.57)
    const a=await sharp(i.sources[0],{limitInputPixels:false}).rotate().extract({left:x,top:y,width:8,height:8}).removeAlpha().raw().toBuffer()
    const b=await patch(q.path,x+r.x,y+r.y);assert.ok(a.reduce((sum,v,j)=>sum+Math.abs(v-b[j]),0)/a.length<6)
  }
  try{
    await t.test('1 · GFX100 II 与 A7R V，双档、ICC、拍摄 EXIF、母版像素',async()=>{
      for(const [name,w,h,n,brand] of [['富士 # & [冬湖]',11648,8736,29,'FUJIFILM'],['索尼 山脊',9504,6336,28,'SONY']]){
        const i=await one(name,w,h,n,brand,['--style','minimal','--with-exif','--preset','gallery_card','--caption','冬日山口'])
        await assertSize(i.outputs.video,5760,3240)
        await assertSize(i.outputs.master,w+2*Math.round(h*.04),h+Math.round(h*.04)+Math.round(h*.07))
        await body(i,w,h)
        for(const q of Object.values(i.outputs)){
          const e=await exifr.parse(q.path,{translateValues:false})
          assert.equal(e.Make,brand);assert.equal(e.LensModel,'Test 55mm');assert.equal(e.FNumber,8);assert.equal(e.ISO,80);assert.equal(e.ExposureTime,1/250);assert.ok(e.DateTimeOriginal)
        }
      }
    })
    await t.test('2 · Orientation=6，检查旋正像素与两档 EXIF',async()=>{
      const i=await one('方向6',2100,1400,29,'SONY',['--style','minimal','--with-exif'],6)
      assert.deepEqual(i.nativeDimensions.map(size),[[1400,2100]])
      await assertSize(i.outputs.video,5760,3240);await assertSize(i.outputs.master,1498,2254);await body(i,1400,2100)
    })
    await t.test('3 · 两张宽幅按高展开、短边栏高与 16:9 全览',async()=>{
      for(const [name,w,h] of [['65比24',11648,4300],['全景',14000,4000]]){
        const i=await one(name,w,h,30,'FUJIFILM',['--style','minimal','--with-exif','--wide-also-letterbox','--preset','gallery_card'])
        assert.equal(i.aspectClass,'ultra_wide');assert.equal(i.recommendedMotion,'pan_horizontal')
        await assertSize(i.outputs.video,2*Math.round(3240*w/h/2),3240)
        assert.deepEqual(size(await sharp(i.outputs.video.letterboxPath).metadata()),[5760,3240])
        await assertSize(i.outputs.master,w+2*Math.round(.04*h),h+Math.round(.04*h)+Math.round(.07*h));await body(i,w,h)
      }
    })
    await t.test('4 · 4000×8800 竖接片及仰摇提示',async()=>{
      const i=await one('长竖幅',4000,8800,29,undefined,['--tall-also-letterbox'])
      assert.equal(i.aspectClass,'ultra_tall');assert.equal(i.recommendedMotion,'tilt_vertical')
      await assertSize(i.outputs.video,5760,12672);await body(i,4000,8800)
      assert.deepEqual(size(await sharp(i.outputs.video.letterboxPath).metadata()),[5760,3240])
    })
    await t.test('5 · 胶卷、黑边、章节配对、双联左图像素坐标',async()=>{
      const chapter=path.join(tmp,'胶片章'),film=path.join(chapter,'03-film','Portra800','冬湖')
      const ground=path.join(film,'01横.jpg'),border=path.join(film,'02黑边.jpg')
      await photo(ground,1480,1200);await remember(ground)
      await sharp(ground).extend({top:52,bottom:52,left:52,right:52,background:'#080808'}).jpeg().toFile(border);await remember(border)
      for(const [n,b] of [[28,'03左'],[29,'04右']]){const f=path.join(film,b+'.jpg');await photo(f,980,1200,n);await remember(f)}
      const entries=await manifest(await call('chapter',chapter,'--chapter-groups','01-main,02-select,03-film','--style','minimal','--with-exif','--json'))
      assert.equal(entries.length,3)
      for(const i of entries){
        assert.equal(i.locationHint,'冬湖');assert.equal(i.filmStock,'KODAK PORTRA 800');assert.deepEqual(i.exif,{})
        for(const q of Object.values(i.outputs))assert.doesNotMatch(q.labels.join(' '),/undefined|null|\|\s*\|/)
        record(path.parse(i.sources[0]).name,i)
      }
      const b=entries.find(i=>i.filmMode==='film_raw_border')
      assert.deepEqual(b.outputs.master.labels,[]);assert.deepEqual(size(b.outputs.master),[1584,1304]);assert.deepEqual(b.outputs.master.photoRects[0],{x:0,y:0,width:1584,height:1304})
      const sp=entries.find(i=>i.preset==='spread_pair')
      for(const q of Object.values(sp.outputs)){
        const [step1,step2]=q.sequenceFrames,r=q.photoRects[0],r2=q.photoRects[1]
        const region={left:r.x+12,top:r.y+12,width:r.width-24,height:r.height-24}
        const pixels=f=>sharp(f,{limitInputPixels:false}).extract(region).raw().toBuffer()
        assert.ok((await pixels(step1)).equals(await pixels(step2)))
        const scan=async f=>{const {data}=await sharp(f).extract({left:r.x-12,top:r.y+Math.round(r.height*.22),width:80,height:1}).removeAlpha().raw().toBuffer({resolveWithObject:true});return Array.from({length:80},(_,i)=>data[3*i]).findIndex(v=>v>55)}
        const x1=await scan(step1),x2=await scan(step2);assert.ok(x1>=0);assert.equal(x1,x2)
        const p1=await patch(step1,r2.x+50,r2.y+50),p2=await patch(step2,r2.x+50,r2.y+50);assert.ok(!p1.equals(p2));assert.equal(await hashFile(step2),await hashFile(q.path))
      }
      checks.progressiveOffsetPx=0
    })
    await t.test('6 · 暗底成品的富士、索尼 Logo 字形像素平均亮度',async()=>{
      for(const [name,logo] of [['富士 # & [冬湖]','Fujifilm_logo_logotype.png'],['索尼 山脊','sony-logo.png']]){
        const row=results.find(r=>r.name===name);row.logo={}
        for(const [p,q] of Object.entries(items.get(name).outputs)){
          const value=await luma(q,path.join(logoDir,logo));row.logo[p]=value;assert.ok(value.value>=120,JSON.stringify(value))
        }
      }
    })
    await t.test('7 · 中文空格 # & []，逐图 SHA-256 与上游全树快照',async()=>{
      assert.ok([...before.keys()].some(f=>f.includes('# & [')))
      const contact=await fs.readFile(path.join(out,'preview.html'),'utf8');assert.ok(!contact.includes('file://'))
      for(const [f,sha] of before)assert.equal(await hashFile(f),sha)
      assert.deepEqual(await tree(ref),srcSig)
      checks.inputHashes=Object.fromEntries([...before].map(([f,h])=>[path.relative(tmp,f),h]));checks.referenceTree=srcSig
    })
    await t.test('8 · 二次命中、inspect、plan 微调、两种透明遮罩、工作区入口与署名',async()=>{
      const i=items.get('富士 # & [冬湖]'),time=performance.now()
      const hit=await call('render',i.sources[0],'-o',out,'--style','minimal','--with-exif','--preset','gallery_card','--caption','冬日山口')
      assert.equal(hit.cacheHits,1);assert.equal(hit.rendered,0);checks.cacheMs=Math.round(performance.now()-time)
      const g=await call('inspect',i.sources[0]);assert.equal(g.width,11648)
      const planFile=path.join(tmp,'plan.json'),small=path.join(tmp,'edit')
      await photo(path.join(small,'1.jpg'),480,320);await photo(path.join(small,'2.jpg'),480,320,28)
      await call('plan',small,'-o',planFile,'--profile','video','--video-base','320x180')
      const p=await read(planFile);assert.equal(p.jobs.length,2)
      assert.equal((await call('execute',planFile)).rendered,2)
      p.jobs[1].caption='山口';p.jobs[1].bg='blur';await fs.writeFile(planFile,JSON.stringify(p))
      const edit=await call('execute',planFile);assert.equal(edit.rendered,1);assert.equal(edit.cacheHits,1)
      const masks=await call('matte','-o',path.join(tmp,'overlays'))
      for(const [k,q] of masks.outputs.entries()){
        assert.equal(q.windowHeight,[1634,2452][k]);const y=(q.height-q.windowHeight)/2
        const a=await sharp(q.path).extract({left:10,top:y-1,width:1,height:3}).raw().toBuffer()
        assert.deepEqual([...a],[0,0,0,255,0,0,0,0,0,0,0,0])
      }
      checks.mattes=masks.outputs.map(({path,...o})=>o)
      const cliPkg=await read(path.join(root,'../cli/package.json'))
      assert.equal(cliPkg.name,'@filmframe/cli')
      assert.equal(cliPkg.dependencies['@filmframe/core'],'workspace:*')
      assert.equal(path.resolve(root,'../cli',cliPkg.bin.filmframe),cli)
      const snapshot=await read(path.join(here,'reference-hashes.json'))
      const references=Object.entries(snapshot).filter(([f])=>f.startsWith('licenses/'))
      assert.equal(references.length,3)
      for(const [f,h] of references)assert.equal(await hashFile(path.resolve(root,'../..',f)),h)
      await assert.rejects(fs.access(path.resolve(root,'../../assets/logos')),/ENOENT/)
      await assert.rejects(fs.access(path.resolve(root,'assets/logos')),/ENOENT/)
    })
    await t.test('9 · 七预设实拍风景样张与可离线联系表',async()=>{
      const dir=path.join(tmp,'sample-preview'),fixtures=path.join(tmp,'fixtures'),left=path.join(fixtures,'冬湖西岸.jpg'),right=path.join(fixtures,'林线.jpg')
      await photo(left,980,1200,28);await photo(right,980,1200,29)
      const wide=path.join(fixtures,'宽幅山脊.jpg'),tall=path.join(fixtures,'长竖林线.jpg'),raw=path.join(fixtures,'Portra800','原厂黑边.jpg'),gallery=path.join(fixtures,'雪山与林线.jpg')
      await photo(gallery,3840,2400,29,'FUJIFILM');await photo(wide,7200,2600,30,'SONY');await photo(tall,3840,8448,29)
      await fs.mkdir(path.dirname(raw),{recursive:true})
      await sharp(scenery(28)).resize(1480,1200,{fit:'cover'}).extend({top:60,bottom:60,left:60,right:60,background:'#070707'}).jpeg().toFile(raw)
      const jobs=[
        ['gallery_card',[gallery],{caption:'雪山与林线',profile:'both'}],
        ['gallery_card',[wide],{caption:'远山',wideAlsoLetterbox:true,profile:'both'}],
        ['gallery_card',[tall],{caption:'林线',tallAlsoLetterbox:true}],
        ['film_6x7_archive',[raw],{profile:'both'}],
        ['native_frame',[scenery(31)],{caption:'远岸',transparentOuter:true}],
        ['vertical_dark_blur',[right],{}],['spread_pair',[left,right],{progressive:true}],
        ['film_6x7_archive',[scenery(28)],{filmStock:'Portra160'}],['flash_montage',[scenery(30)],{}]
      ].map(([preset,sources,opt],k)=>({id:'sample-'+k,preset,sources,...opt}))
      const p=path.join(fixtures,'sample-plan.json')
      await fs.writeFile(p,JSON.stringify({output:dir,options:{profile:'video'},overlays:true,jobs},null,2))
      for(const f of new Set(jobs.flatMap(j=>j.sources)))await remember(f)
      const res=await call('execute',p),m=await read(res.manifest)
      assert.deepEqual(m.overlays.map(q=>q.windowHeight),[1634,2452])
      const html=await fs.readFile(res.preview,'utf8')
      for(const match of html.matchAll(/(?:src|href|data-frame)="([^"]+)"/g))await fs.access(path.resolve(dir,decodeURIComponent(match[1])))
      assert.equal(new Set([...m.items.map(i=>i.preset),'cinema_235_matte']).size,7)
      assert.ok(m.items.find(i=>i.preset==='native_frame').outputs.video.path.endsWith('.png'))
      checks.samplePresets=[...new Set([...m.items.map(i=>i.preset),'cinema_235_matte'])]
    })
    await t.test('额外 · 章节 A/B 分流、四张竖图配对、普通横图快闪，以及大图并发上限',async()=>{
      const ch=path.join(tmp,'chapter'),a=path.join(ch,'01-main'),b=path.join(ch,'02-select')
      await photo(path.join(a,'wide.jpg'),8100,600);await photo(path.join(a,'vertical.jpg'),180,240)
      for(let k=0;k<4;k++)await photo(path.join(b,k+'.jpg'),180,240)
      await photo(path.join(b,'last.jpg'),360,240)
      const dry=await call('chapter',ch,'--chapter-groups','01-main,02-select,03-film','--selected-gallery','--dry-run','--video-base','480x270')
      assert.deepEqual(dry.jobs.map(j=>j.preset).sort(),['vertical_dark_blur','gallery_card','spread_pair','spread_pair','flash_montage','gallery_card'].sort())
      assert.ok(dry.jobs.filter(j=>j.preset==='spread_pair').every(j=>j.progressive&&j.sources.length===2))
      const real=await call('chapter',ch,'--chapter-groups','01-main,02-select,03-film','--profile','video','--video-base','480x270','--concurrency','8')
      assert.equal(real.workers,2);assert.equal((await read(real.manifest)).overlays.length,2)
    })
    await t.test('额外 · 超 16384 SVG 母版、三联序列、16-bit TIFF、源 ICC 与透明卡片',async()=>{
      const i=await one('超长 SVG',17000,850,29,'SONY',['--profile','master','--preset','gallery_card','--caption','雪山'])
      assert.equal(i.outputs.master.overlayMode,'svg');await body(i,17000,850)
      const pics=[]
      for(let k=0;k<3;k++){
        const f=path.join(tmp,k+'.tif')
        const p3=await sharp(scenery(28+k)).resize(180,240,{fit:'cover'}).withIccProfile('p3').png().toBuffer()
        await sharp(p3).keepIccProfile().toColourspace('rgb16').tiff({compression:'lzw'}).toFile(f)
        pics.push(f);await remember(f)
      }
      assert.equal((await sharp(pics[0]).metadata()).depth,'ushort')
      const [sp]=await manifest(await call('spread',...pics,'-o',out,'--profile','master','--progressive','--preserve-icc'))
      assert.equal(sp.outputs.master.sequenceFrames.length,3)
      const icc=async f=>(await sharp(f).metadata()).icc
      assert.ok((await icc(sp.outputs.master.path)).equals(await icc(pics[0])))
      const [card]=await manifest(await call('render',pics[0],'-o',out,'--profile','master','--preset','native_frame','--theme','chalk','--transparent-outer'))
      const meta=await sharp(card.outputs.master.path).metadata();assert.equal(meta.hasAlpha,true)
      assert.ok((await sharp(card.outputs.master.path).extract({left:0,top:0,width:1,height:1}).raw().toBuffer())[3]<128)
    })
    for(const [f,sha] of before)assert.equal(await hashFile(f),sha)
    for(const row of results){
      const i=items.get(row.name),logo=i.filmStock?'mamiya-logo.png':i.exif.make==='SONY'?'sony-logo.png':'Fujifilm_logo_logotype.png'
      for(const [profile,q] of Object.entries(i.outputs))if(q.logoRect&&!row.logo?.[profile]){
        row.logo??={};row.logo[profile]=await luma(q,path.join(logoDir,logo))
      }
    }
    await fs.writeFile(path.join(process.env.FILMFRAME_TEST_REPORT_DIR||tmp,'acceptance.json'),JSON.stringify({at:new Date().toISOString(),results,checks},null,2))
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})
