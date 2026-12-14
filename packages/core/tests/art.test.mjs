import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import sharp from 'sharp'
import exifr from 'exifr'

const run=promisify(execFile),here=path.dirname(fileURLToPath(import.meta.url)),root=path.dirname(here),cli=path.join(root,'../cli/bin/filmframe.mjs')
import {scenery} from './scenery.mjs'
const read=f=>fs.readFile(f,'utf8').then(JSON.parse)
async function call(...args){
  const {stdout}=await run(process.execPath,['--import',pathToFileURL(path.join(here,'offline.mjs')).href,cli,...args,'--json'],{cwd:path.dirname(root),windowsHide:true,maxBuffer:12e6})
  return JSON.parse(stdout)
}
async function photo(f,w,h,n=29){
  await fs.mkdir(path.dirname(f),{recursive:true})
  await sharp(scenery(n)).resize(w,h,{fit:'cover'}).withMetadata({orientation:1})
    .withExifMerge({IFD0:{Make:'FUJIFILM',Model:'GFX100 II'},IFD2:{LensModel:'Test 55mm',FocalLength:'55/1',FNumber:'8/1',ExposureTime:'1/250',ISOSpeedRatings:'80',DateTimeOriginal:'2026:12:21 09:42:15'}})
    .jpeg({quality:92}).toFile(f)
}
async function patch(file,x,y,w=8,h=8){
  return sharp(file,{limitInputPixels:false}).extract({left:x,top:y,width:w,height:h}).removeAlpha().raw().toBuffer()
}
async function bordered(f,w,h,band=70){
  await photo(f,w,h)
  const inner=await sharp(f).toBuffer(),tmp=f+'.tmp.jpg'
  await sharp({create:{width:w+2*band,height:h+2*band,channels:3,background:'#000000'}}).composite([{input:inner,left:band,top:band}]).jpeg({quality:92}).toFile(tmp)
  await fs.rename(tmp,f)
}
import * as core from '../src/index.mjs'
const {checkOptions,getOptionSchema,resolveArtRecipe,ART_STYLE_LEVELS,ART_EXTEND_LEVELS,ART_PAPER_PRESETS,ART_PAPER_IDS,makePlan,execute,renderArt}=core
const meanDiff=(a,b)=>a.reduce((s,v,i)=>s+Math.abs(v-b[i]),0)/a.length
const sha=async f=>crypto.createHash('sha256').update(await fs.readFile(f)).digest('hex')

test('艺术档 · 照片 1:1 保真、母版并存、画作消融与清单接线',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'湖.jpg'),out=path.join(tmp,'out')
  try{
    await photo(f,1200,900)
    const res=await call('render',f,'-o',out,'--profile','art')
    const [item]=(await read(res.manifest)).items
    assert.ok(item.outputs.master,'母版必须照常输出')
    assert.ok(item.outputs.art,'艺术档必须输出')
    const r=item.outputs.art,m=await sharp(r.path,{limitInputPixels:false}).metadata()
    assert.deepEqual([m.width,m.height],[r.width,r.height])
    assert.equal(r.photoScale,1)
    const p=r.photoRects[0]
    assert.deepEqual([p.width,p.height],[1200,900],'照片区必须与旋正后原图同尺寸')
    for(const [x,y] of [[500,400],[40,60],[1100,820]]){
      const src=await patch(f,x,y),dst=await patch(r.path,x+p.x,y+p.y)
      assert.ok(meanDiff(src,dst)<6,`照片区像素必须与源图一致 (${x},${y})`)
    }
    assert.equal(m.chromaSubsampling,'4:4:4')
    assert.ok(m.icc)
    const e=await exifr.parse(r.path,{translateValues:false})
    assert.deepEqual([e.Orientation,e.ExifImageWidth,e.ExifImageHeight],[1,r.width,r.height])
    assert.equal(e.Make,'FUJIFILM');assert.equal(e.LensModel,'Test 55mm');assert.equal(e.ISO,80);assert.ok(e.DateTimeOriginal)

    const pa=r.art.painting,tx=r.art.text
    assert.equal(r.art.layout,'stacked')
    assert.ok(p.y+p.height<pa.y,'画作在照片下方')
    assert.ok(pa.y+pa.height<tx.y,'题跋与色卡并列置于页脚')
    assert.ok(Math.abs(pa.x+pa.width/2-(p.x+p.width/2))<=1,'摄影与画作共用竖向中轴')
    assert.ok(pa.width<p.width*.75,'油画小于主照片')
    assert.ok(tx.x+tx.width<=r.width&&tx.y+tx.height<=r.height)
    assert.ok(tx.height<=r.height*.2,'题跋在常规横幅中占卡片高度不超过两成')

    const paper=await patch(r.path,2,2,8,8)
    const outerX=Math.max(2,pa.x-(r.art.bleed?.left||0)-6)
    const edge=await patch(r.path,outerX,Math.round(pa.y+pa.height/2),8,8)
    assert.ok(meanDiff(edge,paper)<16,'画作左延展外缘必须消融回纸底')
    const core=await sharp(r.path,{limitInputPixels:false}).extract({left:Math.round(pa.x+pa.width*.3),top:Math.round(pa.y+pa.height*.3),width:Math.round(pa.width*.4),height:Math.round(pa.height*.4)}).removeAlpha().raw().toBuffer()
    const meanOf=a=>[0,1,2].map(ch=>{let s=0;for(let i=ch;i<a.length;i+=3)s+=a[i];return s/(a.length/3)})
    assert.ok(meanDiff(meanOf(core),meanOf(paper))>18,'画作核心必须有颜料')
    const lum=[];for(let i=0;i<core.length;i+=3)lum.push(core[i]*.2126+core[i+1]*.7152+core[i+2]*.0722)
    const avg=lum.reduce((a,b)=>a+b,0)/lum.length
    assert.ok(Math.sqrt(lum.reduce((a,b)=>a+(b-avg)**2,0)/lum.length)>12,'画作不能是平涂')

    const html=await fs.readFile(res.preview,'utf8')
    assert.match(html,/Art/)
    for(const q of Object.values(item.outputs))await fs.access(q.path)
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · 文字与四色色卡写入清单',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'山.jpg'),out=path.join(tmp,'out')
  try{
    await photo(f,900,600,30)
    const res=await call('render',f,'-o',out,'--profile','art','--art-color-labels','--caption','冬日山口','--art-location','帕米尔','--art-notes','栈桥三人')
    const [item]=(await read(res.manifest)).items,r=item.outputs.art
    assert.equal(r.art.title,'冬日山口')
    assert.equal(r.art.location,'帕米尔')
    assert.equal(r.art.date,'2026-12-21')
    assert.equal(r.art.notes,'栈桥三人')
    assert.equal(r.art.palette.length,4)
    for(const c of r.art.palette){
      assert.match(c.hex,/^#[0-9A-F]{6}$/i)
      assert.ok(c.name&&c.name.length>1)
    }
    // 色名与色值在缩略预览合并成一行时，原尺寸底栏也能测到墨迹相连。
    const {x,y,width,height}=r.art.text
    const paletteStart=Math.round(width*.59),paletteWidth=width-paletteStart
    const grey=await sharp(r.path).extract({left:x+paletteStart,top:y,width:paletteWidth,height}).toColourspace('b-w').raw().toBuffer()
    const rows=[]
    for(let row=Math.floor(height*.47);row<height;row++){
      let ink=0
      for(let col=0;col<paletteWidth;col++)if(grey[row*paletteWidth+col]<156)ink++
      if(ink>=paletteWidth*.025)rows.push(row)
    }
    const gaps=rows.slice(1).map((row,i)=>row-rows[i]-1).filter(gap=>gap>0)
    assert.ok(gaps.length>=2&&gaps.at(-1)>=Math.round(paletteWidth*.016),`色名与色值之间应保留可见空行，实测间距 ${gaps.join(', ')} px`)
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · 胶片黑边不进画作与色卡',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'边.jpg'),out=path.join(tmp,'out')
  try{
    await bordered(f,1000,750)
    const res=await call('render',f,'-o',out,'--profile','art')
    const [item]=(await read(res.manifest)).items,r=item.outputs.art,pa=r.art.painting
    assert.deepEqual([r.photoRects[0].width,r.photoRects[0].height],[1140,890],'照片区仍按整张扫描件 1:1')
    const buf=await sharp(r.path,{limitInputPixels:false}).extract({left:pa.x,top:pa.y,width:pa.width,height:pa.height}).removeAlpha().raw().toBuffer()
    let dark=0
    for(let i=0;i<buf.length;i+=3)if(buf[i]*.2126+buf[i+1]*.7152+buf[i+2]*.0722<24)dark++
    assert.ok(dark/(buf.length/3)<0.05,`画作不得把黑边画进去 (近黑占比 ${(dark/(buf.length/3)).toFixed(3)})`)
    for(const c of r.art.palette){
      const v=[1,3,5].map(k=>parseInt(c.hex.slice(k,k+2),16))
      assert.ok(v[0]*.2126+v[1]*.7152+v[2]*.0722>30,`色卡不得被黑边污染 (${c.hex})`)
    }
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · 取景框按原图分辨率收净残留黑边',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'残.jpg'),out=path.join(tmp,'out')
  try{
    await bordered(f,1000,750)
    const res=await call('render',f,'-o',out,'--profile','art')
    const [item]=(await read(res.manifest)).items,crop=item.outputs.art.art.subject
    assert.ok(crop,'必须取景')
    const full=await sharp(f,{limitInputPixels:false}).rotate().removeAlpha().greyscale().raw().toBuffer()
    const W=1140,H=890
    const darkFlat=v=>{const s=[...v].sort((a,b)=>a-b),n=s.length;return s[Math.floor(n*.75)]-s[Math.floor(n*.25)]<26&&s[n>>1]<48}
    const row=y=>darkFlat(full.subarray(y*W,y*W+W))
    const col=x=>{const v=Buffer.alloc(H);for(let y=0;y<H;y++)v[y]=full[y*W+x];return darkFlat(v)}
    assert.equal(col(crop.left),false,'取景框左缘不得残留黑边')
    assert.equal(row(crop.top),false,'取景框上缘不得残留黑边')
    assert.equal(col(crop.left+crop.width-1),false,'取景框右缘不得残留黑边')
    assert.equal(row(crop.top+crop.height-1),false,'取景框下缘不得残留黑边')
    const step=Math.ceil(1140/320)
    assert.ok(Math.abs(crop.left-70)<=step&&Math.abs(crop.top-70)<=step,'取景框左/上不得偏离内容区超过一个缩略像素')
    assert.ok(Math.abs(crop.left+crop.width-1070)<=step&&Math.abs(crop.top+crop.height-820)<=step,'取景框右/下不得偏离内容区超过一个缩略像素')
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · 邻帧条包在黑边外侧时仍取到画作取景',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'邻.jpg'),out=path.join(tmp,'out')
  try{
    await photo(f,1000,750)
    const band=70,strip=40,w=1000+2*band,h=750+2*band+2*strip
    const neighbour=await sharp(scenery(30)).resize(1000,strip,{fit:'cover'}).png().toBuffer()
    const inner=await sharp(f).toBuffer(),tmpFile=f+'.tmp.jpg'
    await sharp({create:{width:w,height:h,channels:3,background:'#000000'}})
      .composite([{input:neighbour,left:band,top:0},{input:neighbour,left:band,top:h-strip},{input:inner,left:band,top:band+strip}])
      .jpeg({quality:92}).toFile(tmpFile)
    await fs.rename(tmpFile,f)
    const res=await call('render',f,'-o',out,'--profile','art')
    const [item]=(await read(res.manifest)).items,r=item.outputs.art,pa=r.art.painting
    assert.ok(r.art.subject,'黑边在邻帧条内侧时仍要取景')
    assert.deepEqual([r.photoRects[0].width,r.photoRects[0].height],[w,h],'照片区仍按整张扫描件 1:1')
    const buf=await sharp(r.path,{limitInputPixels:false}).extract({left:pa.x,top:pa.y,width:pa.width,height:pa.height}).removeAlpha().raw().toBuffer()
    let dark=0
    for(let i=0;i<buf.length;i+=3)if(buf[i]*.2126+buf[i+1]*.7152+buf[i+2]*.0722<24)dark++
    assert.ok(dark/(buf.length/3)<0.05,`画作不得把黑边画进去 (近黑占比 ${(dark/(buf.length/3)).toFixed(3)})`)
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · 越过两段黑边之间的片边字样取景',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'片边.jpg'),out=path.join(tmp,'out')
  try{
    await photo(f,950,680)
    const inner=await fs.readFile(f)
    const width=1090,top=105,height=top+680+70
    const label=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="950" height="31"><rect width="950" height="31" fill="#c18950"/><path d="M10 5h180v20H10zM350 5h210v20H350zM710 5h180v20H710z" fill="#24201a"/></svg>')
    const scan=await sharp({create:{width,height,channels:3,background:'#080808'}})
      .composite([{input:label,left:70,top:13},{input:inner,left:70,top}])
      .jpeg({quality:95}).toBuffer()
    await fs.writeFile(f,scan)
    const result=await call('render',f,'-o',out,'--profile','art')
    const art=(await read(result.manifest)).items[0].outputs.art
    assert.ok(Math.abs(art.art.subject.top-top)<=5,`画作取景应从内侧黑边后开始，实测 y=${art.art.subject.top}`)
    assert.deepEqual([art.photoRects[0].width,art.photoRects[0].height],[width,height])
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · 显式空日期不回落到 EXIF',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'空.jpg'),out=path.join(tmp,'out')
  try{
    await photo(f,900,600)
    const res=await call('render',f,'-o',out,'--profile','art','--art-date','')
    const [item]=(await read(res.manifest)).items
    assert.equal(item.outputs.art.art.date,'','显式空日期即不写日期')
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · 纸边对称且卡片至少为照片宽的 1.30 倍',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'宽.jpg'),out=path.join(tmp,'out')
  try{
    await photo(f,1200,900)
    const res=await call('render',f,'-o',out,'--profile','art')
    const [item]=(await read(res.manifest)).items,r=item.outputs.art,p=r.photoRects[0],pa=r.art.painting
    assert.ok(r.width/p.width>=1.30,`卡片宽 / 照片宽实测 ${r.width/p.width}`)
    assert.ok(Math.abs(p.x-(r.width-p.x-p.width))<=1,'主照片横向居中')
    assert.ok(pa.x>=Math.round(r.width*.03),`画作不得贴到画纸边缘（实测左缘 ${pa.x} / 画纸宽 ${r.width}）`)
    const edge=await patch(r.path,5,Math.round(r.height*.4),16,24)
    const inner=await patch(r.path,Math.round(r.width*.103),Math.round(r.height*.4),16,24)
    const mean=(data,channel)=>{
      let sum=0
      for(let i=channel;i<data.length;i+=3)sum+=data[i]
      return sum/(data.length/3)
    }
    const warmth=mean(inner,0)-mean(inner,2)
    assert.ok(warmth>=20&&warmth<=37,`留白为暖象牙纸，实测红蓝差 ${warmth.toFixed(2)}`)
    assert.ok(mean(inner,1)-mean(edge,1)>2,'纸边略旧，页心保持明亮')
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · 高像素宽幅直接在落版矩形内绘制油画',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'清.jpg'),out=path.join(tmp,'out')
  try{
    await photo(f,9000,2200)
    const res=await call('render',f,'-o',out,'--profile','art')
    const [item]=(await read(res.manifest)).items,r=item.outputs.art,pa=r.art.painting
    assert.equal(r.art.layout,'side-by-side','超宽图以并排底栏节省纵向空间')
    assert.ok(pa.x+pa.width<r.art.text.x&&pa.y+pa.height>r.art.text.y)
    assert.deepEqual(r.art.workSize,[pa.width,pa.height],'实际笔触栅格与纸上矩形像素相等')
    assert.ok(pa.width>4800,'高像素素材保留超出旧绘制上限的画幅')
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · 母版与单独母版档逐字节一致',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'母.jpg')
  try{
    await photo(f,1000,750)
    const a=await call('render',f,'-o',path.join(tmp,'art'),'--profile','art')
    const m=await call('render',f,'-o',path.join(tmp,'master'),'--profile','master')
    const ma=(await read(a.manifest)).items[0].outputs.master,mm=(await read(m.manifest)).items[0].outputs.master
    assert.deepEqual([ma.width,ma.height],[mm.width,mm.height])
    assert.equal(await sha(ma.path),await sha(mm.path),'艺术档的母版必须与单独母版档完全一致')
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · 触及长边上限才缩放照片且保持比例',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'竖.jpg'),out=path.join(tmp,'out')
  try{
    await photo(f,703,1201)
    const args=['render',f,'-o',out,'--profile','art','--master-max-edge','1000']
    const preview=(await call(...args,'--dry-run')).jobs[0].art
    const res=await call(...args)
    const r=(await read(res.manifest)).items[0].outputs.art,p=r.photoRects[0]
    const {painting,text}=r.art
    assert.deepEqual([r.width,r.height,p],[preview.width,preview.height,preview.photo])
    assert.equal(r.art.layout,'side-by-side','竖图油画和题跋共享一排')
    assert.ok(p.y+p.height<Math.min(painting.y,text.y))
    assert.ok(painting.x+painting.width<text.x&&painting.y+painting.height>text.y)
    assert.equal(Math.max(r.width,r.height),1000)
    assert.ok(r.photoScale<1)
    assert.ok(Math.abs(p.height-p.width*1201/703)<=1)
    assert.match(r.warnings.join(' '),/照片等比缩放/)
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · 旋正后保留源 RGB ICC 与色彩',async t=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-'))
  try{
    const adobe=path.join(process.env.WINDIR||'.','System32/spool/drivers/color/AdobeRGB1998.icc')
    const profiles=[['srgb','srgb'],['p3','p3']]
    if(await fs.access(adobe).then(()=>true,()=>false))profiles.push(['adobe',adobe])
    else t.diagnostic('本机无 Adobe RGB ICC，已检查 sRGB 和 Display P3')
    for(const [name,icc] of profiles){
      const f=path.join(tmp,name+'.jpg'),out=path.join(tmp,name)
      await sharp(scenery(29)).resize(640,436).withMetadata({orientation:6})
        .withIccProfile(icc).jpeg({quality:98,chromaSubsampling:'4:4:4'}).toFile(f)
      const res=await call('render',f,'-o',out,'--profile','art')
      const r=(await read(res.manifest)).items[0].outputs.art,p=r.photoRects[0]
      const [input,output]=await Promise.all([sharp(f).metadata(),sharp(r.path).metadata()])
      assert.ok(input.icc,`${name} 测试源图必须嵌入 ICC`)
      assert.ok(output.icc?.equals(input.icc),`${name} 源 ICC 必须原样嵌入`)
      assert.equal(output.orientation,1)
      assert.deepEqual([p.width,p.height],[436,640])
      const inputRaw=await sharp(f,{ignoreIcc:true}).rotate()
        .extract({left:60,top:70,width:140,height:160}).raw().toBuffer()
      const outputRaw=await sharp(r.path,{ignoreIcc:true})
        .extract({left:p.x+60,top:p.y+70,width:140,height:160}).raw().toBuffer()
      assert.ok(meanDiff(inputRaw,outputRaw)<3,`${name} 照片区通道值保真`)
    }
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · 母版画册与卡片共存，单个抽象素材变动定向失效缓存',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-'))
  try{
    const source=path.join(tmp,'src'),plan=path.join(tmp,'plan.json'),map=path.join(tmp,'map.json')
    const out=path.join(tmp,'out')
    const paint=(f,fill)=>sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="760" height="250"><rect x="20" y="45" width="720" height="150" fill="${fill}"/></svg>`)).png().toFile(f)
    const photos={}
    for(const [name,fill] of [['one','#2c92b8'],['two','#c0563a']]){
      const f=path.join(source,name+'.jpg'),image=name+'.png'
      await photo(f,1000,730)
      await paint(path.join(tmp,image),fill)
      photos[name+'.jpg']={abstract:{image,title:name,sourceSha256:await sha(f)}}
    }
    await fs.writeFile(map,JSON.stringify({schemaVersion:'1.0',sourceRoot:'src',photos}))
    await call('plan',source,'-o',plan,'--profile','art','--theme','chalk','--style','minimal','--editorial-map',map)
    const runPlan=()=>call('execute',plan,'-o',out,'--profile','art')
    const result=await runPlan()
    assert.deepEqual([result.rendered,result.cacheHits],[2,0])
    const before=(await read(result.manifest)).items
    for(const item of before){
      assert.ok(item.outputs.art?.path)
      assert.equal(item.outputs.video,undefined)
      assert.ok(item.outputs.master.editorial.items.some(i=>i.kind==='abstract'))
    }
    const masters=await call('execute',plan,'-o',path.join(tmp,'master'),'--profile','master')
    const original=(await read(masters.manifest)).items
    for(const [index,item] of before.entries()){
      assert.equal(await sha(item.outputs.master.path),await sha(original[index].outputs.master.path))
    }
    const cached=await runPlan()
    assert.deepEqual([cached.rendered,cached.cacheHits],[0,2])
    await paint(path.join(tmp,'two.png'),'#3a7d44')
    const changed=await runPlan()
    assert.deepEqual([changed.rendered,changed.cacheHits],[1,1])
    const after=(await read(changed.manifest)).items
    for(const [index,item] of after.entries()){
      const unchanged=item.sources[0].endsWith('one.jpg')
      assert.equal(await sha(item.outputs.master.path)===await sha(before[index].outputs.master.path),unchanged)
      assert.equal(await sha(item.outputs.art.path),await sha(before[index].outputs.art.path))
    }
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('默认双档工作流不受影响',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'林.jpg'),out=path.join(tmp,'out')
  try{
    await photo(f,900,600)
    const res=await call('render',f,'-o',out)
    const [item]=(await read(res.manifest)).items
    assert.ok(item.outputs.video);assert.ok(item.outputs.master)
    assert.equal(item.outputs.art,undefined)
    assert.deepEqual([item.outputs.video.width,item.outputs.video.height],[5760,3240])
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · dry-run 只给几何不落盘',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'雪.jpg'),out=path.join(tmp,'out')
  try{
    await photo(f,1000,750)
    const plan=await call('render',f,'-o',out,'--profile','art','--dry-run')
    const job=plan.jobs[0]
    assert.ok(job.art,'dry-run 需给出艺术档几何')
    assert.ok(job.art.width>1000&&job.art.height>750)
    assert.deepEqual([job.art.photo.width,job.art.photo.height],[1000,750])
    await assert.rejects(fs.access(path.join(out,'rendered-manifest.json')))
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('艺术档 · 默认有机自由轮廓（山尖破出淡天、河流外伸、可切回 vignette 且确定性复现）',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art-')),f=path.join(tmp,'山水.png'),outOrg=path.join(tmp,'org'),outOrg2=path.join(tmp,'org2'),outVig=path.join(tmp,'vig')
  try{
    // 合成蓝天 + 居中尖耸雪峰 + 暖褐草滩 + 伸向左下角的蜿蜒蓝河
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900">
      <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2e6da8"/><stop offset="100%" stop-color="#a8cde8"/></linearGradient></defs>
      <rect width="1200" height="520" fill="url(#sky)"/>
      <rect y="500" width="1200" height="400" fill="#8b6239"/>
      <polygon points="180,520 600,150 1020,520" fill="#4e3727"/>
      <polygon points="565,186 600,150 650,206 605,212" fill="#dce5ec"/>
      <path d="M620,540 C520,620 430,660 280,740 C160,805 90,855 25,895" fill="none" stroke="#1b7ca8" stroke-width="58" stroke-linecap="round"/>
      <path d="M620,540 C520,620 430,660 280,740 C160,805 90,855 25,895" fill="none" stroke="#76c5e6" stroke-width="18" stroke-linecap="round"/>
    </svg>`
    await sharp(Buffer.from(svg)).png().toFile(f)
    const r1=await call('render',f,'-o',outOrg,'--profile','art')
    const r2=await call('render',f,'-o',outOrg2,'--profile','art')
    const rv=await call('render',f,'-o',outVig,'--profile','art','--art-edge','vignette')
    const a1=(await read(r1.manifest)).items[0].outputs.art
    const a2=(await read(r2.manifest)).items[0].outputs.art
    const av=(await read(rv.manifest)).items[0].outputs.art
    assert.equal(a1.art.impl,'art-5.2')
    assert.equal(a1.art.paper,'linen')
    assert.equal(a1.art.edge,'organic')
    assert.ok(a1.art.bleed&&a1.art.bleed.left>0&&a1.art.bleed.bottom>0,'有机模式应记录安全纸面缓冲带')
    assert.equal(await sha(a1.path),await sha(a2.path),'同输入有机轮廓冷绘必须完全确定性复现')
    assert.equal(av.art.edge,'vignette')
    assert.deepEqual(av.art.bleed,{left:0,right:0,top:0,bottom:0})

    const pa=a1.art.painting
    const paper=await patch(a1.path,2,2,24,24)
    // 山尖区域（x=50%, y=27%）颜料色差应显著高于左右高空角落（x=10%/86%, y=16%）
    const peak=await patch(a1.path,Math.round(pa.x+pa.width*.48),Math.round(pa.y+pa.height*.27),24,24)
    const skyL=await patch(a1.path,Math.round(pa.x+pa.width*.10),Math.round(pa.y+pa.height*.16),24,24)
    const skyR=await patch(a1.path,Math.round(pa.x+pa.width*.86),Math.round(pa.y+pa.height*.16),24,24)
    assert.ok(meanDiff(peak,paper)>meanDiff(skyL,paper)+35&&meanDiff(peak,paper)>meanDiff(skyR,paper)+35,
      `山尖必须明显冲破两侧淡天 (peak=${meanDiff(peak,paper).toFixed(1)}, skyL=${meanDiff(skyL,paper).toFixed(1)}, skyR=${meanDiff(skyR,paper).toFixed(1)})`)

    // 主体右下角仍保留饱满画面内容（不再过度挖空损失），同时左下河流向外延展突破底边缓冲带
    const bodyBR=await patch(a1.path,Math.round(pa.x+pa.width*.80),Math.round(pa.y+pa.height*.82),24,24)
    assert.ok(meanDiff(bodyBR,paper)>30,`主体右下前景应保留饱满画面内容 (bodyBR=${meanDiff(bodyBR,paper).toFixed(1)})`)
    const riverOut=await patch(a1.path,Math.round(pa.x+pa.width*.03),Math.round(pa.y+pa.height+2),24,16)
    const emptyOut=await patch(a1.path,Math.round(pa.x+pa.width*.84),Math.round(pa.y+pa.height+2),24,16)
    const paperOut=await patch(a1.path,2,2,24,16)
    assert.ok(meanDiff(riverOut,paperOut)>meanDiff(emptyOut,paperOut)+15,
      `左下蜿蜒河流应顺势延展至底边纸面缓冲带 (riverOut=${meanDiff(riverOut,paperOut).toFixed(1)}, emptyOut=${meanDiff(emptyOut,paperOut).toFixed(1)})`)
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('art-5.2 · 契约范围、字符串解析、纸基与装饰枚举及微调复位校验',()=>{
  const schema=getOptionSchema()
  assert.deepEqual(schema.defaults.artStyle,3)
  assert.deepEqual(schema.defaults.artExtend,2)
  assert.equal(schema.defaults.artPaper,'linen')
  assert.equal(schema.defaults.artDecor,'rich')
  assert.deepEqual(schema.choices.artPaper,['linen','postcard','album','cotton','xuan'])
  assert.deepEqual(schema.choices.artDecor,['rich','minimal'])
  assert.deepEqual(schema.ranges.artStyle,[1,5])
  assert.deepEqual(schema.ranges.artExtend,[0,4])
  assert.deepEqual(schema.ranges.artBrushScale,[0.5,2.0])
  assert.deepEqual(schema.ranges.artAbstraction,[0,100])
  assert.deepEqual(schema.ranges.artImpasto,[0,100])
  assert.deepEqual(schema.ranges.artChroma,[0,100])
  for(const k of ['videoScale','maxVideoUpscale','wideThreshold','tallThreshold','concurrency'])assert.ok(Array.isArray(schema.ranges[k]))
  assert.equal(ART_STYLE_LEVELS.length,5)
  assert.equal(ART_EXTEND_LEVELS.length,5)
  assert.equal(ART_PAPER_PRESETS.length,5)
  assert.deepEqual(ART_PAPER_IDS,['linen','postcard','album','cotton','xuan'])

  const parsed=checkOptions({artStyle:'4',artExtend:'3',artPaper:'cotton',artDecor:'minimal',artBrushScale:'1.65',artAbstraction:'72.5',artImpasto:'80',artChroma:'68'})
  assert.equal(parsed.artStyle,4);assert.equal(parsed.artExtend,3);assert.equal(parsed.artPaper,'cotton');assert.equal(parsed.artDecor,'minimal')
  assert.equal(parsed.artBrushScale,1.65);assert.equal(parsed.artAbstraction,72.5)

  const defaulted=checkOptions({artStyle:undefined,artExtend:undefined,artBrushScale:undefined})
  assert.equal(defaulted.artStyle,3);assert.equal(defaulted.artExtend,2);assert.equal(defaulted.artPaper,'linen');assert.equal(defaulted.artDecor,'rich');assert.equal(defaulted.artBrushScale,undefined)

  for(const bad of [
    {artStyle:''},{artStyle:'   '},{artStyle:null},{artStyle:true},{artStyle:'NaN'},{artStyle:'Infinity'},
    {artStyle:'3.5'},{artStyle:'3.0'},{artStyle:'0'},{artStyle:'6'},{artStyle:0},{artStyle:6},
    {artExtend:'-1'},{artExtend:'5'},{artExtend:'2.5'},{artExtend:''},
    {artPaper:''},{artPaper:'rice'},{artPaper:'canvas'},{artPaper:123},
    {artDecor:''},{artDecor:'heavy'},{artDecor:123},
    {artBrushScale:'0.49'},{artBrushScale:'2.01'},{artBrushScale:''},{artBrushScale:null},
    {artAbstraction:'-1'},{artAbstraction:'101'},{artImpasto:'NaN'},{artChroma:'105'}
  ]){
    assert.throws(()=>checkOptions(bad),`应拒绝非法参数 ${JSON.stringify(bad)}`)
  }

  const r4=resolveArtRecipe({artStyle:4,artExtend:3})
  assert.deepEqual(r4,{style:4,extend:3,paper:'linen',decor:'rich',brushScale:1.42,abstraction:68,impasto:78,chroma:68,overrides:{artBrushScale:false,artAbstraction:false,artImpasto:false,artChroma:false}})
  assert.equal(resolveArtRecipe({artPaper:'xuan'}).paper,'xuan')
  assert.equal(resolveArtRecipe({artPaper:'invalid'}).paper,'linen')
  assert.equal(resolveArtRecipe({artDecor:'minimal'}).decor,'minimal')
  assert.equal(resolveArtRecipe({artDecor:'invalid'}).decor,'rich')
  const over=resolveArtRecipe({artStyle:4,artExtend:3,artBrushScale:1.9,artChroma:22})
  assert.equal(over.brushScale,1.9);assert.equal(over.chroma,22);assert.equal(over.abstraction,68)
  assert.deepEqual(over.overrides,{artBrushScale:true,artAbstraction:false,artImpasto:false,artChroma:true})
  const reset=resolveArtRecipe({artStyle:4,artExtend:3,artBrushScale:undefined,artChroma:undefined})
  assert.deepEqual(reset,r4)
})

test('art-5.2 · 涂抹 1..5 档单调梯度与延展 0..4 档左右山脉及河流破界且零侵入照片/文字区',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art5-')),f=path.join(tmp,'valley.png')
  try{
    // 含左右连绵雪山 + 翠绿林带 + 草坡 + 蜿蜒蓝河的高对比风景测试图
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="720">
      <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3a75b5"/><stop offset="100%" stop-color="#bedaf0"/></linearGradient></defs>
      <rect width="1000" height="420" fill="url(#s)"/>
      <polygon points="0,150 470,380 0,380" fill="#414854"/>
      <polygon points="0,150 260,274 110,275 0,220" fill="#eef4f9"/>
      <polygon points="1000,175 530,380 1000,380" fill="#454b58"/>
      <polygon points="1000,175 740,287 890,288 1000,235" fill="#edf2f7"/>
      <rect y="365" width="1000" height="65" fill="#2c592f"/>
      <rect y="425" width="1000" height="295" fill="#8f944d"/>
      <path d="M510,430 C560,515 440,580 480,645 C500,678 465,705 445,720" fill="none" stroke="#1884b8" stroke-width="58" stroke-linecap="round"/>
      <path d="M510,430 C560,515 440,580 480,645 C500,678 465,705 445,720" fill="none" stroke="#7fd6f5" stroke-width="18" stroke-linecap="round"/>
    </svg>`
    await sharp(Buffer.from(svg)).png().toFile(f)

    // 1. 涂抹 1 -> 3 -> 5 档与参考缩略图的偏离度呈单调梯度递增
    const devs=[]
    for(const style of [1,3,5]){
      const out=path.join(tmp,'s'+style)
      const res=await call('render',f,'-o',out,'--profile','art','--art-style',String(style),'--art-extend','2')
      const a=(await read(res.manifest)).items[0].outputs.art
      assert.equal(a.art.impl,'art-5.2')
      assert.equal(a.art.style,style)
      const pa=a.art.painting
      const painted=await sharp(a.path).extract({left:Math.round(pa.x+pa.width*.2),top:Math.round(pa.y+pa.height*.45),width:Math.round(pa.width*.6),height:Math.round(pa.height*.4)}).removeAlpha().raw().toBuffer()
      const orig=await sharp(f).resize(pa.width,pa.height,{fit:'fill'}).extract({left:Math.round(pa.width*.2),top:Math.round(pa.height*.45),width:Math.round(pa.width*.6),height:Math.round(pa.height*.4)}).removeAlpha().raw().toBuffer()
      devs.push(meanDiff(painted,orig))
    }
    assert.ok(devs[0]<devs[1]&&devs[1]<devs[2],`写意偏离度应呈 1 < 3 < 5 单调递增，实测 ${devs.map(d=>d.toFixed(2)).join(' < ')}`)

    // 2. 延展 0 档 vs 4 档：0 档收束框内，4 档左右山脉余脉+河流大幅外延且照片与文字色卡零侵入
    const r0=await call('render',f,'-o',path.join(tmp,'e0'),'--profile','art','--art-style','4','--art-extend','0')
    const r4=await call('render',f,'-o',path.join(tmp,'e4'),'--profile','art','--art-style','4','--art-extend','4')
    const a0=(await read(r0.manifest)).items[0].outputs.art
    const a4=(await read(r4.manifest)).items[0].outputs.art
    assert.deepEqual(a0.art.bleed,{left:0,right:0,top:0,bottom:0})
    assert.deepEqual(a0.art.extensions,[])
    const pa0=a0.art.painting
    const paper0=await patch(a0.path,2,2,8,8)
    assert.ok(meanDiff(await patch(a0.path,pa0.x+1,Math.round(pa0.y+pa0.height/2),8,8),paper0)<16,'extend=0 应在原画框左缘消融回纸底')

    assert.ok(a4.art.bleed.left>150&&a4.art.bleed.right>150&&a4.art.bleed.bottom>70)
    assert.ok(a4.art.extensions.some(e=>e.kind==='mountain_ridge'&&e.side==='left'&&e.reachPx>80))
    assert.ok(a4.art.extensions.some(e=>e.kind==='mountain_ridge'&&e.side==='right'&&e.reachPx>80))
    assert.ok(a4.art.extensions.some(e=>e.kind==='river'&&e.side==='bottom'&&e.reachPx>35))

    const pa4=a4.art.painting,p4=a4.photoRects[0],tx4=a4.art.text
    const paper4=await patch(a4.path,2,2,24,24)
    // 左右山脉与底边河流延伸区均有真实颜料像素
    assert.ok(meanDiff(await patch(a4.path,pa4.x-90,Math.round(pa4.y+pa4.height*.32),24,24),paper4)>14,'左侧山脉外扩区应有颜料')
    assert.ok(meanDiff(await patch(a4.path,pa4.x+pa4.width+66,Math.round(pa4.y+pa4.height*.34),24,24),paper4)>14,'右侧山脉外扩区应有颜料')
    assert.ok(meanDiff(await patch(a4.path,Math.round(pa4.x+pa4.width*.42),pa4.y+pa4.height+24,24,24),paper4)>14,'底边蜿蜒河流外扩区应有颜料')
    // 照片区 1:1 零侵入
    const srcPatch=await patch(f,400,300,32,32),dstPatch=await patch(a4.path,p4.x+400,p4.y+300,32,32)
    assert.ok(meanDiff(srcPatch,dstPatch)<4,'延展不得侵入主照片区')
    // 照片下方与文字色卡上方留白隔离带（>=12% gap）零污染（避开照片外 3px 细框与纸边做旧暗角区）
    const gapT=pa4.y-(p4.y+p4.height),gapB=tx4.y-(pa4.y+pa4.height),refX=Math.round(a4.width*.15)
    const cleanBelowPhoto=await patch(a4.path,pa4.x+Math.round(pa4.width*.4),p4.y+p4.height+5,32,4)
    const cleanAboveText=await patch(a4.path,tx4.x+Math.round(tx4.width*.3),tx4.y-Math.max(5,Math.floor(gapB*.10)),32,Math.max(4,Math.floor(gapB*.10)-1))
    assert.ok(meanDiff(cleanBelowPhoto,await patch(a4.path,refX,p4.y+p4.height+5,32,4))<6,'照片下缘隔离带必须保持净白')
    assert.ok(meanDiff(cleanAboveText,await patch(a4.path,refX,tx4.y-Math.max(5,Math.floor(gapB*.10)),32,Math.max(4,Math.floor(gapB*.10)-1)))<6,'文字色卡上缘隔离带必须保持净白')
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('art-5.2 · 非 art 档缓存隔离与 CLI 全链路（inspect/plan/execute/render 与非法值拒绝）',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art5-cli-')),f=path.join(tmp,'湖.jpg'),planFile=path.join(tmp,'plan.json')
  try{
    await photo(f,800,560)
    // 1. 非 art 档更改任意 art* 字段缓存 100% 命中
    const outM=path.join(tmp,'master-out')
    await call('plan',f,'-o',planFile,'--profile','master')
    const m1=await call('execute',planFile,'-o',outM)
    assert.equal(m1.rendered,1)
    const mHash1=await sha((await read(m1.manifest)).items[0].outputs.master.path)
    const m2=await call('execute',planFile,'-o',outM,'--art-style','5','--art-extend','4','--art-brush-scale','1.9','--art-abstraction','95','--art-impasto','92','--art-chroma','88')
    assert.deepEqual([m2.rendered,m2.cacheHits],[0,1],'非 art 档变更 art* 参数缓存必须 100% 命中')
    assert.equal(await sha((await read(m2.manifest)).items[0].outputs.master.path),mHash1)

    // 2. CLI inspect / plan / execute --dry-run / execute 透传 6 个 --art-* 参数及覆写
    const insp=await call('inspect',f,'--profile','art','--art-extend','4')
    const inspDefault=await call('inspect',f,'--profile','art','--art-extend','2')
    assert.ok(insp.art.text.y>inspDefault.art.text.y,'inspect --art-extend 4 应动态拉大垂直间距')

    await call('plan',f,'-o',planFile,'--profile','art','--art-style','2','--art-extend','1','--art-brush-scale','0.85','--art-abstraction','28','--art-impasto','42','--art-chroma','50')
    const planJson=await read(planFile)
    assert.equal(planJson.options.artStyle,2)
    assert.equal(planJson.options.artBrushScale,0.85)
    const dryOver=await call('execute',planFile,'--dry-run','--art-style','5','--art-extend','4','--art-chroma','85')
    assert.equal(dryOver.jobs[0].art.style,5)
    assert.equal(dryOver.jobs[0].art.extend,4)
    assert.equal(dryOver.jobs[0].art.recipe.chroma,85)
    assert.equal(dryOver.jobs[0].art.recipe.overrides.artChroma,true)

    const execOut=await call('execute',planFile,'-o',path.join(tmp,'art-out'),'--art-style','5','--art-extend','3')
    const item=(await read(execOut.manifest)).items[0].outputs.art
    assert.equal(item.art.impl,'art-5.2')
    assert.equal(item.art.style,5)
    assert.equal(item.art.extend,3)

    // 3. CLI 非法参数拒绝（非零退出）
    for(const badArgs of [['--art-style','6'],['--art-style','2.5'],['--art-extend','-1'],['--art-brush-scale','3.0'],['--art-abstraction','']]){
      await assert.rejects(call('render',f,'-o',path.join(tmp,'bad'),...badArgs,'--dry-run'))
    }
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})

test('art-5.2 · 五种艺术纸基典藏/克制模式切换、像素区分、1:1 保真与文字色卡无遮挡',async()=>{
  const tmp=await fs.mkdtemp(path.join(here,'art51-papers-'))
  try{
    const fLand=path.join(tmp,'湖山.jpg'),fPort=path.join(tmp,'雪峰.jpg')
    await photo(fLand,900,600,28)
    await photo(fPort,540,720,29)
    const meanCh=(buf,ch)=>{let s=0;for(let i=ch;i<buf.length;i+=3)s+=buf[i];return s/(buf.length/3)}

    const landOutputs={}
    const landPapers={}
    for(const paper of ART_PAPER_IDS){
      const outA=path.join(tmp,'land-a-'+paper),outB=path.join(tmp,'land-b-'+paper)
      const planA=await makePlan(fLand,{profile:'art',artPaper:paper,artStyle:3,artExtend:3,workTitle:'雪峰晴昼',artLocation:'帕米尔',artNotes:'五纸基质检',artColorLabels:true},outA)
      const planB=await makePlan(fLand,{profile:'art',artPaper:paper,artStyle:3,artExtend:3,workTitle:'雪峰晴昼',artLocation:'帕米尔',artNotes:'五纸基质检',artColorLabels:true},outB)
      const resA=await execute(planA),resB=await execute(planB)
      const itemA=(await read(resA.manifest)).items[0].outputs.art
      const itemB=(await read(resB.manifest)).items[0].outputs.art
      assert.equal(itemA.art.impl,'art-5.2')
      assert.equal(itemA.art.paper,paper)
      assert.equal(itemA.art.decor,'rich')
      assert.equal(itemA.art.recipe.paper,paper)
      assert.equal(await sha(itemA.path),await sha(itemB.path),`${paper} 双跑必须 SHA-256 逐字节一致`)

      const p=itemA.photoRects[0]
      for(const [x,y] of [[280,220],[40,40],[820,520]]){
        assert.ok(meanDiff(await patch(fLand,x,y,10,10),await patch(itemA.path,p.x+x,p.y+y,10,10))<6,`${paper} 照片区 1:1 零侵入 (${x},${y})`)
      }

      // 文字与四色色卡间距依然清晰可读无遮挡
      const {x,y,width,height}=itemA.art.text
      const paletteStart=Math.round(width*.59),paletteWidth=width-paletteStart
      const grey=await sharp(itemA.path).extract({left:x+paletteStart,top:y,width:paletteWidth,height}).toColourspace('b-w').raw().toBuffer()
      const rows=[]
      for(let row=Math.floor(height*.47);row<height;row++){
        let ink=0
        for(let col=0;col<paletteWidth;col++)if(grey[row*paletteWidth+col]<156)ink++
        if(ink>=paletteWidth*.025)rows.push(row)
      }
      const gaps=rows.slice(1).map((row,i)=>row-rows[i]-1).filter(gap=>gap>0)
      assert.ok(gaps.length>=2&&gaps.at(-1)>=Math.round(paletteWidth*.016),`${paper} 色卡与文字应清晰可读无遮挡`)

      const cardThumb=await sharp(itemA.path).resize(320,240,{fit:'fill'}).removeAlpha().raw().toBuffer()
      const marginPatch=await patch(itemA.path,Math.round(itemA.width*.095),Math.round(itemA.height*.42),24,24)
      landOutputs[paper]=cardThumb
      landPapers[paper]=marginPatch

      if(paper==='cotton'){
        const warmth=Math.abs(meanCh(marginPatch,0)-meanCh(marginPatch,2))
        assert.ok(warmth<8,`cotton 应为近中性冷白棉纸，红蓝差实测 ${warmth.toFixed(2)}`)
      }else if(paper==='album'){
        const spine=await patch(itemA.path,2,Math.round(itemA.height*.42),14,24)
        assert.ok(meanCh(marginPatch,1)-meanCh(spine,1)>6,`album 左侧应呈现装订中缝阴影`)
      }else if(paper==='xuan'){
        // 验证右下安全角点缀微型朱砂方印（红蓝差显著且不入 l.text）
        const tx=itemA.art.text
        const rightMarginW=itemA.width-(tx.x+tx.width)
        const sealZone=await sharp(itemA.path).extract({left:tx.x+tx.width+2,top:tx.y,width:Math.max(10,rightMarginW-4),height:tx.height}).removeAlpha().raw().toBuffer()
        let cinnabarPixels=0
        for(let i=0;i<sealZone.length;i+=3)if(sealZone[i]-sealZone[i+2]>38&&sealZone[i]>115)cinnabarPixels++
        assert.ok(cinnabarPixels>=12,`xuan 页脚右下安全角应存在微型朱砂印记，实测 ${cinnabarPixels} px`)
      }
    }

    // 5 种纸基任意两两均应呈现显著像素差异
    for(let i=0;i<ART_PAPER_IDS.length;i++){
      for(let j=i+1;j<ART_PAPER_IDS.length;j++){
        const a=ART_PAPER_IDS[i],b=ART_PAPER_IDS[j]
        const diffFull=meanDiff(landOutputs[a],landOutputs[b])
        const diffMargin=meanDiff(landPapers[a],landPapers[b])
        assert.ok(diffFull>1.2||diffMargin>3.0,`${a} 与 ${b} 必须呈现显著材质与色彩差异 (full=${diffFull.toFixed(2)}, margin=${diffMargin.toFixed(2)})`)
      }
    }

    // 竖幅 side-by-side 布局 + proof 快速模式 + P3 ICC 兼容性检查
    for(const paper of ['postcard','album','cotton','xuan']){
      const outP=path.join(tmp,'port-'+paper)
      const planP=await makePlan(fPort,{profile:'art',artPaper:paper,artStyle:3,artExtend:2,workTitle:'雪谷微光',artColorLabels:true},outP)
      const resP=await execute(planP)
      const itemP=(await read(resP.manifest)).items[0].outputs.art
      assert.equal(itemP.art.layout,'side-by-side')
      assert.equal(itemP.art.paper,paper)
      const p=itemP.photoRects[0]
      assert.ok(meanDiff(await patch(fPort,250,350,12,12),await patch(itemP.path,p.x+250,p.y+350,12,12))<6,`竖幅 ${paper} 照片区 1:1 保真`)
    }

    const proofDir=path.join(tmp,'proof')
    const p3File=path.join(tmp,'p3.jpg')
    await sharp(scenery(28)).resize(640,440).withIccProfile('p3').jpeg({quality:95}).toFile(p3File)
    const proofRes=await renderArt([{path:p3File,width:640,height:440,exif:{}}],{artPaper:'cotton',preserveIcc:true,artColorLabels:true,workTitle:'P3 Cotton'},proofDir,'p3',tmp,undefined,true)
    assert.equal(proofRes.art.paper,'cotton')
    assert.equal(proofRes.art.impl,'art-5.2')
    assert.ok((await sharp(proofRes.path).metadata()).icc,'preserveIcc 下应保留源 P3 ICC')
    const minOut=path.join(tmp,'min-xuan')
    const minRes=await execute(await makePlan(fLand,{profile:'art',artPaper:'xuan',artDecor:'minimal',workTitle:'克制模式'},minOut))
    const minItem=(await read(minRes.manifest)).items[0].outputs.art
    assert.equal(minItem.art.decor,'minimal')
    const minThumb=await sharp(minItem.path).resize(320,240,{fit:'fill'}).removeAlpha().raw().toBuffer()
    assert.ok(meanDiff(landOutputs.xuan,minThumb)>0.6,'典藏装饰与克制模式应产生清晰视觉差异')
  }finally{await fs.rm(tmp,{recursive:true,force:true,maxRetries:6,retryDelay:150})}
})
