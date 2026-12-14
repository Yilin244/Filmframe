import test from 'node:test'
import {scenery} from './scenery.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import exifr from 'exifr'
import {formatFrameNo,hashFile} from '../src/planner.mjs'
import {lockOutput} from '../src/output.mjs'

const run=promisify(execFile)
const here=fileURLToPath(new URL('.',import.meta.url))
const entry=fileURLToPath(new URL('../../cli/bin/filmframe.mjs',import.meta.url))
const offline=new URL('offline.mjs',import.meta.url).href
const json=async f=>JSON.parse(await fs.readFile(f,'utf8'))
async function cli(...args){
  const {stdout}=await run(process.execPath,['--import',offline,entry,...args,'--json'],{windowsHide:true})
  return JSON.parse(stdout)
}
const small=['--video-base','640x360','--video-scale','1']
async function workspace(t){
  const dir=await fs.mkdtemp(path.join(here,'v11-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:120}))
  return dir
}
async function picture(file,w,h,color='#93b5cc',exif=false){
  await fs.mkdir(path.dirname(file),{recursive:true})
  let im=sharp({create:{width:w,height:h,channels:3,background:color}})
  if(exif)im=im.withMetadata({orientation:6}).withExifMerge({
    IFD0:{Make:'FUJIFILM',Model:'GFX100 II',Artist:'FilmFrame QA'},
    IFD2:{LensModel:'GF55mm',FocalLength:'55/1',FNumber:'8/1',ExposureTime:'1/250',ISOSpeedRatings:'80',
      DateTimeOriginal:'2026:01:22 10:31:29',OffsetTimeOriginal:'+08:00'}
  })
  await im.jpeg({quality:96}).toFile(file)
  return file
}
async function items(...args){return (await json((await cli(...args)).manifest)).items}
const pixels=(file,left,top,width,height)=>sharp(file,{limitInputPixels:false}).extract({left,top,width,height}).removeAlpha().raw().toBuffer()
const mean=data=>data.reduce((sum,v)=>sum+v,0)/data.length
// Quantization tables come from the finished JPEG stream, independently of manifest quality.
function tables(jpeg){
  const result=[]
  for(let pos=2;pos+4<=jpeg.length;){
    assert.equal(jpeg[pos],255)
    const marker=jpeg[pos+1]
    if(marker===0xda||marker===0xd9)break
    const length=jpeg.readUInt16BE(pos+2)
    assert.ok(length>=2)
    if(marker===0xdb)result.push(jpeg.subarray(pos+4,pos+2+length).toString('hex'))
    pos+=length+2
  }
  assert.ok(result.length)
  return result
}
async function encodedQuality(file,q){
  const ref=await sharp({create:{width:16,height:16,channels:3,background:'#947289'}})
    .jpeg({quality:q,chromaSubsampling:'4:4:4'}).toBuffer()
  assert.deepEqual(tables(await fs.readFile(file)),tables(ref))
  assert.equal((await sharp(file,{limitInputPixels:false}).metadata()).chromaSubsampling,'4:4:4')
}

test('T1 默认片门、视觉 EXIF 开关与内部拍摄元数据',async t=>{
  const tmp=await workspace(t),out=path.join(tmp,'out')
  const file=await picture(path.join(tmp,'camera.jpg'),1200,900,'#d3c4b2',true)
  const [item]=await items('render',file,'-o',out,...small)
  assert.equal(item.style,'cinema_gate');assert.equal(item.withExif,false)
  assert.equal(item.exif.dateTimeOriginal,'2026-01-22T10:31:29+08:00')
  const source=await exifr.parse(file,{translateValues:false,reviveValues:false})
  for(const [profile,q] of Object.entries(item.outputs)){
    assert.equal(q.style,'cinema_gate');assert.ok(q.cardRect);assert.equal(q.logoRect,undefined)
    if(profile==='master')assert.deepEqual(q.cardRect,{x:0,y:0,width:q.width,height:q.height})
    else assert.ok(q.cardRect.x>0||q.cardRect.y>0)
    assert.doesNotMatch(q.labels.join(' '),/mm|f\/|ISO|FUJIFILM|SONY|GFX/i)
    assert.match(q.labels.join(' '),/01A\s+STILL ARCHIVE/)
    const e=await exifr.parse(q.path,{translateValues:false,reviveValues:false})
    assert.deepEqual([e.Orientation,e.ImageWidth,e.ImageHeight,e.ExifImageWidth,e.ExifImageHeight],[1,q.width,q.height,q.width,q.height])
    for(const k of ['Make','Model','Artist','LensModel','FocalLength','FNumber','ISO','ExposureTime','DateTimeOriginal','OffsetTimeOriginal']){
      assert.ok(source[k]!==undefined,k);assert.equal(e[k],source[k],k)
    }
    await encodedQuality(q.path,profile==='video'?96:95)
  }
  await sharp({create:{width:240,height:64,channels:4,background:'#333'}}).extend({top:2,left:2,right:2,bottom:2,background:'#0000'}).png().toFile(path.join(tmp,'fujifilm.png'))
  const [withExif]=await items('render',file,'-o',out,'--logo-dir',tmp,'--with-exif','--caption','雪山','--profile','video',...small)
  assert.equal(withExif.withExif,true);assert.ok(withExif.outputs.video.logoRect)
  assert.match(withExif.outputs.video.labels.join(' '),/55mm/);assert.match(withExif.outputs.video.labels.join(' '),/雪山/)
  const [hidden]=await items('render',file,'-o',out,'--style','minimal','--with-exif','--no-exif','--profile','video',...small)
  assert.equal(hidden.withExif,false);assert.deepEqual(hidden.outputs.video.labels,[]);assert.equal(hidden.outputs.video.logoRect,undefined)
  for(const q of ['0','101','3.5'])await assert.rejects(cli('render',file,'--quality',q,'--dry-run'))
})

test('T2 帧号、场景和胶卷优先级、计划覆写与增量缓存',async t=>{
  const tmp=await workspace(t),neutral=path.join(tmp,'普通'),out=path.join(tmp,'out')
  const files=[]
  for(const name of ['01.jpg','02.jpg','03_帕米尔.jpg'])files.push(await picture(path.join(neutral,name),420,315))
  const rows=await items('render',neutral,'-o',out,'--profile','video',...small)
  assert.deepEqual(rows.map(i=>i.frameNumbers),[['01A'],['02A'],['03A']])
  assert.ok(rows.every(i=>i.tag==='STILL ARCHIVE'&&!i.outputs.video.labels.join(' ').includes('WINTER')))
  assert.equal(formatFrameNo(100),'100A')
  const transparent=await cli('render',files[0],'--profile','master','--transparent-outer','--dry-run')
  assert.deepEqual(transparent.jobs[0].frameNumbers,[])
  const tags=[['01_帕米尔_1221-1229','PAMIR · WINTER'],['阿里','NGARI · WINTER'],['藏西','NGARI · WINTER'],
    ['藏南','SOUTHERN TIBET'],['藏东南','NYINGCHI · WINTER'],['林芝','NYINGCHI · WINTER']]
  const rules=['--tag-rules',JSON.stringify(tags.map(([contains,label])=>({contains,label})))]
  for(const [chapter,label] of tags){
    const f=await picture(path.join(tmp,chapter,'景.jpg'),320,240)
    assert.equal((await cli('plan',f,...rules,'--dry-run')).jobs[0].resolvedTag,label)
    if(chapter.includes('帕米尔')){
      const [pamir]=await items('render',f,...rules,'-o',out,'--profile','video',...small)
      assert.equal(pamir.tag,label);assert.match(pamir.outputs.video.labels.join(' '),/PAMIR · WINTER/)
    }
  }
  const film=await picture(path.join(tmp,'01_帕米尔_1221-1229','03-film','Portra800','scan.jpg'),400,320)
  const [archive]=await items('render',film,'-o',out,'--profile','video',...small)
  assert.equal(archive.tag,'KODAK PORTRA 800')
  assert.match(archive.outputs.video.labels.join(' '),/KODAK PORTRA 800/)
  for(const style of ['floating_mat','museum_mat','editorial_frame','minimal']){
    const [row]=await items('render',film,'-o',out,'--style',style,'--caption','山口','--profile','video','--video-base','1920x1080','--video-scale','1')
    assert.equal(row.style,style);assert.equal(row.withExif,false);assert.equal(row.outputs.video.logoRect,undefined)
    assert.match(row.outputs.video.labels.join(' '),/KODAK PORTRA 800/)
  }
  const [city]=await items('render',film,'-o',out,'--frame-no','25A','--tag','SHENZHEN BAY','--profile','video',...small)
  assert.deepEqual(city.frameNumbers,['25A']);assert.equal(city.tag,'SHENZHEN BAY')
  assert.match(city.outputs.video.labels.join(' '),/25A\s+SHENZHEN BAY/)
  const [none]=await items('render',files[0],'-o',out,'--frame-no','none','--tag','none','--profile','video',...small)
  assert.deepEqual(none.frameNumbers,[]);assert.equal(none.tag,'');assert.doesNotMatch(none.outputs.video.labels.join(' '),/▸|ARCHIVE|\d+A/)
  const custom=await cli('spread',...files,'--frame-no','25B','--dry-run')
  assert.deepEqual(custom.jobs[0].frameNumbers,['25B','26B','27B'])
  const planFile=path.join(tmp,'plan.json')
  await cli('plan',neutral,'-o',planFile,'--frame-start','99','--profile','video',...small)
  const plan=await json(planFile)
  assert.deepEqual(plan.jobs.map(j=>j.frameNumbers),[['99A'],['100A'],['101A']])
  await cli('execute',planFile,'-o',out)
  plan.jobs[0].frameNumbers=['25A'];plan.jobs[1].tag='City & Bay'
  await fs.writeFile(planFile,JSON.stringify(plan))
  const changed=await cli('execute',planFile,'-o',out)
  assert.deepEqual([changed.rendered,changed.cacheHits],[2,1])
  const edited=(await json(changed.manifest)).items
  assert.deepEqual(edited[0].frameNumbers,['25A']);assert.match(edited[0].outputs.video.labels.join(' '),/25A/)
  assert.equal(edited[1].tag,'City & Bay');assert.match(edited[1].outputs.video.labels.join(' '),/City & Bay/)
  assert.equal((await cli('execute',planFile,'-o',out)).cacheHits,3)
  assert.deepEqual((await cli('execute',planFile,'--frame-start','10','--dry-run')).jobs[0].frameNumbers,['10A'])
})

test('T3 双片门与三片门逐拍显影、完整窗像素与实测边缘',async t=>{
  const tmp=await workspace(t),pics=[]
  for(const [w,h,color] of [[441,588,'#d5b28d'],[720,960,'#89d5b4'],[510,680,'#bc91ce']]){
    pics.push(await picture(path.join(tmp,w+'.jpg'),w,h,color))
  }
  for(const count of [2,3]){
    const [i]=await items('spread',...pics.slice(0,count),'-o',path.join(tmp,'spread'+count),'--profile','both','--progressive')
    assert.equal(i.recommendedMotion,'progressive_reveal')
    assert.deepEqual(i.frameNumbers,['01A','02A','03A'].slice(0,count))
    for(const [profile,q] of Object.entries(i.outputs)){
      const {photoRects:rects,cardRect:c,sequenceFrames:frames}=q
      assert.equal(q.style,'cinema_gate');assert.equal(frames.length,count)
      assert.match(q.labels.join(' '),count===2?/DIPTYCH\s+·\s+3 : 4/:/TRIPTYCH\s+·\s+3 : 4/)
      assert.ok(c.x>=0&&c.y>=0&&c.x+c.width<=q.width&&c.y+c.height<=q.height)
      if(profile==='video')assert.deepEqual([q.width,q.height],[5760,3240])
      else{
        assert.equal(q.photoScale,1);assert.equal(q.width*9,q.height*16)
        assert.deepEqual([rects[1].width,rects[1].height],[720,960])
      }
      assert.equal(await hashFile(frames.at(-1)),await hashFile(q.path))
      const gap=rects[1].x-rects[0].x-rects[0].width
      assert.ok(gap>=8);assert.ok(Math.abs((rects[0].x-c.x)-(c.x+c.width-rects.at(-1).x-rects.at(-1).width))<=1)
      for(const [index,r] of rects.entries()){
        assert.equal(r.y,rects[0].y);assert.equal(r.height,rects[0].height)
        assert.ok(r.x>=c.x&&r.x+r.width<=c.x+c.width&&r.y+r.height<=c.y+c.height)
        const mx=r.x+Math.floor(r.width/2),my=r.y+Math.floor(r.height/2)
        const window=frame=>pixels(frame,r.x,r.y,r.width,r.height)
        const first=await window(frames[index])
        for(let step=0;step<count;step++){
          if(step<index){
            const rgb=await pixels(frames[step],mx,my,1,1)
            assert.ok([9,12,17].every((v,ch)=>Math.abs(rgb[ch]-v)<=3),String(rgb))
          }else{
            if(step>index)assert.ok(first.equals(await window(frames[step])),'已显影片门逐字节一致')
            const edge=await pixels(frames[step],r.x-5,my,11,1)
            const bright=Array.from({length:11},(_,k)=>edge[k*3]).findIndex(v=>v>80)
            assert.equal(bright,5,'实测片门边缘偏移 0px')
          }
        }
        if(index>0){
          // Sample the band above the new gate, staying left of the static right-hand legend.
          const args=[r.x,c.y,Math.floor(r.width*.20),r.y-c.y]
          const before=await pixels(frames[index-1],...args),after=await pixels(frames[index],...args)
          assert.ok(!before.equals(after),'帧号随照片点亮')
        }
      }
    }
  }
})

test('T4 竖图暗糊外底有同图色差，亮度低于 45',async t=>{
  const tmp=await workspace(t),file=path.join(tmp,'彩霞.jpg')
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="540" height="720"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#ffb8de"/><stop offset="1" stop-color="#669ce6"/></linearGradient></defs><rect width="540" height="720" fill="url(#g)"/></svg>'
  await sharp(Buffer.from(svg)).jpeg().toFile(file)
  const regions={}
  for(const bg of ['solid','blur']){
    const [i]=await items('render',file,'-o',path.join(tmp,bg),'--profile','video','--bg',bg,...small)
    const q=i.outputs.video,c=q.cardRect
    regions[bg]=await pixels(q.path,4,4,c.x-8,q.height-8)
  }
  const a=regions.solid,b=regions.blur
  const delta=b.reduce((sum,v,k)=>sum+Math.abs(v-a[k]),0)/b.length
  assert.ok(delta>1);assert.ok(mean(b)<45)
  const mid=Math.floor(b.length/6)*3
  assert.ok(Math.abs(mean(b.subarray(0,mid))-mean(b.subarray(mid)))>.2)
  t.diagnostic('外围 RGB 均值 solid='+mean(a).toFixed(2)+' / blur='+mean(b).toFixed(2)+'，平均绝对差 '+delta.toFixed(2))
})

test('T5 GFX 与超长 SVG 母版 1:1、实际 JPEG 量化表和体积',async t=>{
  const tmp=await workspace(t),wallpaper=scenery(29)
  for(const [w,h] of [[11648,4300],[17000,850]]){
    const file=path.join(tmp,w+'.jpg'),out=path.join(tmp,'out')
    await sharp(wallpaper).resize(w,h,{fit:'cover'}).jpeg({quality:96,chromaSubsampling:'4:4:4'}).toFile(file)
    const [i]=await items('render',file,'-o',out,'--profile','master','--caption','山脊')
    const q=i.outputs.master,r=q.photoRects[0]
    assert.equal(q.photoScale,1);assert.deepEqual([r.width,r.height],[w,h]);assert.equal(q.quality,95)
    assert.match(q.labels.join(' '),/山脊/);await encodedQuality(q.path,95)
    const x=Math.floor(w*.44),y=Math.floor(h*.69)
    const a=await pixels(file,x,y,32,32),b=await pixels(q.path,r.x+x,r.y+y,32,32)
    assert.ok(a.reduce((s,v,k)=>s+Math.abs(v-b[k]),0)/a.length<4)
    if(w>16384){assert.equal(q.overlayMode,'svg');assert.ok(q.width>16384)}
    else{
      const [high]=await items('render',file,'-o',out,'--profile','master','--caption','山脊','--quality','98')
      const q98=high.outputs.master
      await encodedQuality(q98.path,98);assert.ok(q.bytes<q98.bytes)
      t.diagnostic('同一模拟 GFX 母版字节数，Q95 '+q.bytes+' / Q98 '+q98.bytes)
    }
  }
})

test('T6 章节快闪省盘、五态运镜与死 PID 锁回收',async t=>{
  const tmp=await workspace(t),chapter=path.join(tmp,'章'),out=path.join(tmp,'out')
  const a='01-main',b='02-select',c='03-film/Portra800'
  for(const [group,name,w,h] of [[a,'01单',360,240],[a,'02宽',780,240],[a,'03竖',180,420],
    [b,'01左',180,240],[b,'02右',180,240],[b,'03快闪',760,240],[c,'01黑边',360,280],[c,'02单',360,280]]){
    await picture(path.join(chapter,group,name+'.jpg'),w,h,name.includes('黑边')?'#060608':'#95babb')
  }
  const rows=await items('chapter',chapter,'--chapter-groups','01-main,02-select,03-film','-o',out,'--profile','both',...small)
  assert.deepEqual(new Set(rows.map(i=>i.recommendedMotion)),new Set(['slow_push_in','pan_horizontal','tilt_vertical','progressive_reveal','hard_cut_flash']))
  const flash=rows.find(i=>i.preset==='flash_montage'),raw=rows.find(i=>i.filmMode==='film_raw_border')
  assert.ok(flash&&raw);assert.deepEqual(flash.frameNumbers,[]);assert.deepEqual(raw.frameNumbers,[])
  assert.equal(flash.recommendedMotion,'hard_cut_flash');assert.deepEqual(Object.keys(flash.outputs),['video'])
  assert.ok(!(await fs.readdir(path.join(out,'master',b))).some(f=>f.includes('快闪')))
  assert.deepEqual(rows.flatMap(i=>i.frameNumbers),['01A','02A','03A','04A','05A','06A'])
  assert.ok(rows.filter(i=>i!==flash).every(i=>i.outputs.master))
  const [explicit]=await items('render',flash.sources[0],'-o',out,'--preset','flash_montage','--profile','master',...small)
  assert.deepEqual(Object.keys(explicit.outputs),['master']);assert.equal(explicit.recommendedMotion,'hard_cut_flash')
  const dir=path.join(tmp,'locks'),file=path.join(dir,'.filmframe.lock')
  await fs.mkdir(dir)
  const exited=await run(process.execPath,['-e','console.log(process.pid)'],{windowsHide:true})
  await fs.writeFile(file,exited.stdout.trim())
  const release=await lockOutput(dir)
  try{
    assert.equal(await fs.readFile(file,'utf8'),String(process.pid))
    await assert.rejects(lockOutput(dir),/已加锁/)
  }finally{await release()}
  await assert.rejects(fs.access(file),{code:'ENOENT'})
})

test('T7 显式 --raw-border 无框适配视频规格、纯黑底无接缝与计划混排',async t=>{
  const tmp=await workspace(t),out=path.join(tmp,'out')
  // 模拟带亮白边框的普通目录胶片扫描件（自动暗边检测不会命中，依赖 --raw-border 强制生效）
  const scan=path.join(tmp,'普通扫描','roll01_white_border.jpg')
  await fs.mkdir(path.dirname(scan),{recursive:true})
  const inner=await sharp({create:{width:620,height:500,channels:3,background:'#4d7ea8'}}).png().toBuffer()
  await sharp(inner).extend({top:40,bottom:40,left:40,right:40,background:'#f4f4f4'}).jpeg({quality:96,chromaSubsampling:'4:4:4'}).toFile(scan)
  const [rawItem]=await items('render',scan,'-o',out,'--raw-border','--profile','both',...small)
  assert.equal(rawItem.filmMode,'film_raw_border')
  assert.deepEqual(rawItem.frameNumbers,[])
  const v=rawItem.outputs.video,m=rawItem.outputs.master
  assert.deepEqual([v.width,v.height],[640,360])
  assert.equal(v.cardRect,null);assert.deepEqual(v.labels,[])
  assert.equal(v.photoRects[0].height,360);assert.equal(v.photoRects[0].y,0)
  // 两侧补底应为精确纯黑 #000000，避免与原厂黑边产生深灰蓝接缝
  const leftSide=await pixels(v.path,2,180,8,8)
  const rightSide=await pixels(v.path,v.width-10,180,8,8)
  assert.ok(leftSide.every(pxVal=>pxVal===0),'左侧补底应为纯黑 #000000')
  assert.ok(rightSide.every(pxVal=>pxVal===0),'右侧补底应为纯黑 #000000')
  // 母版保持 1:1 原尺寸零加框
  assert.deepEqual([m.width,m.height],[700,580])
  assert.deepEqual(m.photoRects[0],{x:0,y:0,width:700,height:580})
  assert.deepEqual(m.labels,[])
  // 混合 plan.json：仅指定胶片条目的 rawBorder=true，其余数码照片正常走 cinema_gate 编号
  const mixDir=path.join(tmp,'混排')
  const d1=await picture(path.join(mixDir,'01_digital.jpg'),480,360,'#7c98b6')
  const f1=await picture(path.join(mixDir,'02_film.jpg'),446,360,'#c99c6b')
  const d2=await picture(path.join(mixDir,'03_digital.jpg'),480,360,'#5d7d6e')
  const planFile=path.join(tmp,'mix-plan.json')
  await cli('plan',mixDir,'-o',planFile,'--profile','video',...small)
  const plan=await json(planFile)
  assert.equal(plan.jobs.length,3)
  plan.jobs[1].rawBorder=true
  await fs.writeFile(planFile,JSON.stringify(plan,null,2))
  const mixed=(await json((await cli('execute',planFile,'-o',path.join(tmp,'mix-out'))).manifest)).items
  // 保留 plan.json 原有帧号以免破坏其余条目缓存；传 --frame-no auto 时按跳过 rawBorder 的顺序重排
  assert.deepEqual(mixed.map(i=>i.frameNumbers),[['01A'],[],['03A']])
  assert.equal(mixed[0].style,'cinema_gate');assert.equal(mixed[1].filmMode,'film_raw_border');assert.equal(mixed[2].style,'cinema_gate')
  assert.equal(mixed[1].outputs.video.cardRect,null)
  assert.ok((await pixels(mixed[1].outputs.video.path,2,180,6,6)).every(pxVal=>pxVal===0))
  const renumbered=(await cli('execute',planFile,'--frame-no','auto','--dry-run')).jobs
  assert.deepEqual(renumbered.map(j=>j.frameNumbers),[['01A'],[],['02A']])
})

test('T8 色彩保真门禁：sRGB / Display P3 / Adobe RGB 零偏色与默认母版 ICC 保留',async t=>{
  const tmp=await workspace(t)
  // 多色块测试卡（暖霞金、冰川青、深雪蓝、松林绿、雪面灰白、暗岩影）
  const swatchSvg=`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400">
    <rect x="0" y="0" width="200" height="200" fill="#e87a30"/>
    <rect x="200" y="0" width="200" height="200" fill="#2c92b8"/>
    <rect x="400" y="0" width="200" height="200" fill="#3a6b4c"/>
    <rect x="0" y="200" width="200" height="200" fill="#d8dfe8"/>
    <rect x="200" y="200" width="200" height="200" fill="#253b6e"/>
    <rect x="400" y="200" width="200" height="200" fill="#2e2a28"/>
  </svg>`
  const srgbBase=await sharp(Buffer.from(swatchSvg)).withIccProfile('srgb').png().toBuffer()
  const adobePath='C:/Windows/System32/spool/drivers/color/AdobeRGB1998.icc'
  const hasAdobe=await fs.access(adobePath).then(()=>true,()=>false)
  const cases=[
    {name:'srgb',profile:'srgb'},
    {name:'p3',profile:'p3'},
    ...(hasAdobe?[{name:'adobe',profile:adobePath}]:[])
  ]
  function colorStats(refBuf,outBuf){
    let sumR=0,sumG=0,sumB=0,absR=0,absG=0,absB=0
    const n=refBuf.length/3
    for(let i=0;i<refBuf.length;i+=3){
      const dR=outBuf[i]-refBuf[i],dG=outBuf[i+1]-refBuf[i+1],dB=outBuf[i+2]-refBuf[i+2]
      sumR+=dR;sumG+=dG;sumB+=dB
      absR+=Math.abs(dR);absG+=Math.abs(dG);absB+=Math.abs(dB)
    }
    return {
      bias:[sumR/n,sumG/n,sumB/n],
      mae:[absR/n,absG/n,absB/n]
    }
  }
  const samplePoints=[[100,100],[300,100],[500,100],[100,300],[300,300],[500,300]]
  async function samplePatches(file,rect,ignoreIcc){
    const parts=[]
    for(const [pxX,pxY] of samplePoints){
      const cx=rect.x+Math.round((pxX/600)*rect.width)-8
      const cy=rect.y+Math.round((pxY/400)*rect.height)-8
      parts.push(await sharp(file,{limitInputPixels:false,ignoreIcc}).extract({left:cx,top:cy,width:16,height:16}).removeAlpha().raw().toBuffer())
    }
    return Buffer.concat(parts)
  }
  for(const tc of cases){
    const src=path.join(tmp,tc.name+'.jpg'),out=path.join(tmp,'out-'+tc.name)
    await sharp(srgbBase).withIccProfile(tc.profile).jpeg({quality:100,chromaSubsampling:'4:4:4'}).toFile(src)
    const srcMeta=await sharp(src).metadata()
    assert.ok(srcMeta.icc,'源图应嵌入 ICC: '+tc.name)
    const srcRect={x:0,y:0,width:600,height:400}
    const srcRaw=await samplePatches(src,srcRect,true)
    const srcAsSrgb=await samplePatches(src,srcRect,false)
    // 默认双档渲染：master 自动保留原图 RGB ICC，video 精准转标准 sRGB
    const [row]=await items('render',src,'-o',out,'--profile','both','--video-base','1280x720','--video-scale','1')
    const mOut=row.outputs.master,vOut=row.outputs.video
    const mMeta=await sharp(mOut.path).metadata(),vMeta=await sharp(vOut.path).metadata()
    assert.ok(mMeta.icc?.equals(srcMeta.icc),tc.name+' master 默认应原样保留原图 ICC')
    const mRaw=await samplePatches(mOut.path,mOut.photoRects[0],true)
    const mRawStats=colorStats(srcRaw,mRaw)
    assert.ok(mRawStats.bias.every(v=>Math.abs(v)<0.5),tc.name+' master 原始像素零偏色: '+JSON.stringify(mRawStats))
    assert.ok(mRawStats.mae.every(v=>v<1.5),tc.name+' master 原始像素 MAE<1.5: '+JSON.stringify(mRawStats))
    const vAsSrgb=await samplePatches(vOut.path,vOut.photoRects[0],false)
    const vStats=colorStats(srcAsSrgb,vAsSrgb)
    assert.ok(vStats.bias.every(v=>Math.abs(v)<0.5),tc.name+' video sRGB 零偏色: '+JSON.stringify(vStats))
    assert.ok(vStats.mae.every(v=>v<1.5),tc.name+' video sRGB MAE<1.5: '+JSON.stringify(vStats))
    assert.equal(vMeta.chromaSubsampling,'4:4:4')
    if(tc.name!=='srgb'){
      assert.ok(!vMeta.icc?.equals(srcMeta.icc),tc.name+' video 应转换为标准 sRGB ICC')
      // 验证 --no-preserve-icc 可显式将 master 切回 sRGB 且仍保持零偏色
      const [srgbM]=await items('render',src,'-o',path.join(tmp,'out-nopreserve-'+tc.name),'--profile','master','--no-preserve-icc')
      const nmMeta=await sharp(srgbM.outputs.master.path).metadata()
      assert.ok(!nmMeta.icc?.equals(srcMeta.icc),tc.name+' --no-preserve-icc 应转为 sRGB')
      const nmAsSrgb=await samplePatches(srgbM.outputs.master.path,srgbM.outputs.master.photoRects[0],false)
      const nmStats=colorStats(srcAsSrgb,nmAsSrgb)
      assert.ok(nmStats.bias.every(v=>Math.abs(v)<0.5),tc.name+' --no-preserve-icc 零偏色: '+JSON.stringify(nmStats))
      assert.ok(nmStats.mae.every(v=>v<1.5),tc.name+' --no-preserve-icc MAE<1.5: '+JSON.stringify(nmStats))
    }
    t.diagnostic(tc.name+' masterBias='+mRawStats.bias.map(n=>n.toFixed(3)).join(',')+' videoBias='+vStats.bias.map(n=>n.toFixed(3)).join(','))
  }
})
