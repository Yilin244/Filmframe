import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import exifr from 'exifr'
import {hashFile} from '../src/planner.mjs'

const run=promisify(execFile)
const here=fileURLToPath(new URL('.',import.meta.url))
const entry=fileURLToPath(new URL('../../cli/bin/filmframe.mjs',import.meta.url))
const offline=new URL('offline.mjs',import.meta.url).href
const json=async f=>JSON.parse(await fs.readFile(f,'utf8'))
const small=['--video-base','1280x720','--video-scale','1']
async function workspace(t){
  const dir=await fs.mkdtemp(path.join(here,'v12-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:120}))
  return dir
}
// 正常入口：与日常调用同一套 CLI，网络在测试期被 offline.mjs 拦截
async function cli(...args){
  const {stdout}=await run(process.execPath,['--import',offline,entry,...args,'--json'],{windowsHide:true,maxBuffer:16e6})
  return JSON.parse(stdout)
}
async function cliFail(...args){
  try{await cli(...args);return null}catch(e){
    const out=(e.stdout||'').trim()
    return out?JSON.parse(out).error:(e.stderr||'').trim()
  }
}
async function items(...args){return (await json((await cli(...args)).manifest)).items}
const pixels=(file,left,top,width,height)=>sharp(file,{limitInputPixels:false}).extract({left,top,width,height}).removeAlpha().raw().toBuffer()
async function photo(file,w,h,{color='#5d7d6e',exif=null}={}){
  await fs.mkdir(path.dirname(file),{recursive:true})
  let im=sharp({create:{width:w,height:h,channels:3,background:color}})
  if(exif)im=im.withExifMerge(exif)
  await im.jpeg({quality:96,chromaSubsampling:'4:4:4'}).toFile(file)
  return file
}
const cameraExif=(make,model)=>({IFD0:{Make:make,Model:model},IFD2:{ExposureTime:'1/250',FNumber:'8/1',FocalLength:'55/1',ISOSpeedRatings:'80',DateTimeOriginal:'2026:01:22 10:31:29'}})
const scanExif={IFD0:{Make:'Adobe Systems Inc.',Model:'Tiff File'},IFD2:{ISOSpeedRatings:'500',DateTimeOriginal:'2026:04:22 09:54:23'}}
async function asset(file,svg){
  await fs.mkdir(path.dirname(file),{recursive:true})
  await sharp(Buffer.from(svg)).png().toFile(file)
  return file
}
const gearSvg=(fill='#23272c')=>`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="220"><rect x="20" y="40" width="260" height="160" rx="18" fill="${fill}"/><rect x="120" y="20" width="60" height="30" fill="${fill}"/></svg>`
const abstractSvg=(fill='#2c92b8')=>`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect x="10" y="40" width="580" height="120" fill="${fill}"/></svg>`
async function gearTable(dir,extra={}){
  const base={
    'fujifilm-gfx100-ii':{image:'assets/gear/gfx100-ii.png',models:['FUJIFILM GFX100 II','GFX100 II']},
    'fujifilm-gfx100s-ii':{image:'assets/gear/gfx100s-ii.png',models:['FUJIFILM GFX100S II','GFX100S II']},
    'mamiya-7':{image:'assets/gear/mamiya-7.png',models:['Mamiya 7']},
    'kodak-ektar-100-120':{image:'assets/gear/ektar.png',stocks:['Kodak Ektar 100 120','Ektar 100 120']},
    ...extra
  }
  for(const [id,spec] of Object.entries(base))await asset(path.join(dir,spec.image),gearSvg(id.includes('kodak')?'#c9a227':'#23272c'))
  return base
}
async function writeMap(dir,{sourceRoot='./src',gearAssets,photos={}}){
  const file=path.join(dir,'map.json')
  await fs.writeFile(file,JSON.stringify({schemaVersion:'1.0',sourceRoot,gearAssets,photos},null,2))
  return file
}
const rectsOf=item=>item.editorial?.items??[]
function assertGeometry(l,plan,profile){
  const short=Math.min(l.width,l.height)
  const edge=Math.ceil(0.02*Math.min(plan.paper.width,plan.paper.height)),clear=Math.ceil(0.012*short)
  assert.ok(plan.items.length>0,'应至少绘制一件装饰')
  for(const it of plan.items){
    const r=it.rect
    assert.ok(r.x>=plan.paper.x+edge-1&&r.y>=plan.paper.y+edge-1&&r.x+r.width<=plan.paper.x+plan.paper.width-edge+1&&r.y+r.height<=plan.paper.y+plan.paper.height-edge+1,'装饰必须落在有效纸面内：'+JSON.stringify(r))
    for(const p of l.photoRects)assert.ok(!(r.x<p.x+p.width+clear-1&&p.x<r.x+r.width&&r.y<p.y+p.height+clear-1&&p.y<r.y+r.height),'装饰不得侵入照片净距：'+JSON.stringify(r))
  }
  assert.ok(plan.metrics.contentAreaRatio<=0.12,'面积占比 '+plan.metrics.contentAreaRatio)
  if(plan.plan==='bottom'||plan.plan==='band')assert.ok(plan.metrics.bandHeightRatio<=0.34,'底部带高 '+plan.metrics.bandHeightRatio)
  else assert.ok(plan.metrics.sideWidthRatio<=0.24,'侧栏宽 '+plan.metrics.sideWidthRatio)
}

test('E1 映射语法、素材与指纹错误在写输出前报错',async t=>{
  const tmp=await workspace(t),src=path.join(tmp,'src'),out=path.join(tmp,'out')
  await photo(path.join(src,'a.jpg'),900,600)
  const gear=await gearTable(tmp)
  const abs=await asset(path.join(tmp,'assets/abstract.png'),abstractSvg())
  const good=await writeMap(tmp,{gearAssets:gear,photos:{'a.jpg':{gear:{camera:'mamiya-7'},abstract:{image:'assets/abstract.png'}}}})
  const args=map=>['render',src,'-o',out,'--profile','video','--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-map',map,...small]
  // 基线：合法映射可正常预检
  const ok=await cli(...args(good),'--dry-run')
  assert.equal(ok.jobs[0].editorial.gear[0].camera.id,'mamiya-7')
  // JSON 语法错误
  const bad=path.join(tmp,'bad.json');await fs.writeFile(bad,'{ not json')
  assert.match(await cliFail(...args(bad)),/画册映射无效/)
  // schemaVersion 错误
  const v2=path.join(tmp,'v2.json');await fs.writeFile(v2,JSON.stringify({schemaVersion:'2.0',sourceRoot:'./src'}))
  assert.match(await cliFail(...args(v2)),/schemaVersion/)
  // 引用未登记器材
  const unknown=await writeMap(tmp,{gearAssets:gear,photos:{'a.jpg':{gear:{camera:'not-registered'}}}})
  assert.match(await cliFail(...args(unknown)),/未登记器材/)
  // 声明素材缺失
  const missing=await writeMap(tmp,{gearAssets:{...gear,'mamiya-7':{image:'assets/gear/nope.png',models:['Mamiya 7']}}})
  assert.match(await cliFail(...args(missing)),/素材不存在/)
  // 声明素材损坏
  await fs.writeFile(path.join(tmp,'assets/gear/broken.png'),'not-an-image')
  const broken=await writeMap(tmp,{gearAssets:{...gear,'mamiya-7':{image:'assets/gear/broken.png',models:['Mamiya 7']}}})
  assert.match(await cliFail(...args(broken)),/无法解码/)
  // 素材缺少透明通道
  await sharp({create:{width:64,height:64,channels:3,background:'#334455'}}).png().toFile(path.join(tmp,'assets/gear/opaque.png'))
  const opaque=await writeMap(tmp,{gearAssets:{...gear,'mamiya-7':{image:'assets/gear/opaque.png',models:['Mamiya 7']}}})
  assert.match(await cliFail(...args(opaque)),/透明通道/)
  // 显式源图指纹不符
  const wrong=await writeMap(tmp,{gearAssets:gear,photos:{'a.jpg':{abstract:{image:'assets/abstract.png',sourceSha256:'0'.repeat(64)}}}})
  assert.match(await cliFail(...args(wrong)),/指纹不符/)
  // 以上任何失败都不得写出成品目录
  await assert.rejects(fs.access(path.join(out,'video')),{code:'ENOENT'})
  // 正确指纹可放行
  const sha=await hashFile(path.join(src,'a.jpg'))
  const right=await writeMap(tmp,{gearAssets:gear,photos:{'a.jpg':{abstract:{image:'assets/abstract.png',sourceSha256:sha}}}})
  const pass=await cli(...args(right),'--dry-run')
  assert.equal(pass.jobs[0].editorial.video.items[0].kind,'abstract')
})

test('E2 逐图明确指定、显式留空与缺省识别',async t=>{
  const tmp=await workspace(t),src=path.join(tmp,'src'),out=path.join(tmp,'out')
  await photo(path.join(src,'指定.jpg'),900,600)
  await photo(path.join(src,'留空.jpg'),900,600)
  await photo(path.join(src,'缺省.jpg'),900,600)
  const gear=await gearTable(tmp)
  await asset(path.join(tmp,'assets/abstract.png'),abstractSvg())
  const map=await writeMap(tmp,{gearAssets:gear,photos:{
    '指定.jpg':{gear:{camera:'mamiya-7',filmStock:'kodak-ektar-100-120',evidence:'用户指定'},abstract:{image:'assets/abstract.png',title:'Specified'}},
    '留空.jpg':{gear:{camera:null,filmStock:null,evidence:'显式留空'}}
  }})
  const [a,b,c]=await items('render',src,'-o',out,'--profile','both','--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-map',map,...small)
  const byName=i=>path.parse(i.sources[0]).name
  const rows=[a,b,c]
  const pick=n=>rows.find(i=>byName(i)===n)
  assert.equal(pick('指定').editorial.gear[0].camera.id,'mamiya-7')
  assert.equal(pick('指定').editorial.gear[0].camera.source,'map')
  assert.equal(pick('指定').editorial.gear[0].filmStock.id,'kodak-ektar-100-120')
  assert.equal(pick('指定').editorial.gear[0].camera.evidence,'用户指定')
  // 器材默认不再上画（--editorial-gear 可显式开启），只保留抽象图形与字迹
  assert.deepEqual(rectsOf(pick('指定').outputs.video).map(i=>i.kind).sort(),['abstract','title'])
  assert.equal(pick('指定').editorial.gear[0].filmStock.id,'kodak-ektar-100-120')
  assert.equal(pick('留空').editorial.gear[0].camera.id,null)
  assert.match(pick('留空').editorial.gear[0].camera.reason,/显式留空/)
  assert.equal(rectsOf(pick('留空').outputs.video).length,0)
  assert.equal(pick('缺省').editorial.gear[0].camera.id,null)
  assert.equal(pick('缺省').editorial.gear[0].camera.source,'none')
  assert.ok(pick('缺省').editorial.gear[0].camera.reason)
})

test('E3 可信拍摄 EXIF 优先于文件名，并记录冲突；--no-exif 不影响识别',async t=>{
  const tmp=await workspace(t),src=path.join(tmp,'src'),out=path.join(tmp,'out')
  await photo(path.join(src,'GFX100II.jpg'),900,600,{exif:cameraExif('FUJIFILM','GFX100S II')})
  const gear=await gearTable(tmp)
  const map=await writeMap(tmp,{gearAssets:gear})
  for(const extra of [[],['--no-exif']]){
    const [row]=await items('render',src,'-o',out+extra.length,'--profile','video','--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-map',map,...small,...extra)
    const cam=row.editorial.gear[0].camera
    assert.equal(cam.id,'fujifilm-gfx100s-ii')
    assert.equal(cam.source,'exif')
    assert.match(cam.matchedOn,/GFX100S II/)
    assert.equal(cam.conflicts.length,1)
    assert.equal(cam.conflicts[0].source,'filename')
    assert.equal(cam.conflicts[0].id,'fujifilm-gfx100-ii')
    assert.equal(row.exif.model,'GFX100S II')
    assert.equal(rectsOf(row.outputs.video).filter(i=>i.kind==='camera').length,0,'器材默认不上画，识别结果仍写入清单')
  }
})

test('E4 文件名优先于目录名并记录冲突；E5 目录名与 sourceRoot 自身目录名可命中',async t=>{
  const tmp=await workspace(t)
  const gear=await gearTable(tmp)
  const srcA=path.join(tmp,'src','GFX100SII')
  await photo(path.join(srcA,'2027_雪山_GFX100-II_0142.jpg'),900,600)
  const mapA=await writeMap(tmp,{sourceRoot:'./src',gearAssets:gear})
  const [rowA]=await items('render',path.join(tmp,'src'),'-o',path.join(tmp,'outA'),'--profile','video','--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-map',mapA,...small)
  const camA=rowA.editorial.gear[0].camera
  assert.equal(camA.id,'fujifilm-gfx100-ii')
  assert.equal(camA.source,'filename')
  assert.equal(camA.conflicts[0].source,'dirname')
  assert.equal(camA.conflicts[0].id,'fujifilm-gfx100s-ii')
  // 只有序号文件名 + sourceRoot 自身目录名
  const rootB=path.join(tmp,'GFX100SII')
  await photo(path.join(rootB,'_DSF0198.jpg'),900,600)
  const mapB=path.join(tmp,'mapB.json')
  await fs.writeFile(mapB,JSON.stringify({schemaVersion:'1.0',sourceRoot:'.',gearAssets:gear},null,2))
  const [rowB]=await items('render',rootB,'-o',path.join(tmp,'outB'),'--profile','video','--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-map',mapB,...small)
  const camB=rowB.editorial.gear[0].camera
  assert.equal(camB.id,'fujifilm-gfx100s-ii')
  assert.equal(camB.source,'dirname')
  assert.match(camB.matchedOn,/目录名 GFX100SII/)
})

test('E6 扫描软件 EXIF 转入目录名，机身与卷材分别判定且扫描元数据可回读',async t=>{
  const tmp=await workspace(t)
  const gear=await gearTable(tmp)
  const dir=path.join(tmp,'src','Mamiya-7','Kodak-Ektar-100-120')
  await photo(path.join(dir,'scan_0123.jpg'),900,600,{exif:scanExif})
  const map=await writeMap(tmp,{sourceRoot:'./src',gearAssets:gear})
  const [row]=await items('render',path.join(tmp,'src'),'-o',path.join(tmp,'out'),'--profile','both','--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-map',map,...small)
  const g=row.editorial.gear[0]
  assert.equal(g.camera.id,'mamiya-7');assert.equal(g.camera.source,'dirname')
  assert.equal(g.filmStock.id,'kodak-ektar-100-120');assert.equal(g.filmStock.source,'dirname')
  assert.equal(rectsOf(row.outputs.video).length,0,'器材默认不上画')
  const e=await exifr.parse(row.outputs.master.path,{translateValues:false})
  assert.equal(e.Make,'Adobe Systems Inc.');assert.equal(e.Model,'Tiff File')
  assert.equal(e.Orientation,1)
})

test('E7 样片以外的已登记器材可按 EXIF 与命名识别',async t=>{
  const tmp=await workspace(t)
  const gear=await gearTable(tmp,{
    'nikon-z9':{image:'assets/gear/nikon-z9.png',models:['Nikon Z 9','Z 9']},
    'kodak-portra-800-120':{image:'assets/gear/portra800.png',stocks:['Kodak Portra 800 120','Portra 800 120']}
  })
  await photo(path.join(tmp,'src','a.jpg'),900,600,{exif:cameraExif('Nikon','Z 9')})
  await photo(path.join(tmp,'src','Portra800_120_roll07.jpg'),900,600)
  const map=await writeMap(tmp,{sourceRoot:'./src',gearAssets:gear})
  const rows=await items('render',path.join(tmp,'src'),'-o',path.join(tmp,'out'),'--profile','video','--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-map',map,...small)
  const byExif=rows.find(i=>i.sources[0].endsWith('a.jpg')),byName=rows.find(i=>i.sources[0].includes('Portra800'))
  assert.equal(byExif.editorial.gear[0].camera.id,'nikon-z9')
  assert.equal(byExif.editorial.gear[0].camera.source,'exif')
  assert.equal(byName.editorial.gear[0].filmStock.id,'kodak-portra-800-120')
  assert.equal(byName.editorial.gear[0].filmStock.source,'filename')
  // 显式开启 --editorial-gear 时才把识别出的器材画上去
  const gearRows=await items('render',path.join(tmp,'src'),'-o',path.join(tmp,'out-gear'),'--profile','video','--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-gear','--editorial-map',map,...small)
  const withGear=gearRows.find(i=>i.sources[0].endsWith('a.jpg'))
  const gearFilm=gearRows.find(i=>i.sources[0].includes('Portra800'))
  assert.equal(rectsOf(withGear.outputs.video).find(i=>i.kind==='camera').assetId,'nikon-z9')
  assert.equal(rectsOf(gearFilm.outputs.video).find(i=>i.kind==='filmStock').assetId,'kodak-portra-800-120')
})

test('E8 未知型号、同层冲突与通用序号留空并说明原因，可靠卷材仍单独显示',async t=>{
  const tmp=await workspace(t)
  const gear=await gearTable(tmp)
  await photo(path.join(tmp,'src','Mamiya-7II','Kodak-Ektar-100-120','scan_1.jpg'),900,600)
  await photo(path.join(tmp,'src','GFX100II_GFX100SII','_DSF0001.jpg'),900,600)
  await photo(path.join(tmp,'src','_DSF0446.jpg'),900,600)
  const map=await writeMap(tmp,{sourceRoot:'./src',gearAssets:gear})
  const rows=await items('render',path.join(tmp,'src'),'-o',path.join(tmp,'out'),'--profile','video','--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-map',map,...small)
  const sevenII=rows.find(i=>i.sources[0].includes('Mamiya-7II'))
  assert.equal(sevenII.editorial.gear[0].camera.id,null)
  assert.match(sevenII.editorial.gear[0].camera.reason,/Mamiya-7II|Mamiya 7II/)
  assert.equal(sevenII.editorial.gear[0].filmStock.id,'kodak-ektar-100-120')
  assert.equal(rectsOf(sevenII.outputs.video).length,0,'器材默认不上画，但识别结果仍写入清单')
  const conflict=rows.find(i=>i.sources[0].includes('GFX100II_GFX100SII'))
  assert.equal(conflict.editorial.gear[0].camera.id,null)
  assert.deepEqual(conflict.editorial.gear[0].camera.candidates.sort(),['fujifilm-gfx100-ii','fujifilm-gfx100s-ii'])
  const plain=rows.find(i=>i.sources[0].endsWith('_DSF0446.jpg'))
  assert.equal(plain.editorial.gear[0].camera.id,null)
  assert.equal(plain.editorial.gear[0].camera.source,'none')
  assert.ok(plain.editorial.gear[0].camera.reason)
})

test('E9 画册版式：照片上移、底部留白带放大，照片比例不变且装饰满足留白、净距与面积上限',async t=>{
  const tmp=await workspace(t)
  const gear=await gearTable(tmp)
  await asset(path.join(tmp,'assets/abstract.png'),abstractSvg())
  await photo(path.join(tmp,'src','横.jpg'),1600,900,{exif:cameraExif('FUJIFILM','GFX100 II')})
  await photo(path.join(tmp,'src','竖.jpg'),900,1600,{exif:cameraExif('FUJIFILM','GFX100 II')})
  const map=await writeMap(tmp,{sourceRoot:'./src',gearAssets:gear,photos:{
    '横.jpg':{abstract:{image:'assets/abstract.png',title:'Wide Check'}},
    '竖.jpg':{abstract:{image:'assets/abstract.png',title:'Tall Check'}}
  }})
  const base=['--theme','chalk','--style','minimal','--bg','solid','--no-exif','--show-meta','true',...small]
  const withMap=await items('render',path.join(tmp,'src'),'-o',path.join(tmp,'out'),'--profile','both','--editorial-map',map,...base)
  const plain=await items('render',path.join(tmp,'src'),'-o',path.join(tmp,'plain'),'--profile','both',...base)
  for(const [i,row] of withMap.entries()){
    const ref=plain[i],src=row.nativeDimensions[0],landscape=src.width>=src.height
    for(const profile of ['video','master']){
      const o=row.outputs[profile],plan=o.editorial,r=o.photoRects[0]
      assert.equal(plan.enabled,true)
      assertGeometry(o,plan,profile)
      assert.ok(Math.abs(r.width/r.height-src.width/src.height)<0.01,'照片比例必须保持')
      assert.ok(r.x>=0&&r.y>=0&&r.x+r.width<=o.width&&r.y+r.height<=o.height,'照片必须在画布内')
      if(profile==='master')assert.deepEqual([r.width,r.height],[src.width,src.height],'母版照片保持 1:1')
      else assert.ok(r.width*r.height<=ref.outputs.video.photoRects[0].width*ref.outputs.video.photoRects[0].height,'视频档照片不得大于无画册基线')
      assert.equal(plan.plan,'band')
      assert.ok(plan.items.every(it=>it.rect.y>=r.y+r.height),'装饰必须落在照片下方')
      if(!landscape){
        const [art,title]=plan.items.map(item=>item.rect)
        assert.ok(art.y+art.height<title.y)
        for(const element of [r,art,title])assert.ok(Math.abs(element.x+element.width/2-o.width/2)<=1)
        const data=await pixels(o.path,title.x,title.y,title.width,title.height)
        let left=title.width,right=-1
        for(let y=0;y<title.height;y++)for(let x=0;x<title.width;x++){
          const i=(y*title.width+x)*3
          if(data[i]>=180||data[i+1]>=190||data[i+2]>=200)continue
          left=Math.min(left,x);right=Math.max(right,x)
        }
        assert.ok(right>=left)
        assert.ok(Math.abs(title.x+(left+right+1)/2-o.width/2)<=1,'实际标题笔画必须居中')
      }
    }
  }
  const tall=withMap.find(i=>i.sources[0].endsWith('竖.jpg'))
  const {video,master}=tall.outputs
  const side=master.photoRects[0].x/master.width
  assert.ok(side>=0.05&&side<=0.06)
  const bottom=1-(video.photoRects[0].y+video.photoRects[0].height)/video.height
  assert.ok(bottom>=0.19&&bottom<=0.21)
})

test('E16 旧抽象素材以 Alpha 有效边界限尺寸，重排短标题且两档预检与成品一致',async t=>{
  const tmp=await workspace(t),file=path.join(tmp,'src','tall.jpg')
  await photo(file,900,1200)
  await asset(path.join(tmp,'assets/low.png'),'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="350"><rect x="48" y="38" width="120" height="50" fill="#2c92b8"/></svg>')
  await asset(path.join(tmp,'assets/full.png'),'<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="640"><rect x="20" y="40" width="1200" height="500" fill="#2c92b8"/></svg>')
  const cfg={sourceRoot:'./src',photos:{'tall.jpg':{abstract:{image:'assets/low.png',title:'Low Light'}}}}
  const map=await writeMap(tmp,cfg)
  const base=['render',file,'-o',path.join(tmp,'out'),'--profile','both','--editorial-map',map,'--theme','chalk','--style','minimal','--bg','solid','--no-exif',...small]
  const [dry]= (await cli(...base,'--dry-run')).jobs
  const [rendered]=await items(...base)
  cfg.photos['tall.jpg'].abstract.image='assets/full.png'
  await writeMap(tmp,cfg)
  const [full]=(await cli(...base,'--dry-run')).jobs
  for(const profile of ['video','master']){
    const report=dry.editorial[profile]
    assert.deepEqual(rendered.outputs[profile].editorial,report)
    assert.deepEqual(full[profile].rects,dry[profile].rects)
    assert.equal(report.warnings[0].code,'abstract-source-size')
    const [art,title]=report.items
    assert.deepEqual(art.alphaBounds,{x:48,y:38,width:120,height:50})
    assert.deepEqual(art.scale,{x:1,y:1})
    assert.equal(art.rect.width,120)
    assert.equal(art.rect.height,50)
    assert.equal(title.text,'LOW LIGHT')
    assert.ok(art.rect.y+art.rect.height<title.rect.y)
    assert.ok(title.rect.width<=art.rect.width)
    assert.notDeepEqual(full.editorial[profile].items[1].rect,title.rect)
    assert.equal(full.editorial[profile].warnings.length,0)
  }
})

test('E17 极竖图在自定义横屏及限制长边的 16:9 母版内完整等比放置',async t=>{
  const tmp=await workspace(t),file=path.join(tmp,'src','very-tall.jpg')
  await photo(file,700,2300)
  await asset(path.join(tmp,'assets/abstract.png'),abstractSvg())
  const map=await writeMap(tmp,{sourceRoot:'./src',photos:{'very-tall.jpg':{abstract:{image:'assets/abstract.png',title:'Tall Snow'}}}})
  const flags=['render',file,'-o',path.join(tmp,'out'),'--profile','both','--editorial-map',map,
    '--theme','chalk','--style','minimal','--bg','solid','--no-exif',
    '--video-base','1280x720','--video-scale','2','--video-max-long-edge','1600',
    '--master-canvas','16:9','--master-max-edge','1600']
  const [dry]=(await cli(...flags,'--dry-run')).jobs
  const [row]=await items(...flags)
  for(const profile of ['video','master']){
    const q=row.outputs[profile],r=q.photoRects[0]
    assert.deepEqual([q.width,q.height],[1600,900])
    assert.deepEqual(q.photoRects,dry[profile].rects)
    assert.ok(Math.abs(r.width-r.height*700/2300)<=1)
    assert.ok(Math.abs(r.x+r.width/2-q.width/2)<=1)
    assertGeometry(q,q.editorial,profile)
    assert.ok(q.editorial.items.every(item=>item.rect.y>=r.y+r.height))
  }
})

test('E10 缓存命中与单张抽象素材替换后的定向重绘',async t=>{
  const tmp=await workspace(t)
  const gear=await gearTable(tmp)
  await asset(path.join(tmp,'assets/a1.png'),abstractSvg('#2c92b8'))
  await asset(path.join(tmp,'assets/a2.png'),abstractSvg('#c0563a'))
  await photo(path.join(tmp,'src','one.jpg'),900,600,{exif:cameraExif('FUJIFILM','GFX100 II')})
  await photo(path.join(tmp,'src','two.jpg'),900,600,{exif:cameraExif('FUJIFILM','GFX100 II')})
  const map=await writeMap(tmp,{sourceRoot:'./src',gearAssets:gear,photos:{
    'one.jpg':{abstract:{image:'assets/a1.png'}},'two.jpg':{abstract:{image:'assets/a2.png'}}
  }})
  const args=['render',path.join(tmp,'src'),'-o',path.join(tmp,'out'),'--profile','both','--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-map',map,...small]
  const first=await cli(...args)
  assert.equal(first.rendered,2);assert.equal(first.cacheHits,0)
  const before=await Promise.all((await json(first.manifest)).items.map(async row=>({
    ...row, bytes:await Promise.all(['video','master'].map(profile=>fs.readFile(row.outputs[profile].path)))
  })))
  const second=await cli(...args)
  assert.equal(second.rendered,0);assert.equal(second.cacheHits,2)
  await asset(path.join(tmp,'assets/a2.png'),abstractSvg('#3a7d44'))
  const third=await cli(...args)
  assert.equal(third.rendered,1);assert.equal(third.cacheHits,1)
  const rows=await json(path.join(tmp,'out','rendered-manifest.json'))
  for(const [index,row] of rows.items.entries()){
    for(const [profileIndex,profile] of ['video','master'].entries()){
      const unchanged=(await fs.readFile(row.outputs[profile].path)).equals(before[index].bytes[profileIndex])
      assert.equal(unchanged,row.sources[0].endsWith('one.jpg'))
    }
  }
})

test('E11 plan → execute：计划写绝对路径，手写相对路径按计划所在目录解析',async t=>{
  const tmp=await workspace(t)
  const gear=await gearTable(tmp)
  await asset(path.join(tmp,'assets/abstract.png'),abstractSvg())
  await photo(path.join(tmp,'src','a.jpg'),900,600,{exif:cameraExif('FUJIFILM','GFX100 II')})
  const map=await writeMap(tmp,{sourceRoot:'./src',gearAssets:gear,photos:{'a.jpg':{abstract:{image:'assets/abstract.png'}}}})
  const planFile=path.join(tmp,'plan.json')
  await cli('plan',path.join(tmp,'src'),'-o',planFile,'--profile','video','--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-map',map,...small)
  const plan=await json(planFile)
  assert.equal(plan.options.editorialMap,map)
  const rows=await items('execute',planFile,'-o',path.join(tmp,'out'))
  assert.equal(rows[0].editorial.gear[0].camera.id,'fujifilm-gfx100-ii')
  assert.ok(rectsOf(rows[0].outputs.video).length>0)
  // 手写计划使用相对路径，按计划所在目录解析
  const rel=path.relative(tmp,map).split(path.sep).join('/')
  const manual=path.join(tmp,'manual-plan.json')
  await fs.writeFile(manual,JSON.stringify({...plan,output:path.join(tmp,'out2'),options:{...plan.options,editorialMap:rel}},null,2))
  const rows2=await items('execute',manual)
  assert.equal(rows2[0].editorial.gear[0].camera.id,'fujifilm-gfx100-ii')
  // 旧计划（无 editorialMap）照常运行且不带 editorial 字段
  const legacy=path.join(tmp,'legacy-plan.json')
  await fs.writeFile(legacy,JSON.stringify({...plan,output:path.join(tmp,'out3'),options:{profile:'video',theme:'chalk',style:'minimal',bg:'solid'}},null,2))
  const rows3=await items('execute',legacy,'--video-base','1280x720','--video-scale','1')
  assert.equal(rows3[0].editorial,undefined)
  const plainRows=await items('render',path.join(tmp,'src'),'-o',path.join(tmp,'out-plain'),'--profile','video','--theme','chalk','--style','minimal','--bg','solid',...small)
  assert.deepEqual(rows3[0].outputs.video.photoRects,plainRows[0].outputs.video.photoRects,'旧计划必须与无画册渲染几何一致')
})

test('E12 非柔白纸面、零加框、快闪、透明外缘与显式模糊不叠加画册层',async t=>{
  const tmp=await workspace(t)
  const gear=await gearTable(tmp)
  await asset(path.join(tmp,'assets/abstract.png'),abstractSvg())
  await photo(path.join(tmp,'src','a.jpg'),900,600,{exif:cameraExif('FUJIFILM','GFX100 II')})
  const map=await writeMap(tmp,{sourceRoot:'./src',gearAssets:gear,photos:{'a.jpg':{abstract:{image:'assets/abstract.png'}}}})
  const cases=[
    ['暗底',['--theme','obsidian','--style','minimal','--bg','solid']],
    ['显式模糊',['--theme','chalk','--style','minimal','--bg','blur']],
    ['零加框',['--theme','chalk','--style','minimal','--bg','solid','--raw-border']],
    ['快闪',['--theme','chalk','--style','minimal','--bg','solid','--preset','flash_montage']],
    ['透明外缘',['--theme','chalk','--style','minimal','--bg','solid','--preset','native_frame','--transparent-outer']]
  ]
  for(const [name,extra] of cases){
    const [row]=await items('render',path.join(tmp,'src','a.jpg'),'-o',path.join(tmp,'out-'+name),'--profile','video','--no-exif','--editorial-map',map,...extra,...small)
    const plan=row.outputs.video.editorial
    assert.equal(plan.enabled,false,name+' 不应启用画册层')
    assert.ok(plan.reasons.length>0,name+' 应记录原因')
    assert.equal(plan.items.length,0)
  }
  // 默认暗底旧命令完全不受影响
  const [legacy]=await items('render',path.join(tmp,'src','a.jpg'),'-o',path.join(tmp,'legacy'),'--profile','video',...small)
  assert.equal(legacy.editorial,undefined)
  assert.equal(legacy.style,'cinema_gate')
})

test('E13 双联逐拍显影：图与对应装饰同拍出现，末拍与主图字节相同',async t=>{
  const tmp=await workspace(t)
  const gear=await gearTable(tmp)
  await asset(path.join(tmp,'assets/abstract.png'),abstractSvg())
  await photo(path.join(tmp,'src','左.jpg'),900,700,{exif:cameraExif('FUJIFILM','GFX100 II')})
  await photo(path.join(tmp,'src','右.jpg'),900,700,{exif:cameraExif('FUJIFILM','GFX100S II')})
  const map=await writeMap(tmp,{sourceRoot:'./src',gearAssets:gear,photos:{
    '左.jpg':{abstract:{image:'assets/abstract.png',title:'Left Plate'}},
    '右.jpg':{abstract:{image:'assets/abstract.png',title:'Right Plate'}}
  }})
  const [row]=await items('spread',path.join(tmp,'src','左.jpg'),path.join(tmp,'src','右.jpg'),'-o',path.join(tmp,'out'),
    '--profile','video','--progressive','--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-map',map,...small)
  const out=row.outputs.video
  assert.equal(out.sequenceFrames.length,2)
  assert.deepEqual(row.editorial.gear.map(g=>g.camera.id),['fujifilm-gfx100-ii','fujifilm-gfx100s-ii'])
  const main=await fs.readFile(out.path),last=await fs.readFile(out.sequenceFrames.at(-1))
  assert.equal(Buffer.compare(main,last),0,'末拍必须与主图逐字节相同')
  const step1=await fs.readFile(out.sequenceFrames[0])
  assert.notEqual(Buffer.compare(main,step1),0)
  // 第一拍只有左图的装饰：右图装饰区域仍是纸面
  const plan=out.editorial
  const rightItems=plan.items.filter(i=>i.imageIndex===1&&i.kind==='abstract')
  assert.ok(rightItems.length>0,'双联应为各自源图规划装饰')
  const r=rightItems[0].rect
  const paper=await pixels(out.sequenceFrames[0],r.x+Math.round(r.width/2)-2,r.y+Math.round(r.height/2)-2,4,4)
  const mean=paper.reduce((s,v)=>s+v,0)/paper.length
  assert.ok(mean>225,'第一拍右图装饰区应仍是柔白纸面，实测 '+mean.toFixed(1))
  const finalPaper=await pixels(out.path,r.x+Math.round(r.width/2)-2,r.y+Math.round(r.height/2)-2,4,4)
  const finalMean=finalPaper.reduce((s,v)=>s+v,0)/finalPaper.length
  assert.ok(finalMean<225,'成品右图装饰区应有内容，实测 '+finalMean.toFixed(1))
})

test('E14 启用画册层的色彩门禁：照片区零偏色，装饰层按母版工作色域转换',async t=>{
  const tmp=await workspace(t)
  const swatch=`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800">
    <rect x="0" y="0" width="400" height="400" fill="#e87a30"/><rect x="400" y="0" width="400" height="400" fill="#2c92b8"/>
    <rect x="800" y="0" width="400" height="400" fill="#3a6b4c"/><rect x="0" y="400" width="400" height="400" fill="#d8dfe8"/>
    <rect x="400" y="400" width="400" height="400" fill="#253b6e"/><rect x="800" y="400" width="400" height="400" fill="#2e2a28"/>
  </svg>`
  const srgbBase=await sharp(Buffer.from(swatch)).withIccProfile('srgb').png().toBuffer()
  const adobePath='C:/Windows/System32/spool/drivers/color/AdobeRGB1998.icc'
  const hasAdobe=await fs.access(adobePath).then(()=>true,()=>false)
  const cases=[{name:'srgb',profile:'srgb'},{name:'p3',profile:'p3'},...(hasAdobe?[{name:'adobe',profile:adobePath}]:[])]
  // 纯色装饰素材：sRGB 200,169,110
  const gear=await gearTable(tmp)
  await asset(path.join(tmp,'assets/flat.png'),`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120"><rect x="4" y="4" width="392" height="112" fill="#C8A96E"/></svg>`)
  const map=await writeMap(tmp,{sourceRoot:'./src',gearAssets:gear,photos:{'x.jpg':{gear:{camera:'fujifilm-gfx100-ii'},abstract:{image:'assets/flat.png'}}}})
  const samplePoints=[[200,200],[600,200],[1000,200],[200,600],[600,600],[1000,600]]
  async function samplePatches(file,rect,ignoreIcc){
    const parts=[]
    for(const [px,py] of samplePoints){
      const cx=rect.x+Math.round((px/1200)*rect.width)-8,cy=rect.y+Math.round((py/800)*rect.height)-8
      parts.push(await sharp(file,{limitInputPixels:false,ignoreIcc}).extract({left:cx,top:cy,width:16,height:16}).removeAlpha().raw().toBuffer())
    }
    return Buffer.concat(parts)
  }
  function stats(ref,out){
    const n=ref.length/3;let s=[0,0,0],a=[0,0,0]
    for(let i=0;i<ref.length;i+=3)for(let c=0;c<3;c++){const d=out[i+c]-ref[i+c];s[c]+=d;a[c]+=Math.abs(d)}
    return {bias:s.map(v=>v/n),mae:a.map(v=>v/n)}
  }
  for(const tc of cases){
    const src=path.join(tmp,'src',tc.name+'.jpg')
    await fs.mkdir(path.dirname(src),{recursive:true})
    await sharp(srgbBase).withIccProfile(tc.profile).jpeg({quality:100,chromaSubsampling:'4:4:4'}).toFile(src)
    const srcMeta=await sharp(src).metadata()
    const srcRaw=await samplePatches(src,{x:0,y:0,width:1200,height:800},true)
    const srcAsSrgb=await samplePatches(src,{x:0,y:0,width:1200,height:800},false)
    const mapFile=await writeMap(tmp,{sourceRoot:'./src',gearAssets:gear,photos:{[tc.name+'.jpg']:{gear:{camera:'fujifilm-gfx100-ii'},abstract:{image:'assets/flat.png'}}}})
    const [row]=await items('render',src,'-o',path.join(tmp,'out-'+tc.name),'--profile','both','--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-map',mapFile,'--video-base','1280x720','--video-scale','1')
    const mOut=row.outputs.master,vOut=row.outputs.video
    const mMeta=await sharp(mOut.path).metadata()
    assert.ok(mMeta.icc?.equals(srcMeta.icc),tc.name+' 母版应保留源 ICC')
    const mStats=stats(srcRaw,await samplePatches(mOut.path,mOut.photoRects[0],true))
    assert.ok(mStats.bias.every(v=>Math.abs(v)<0.5),tc.name+' 母版照片区零偏色 '+JSON.stringify(mStats))
    assert.ok(mStats.mae.every(v=>v<1.5),tc.name+' 母版照片区 MAE '+JSON.stringify(mStats))
    const vStats=stats(srcAsSrgb,await samplePatches(vOut.path,vOut.photoRects[0],false))
    assert.ok(vStats.bias.every(v=>Math.abs(v)<0.5),tc.name+' 视频照片区零偏色 '+JSON.stringify(vStats))
    assert.ok(vStats.mae.every(v=>v<1.5),tc.name+' 视频照片区 MAE '+JSON.stringify(vStats))
    // 装饰层颜色：母版按工作色域转换，视频保持 sRGB
    const absRect=mOut.editorial.items.find(i=>i.kind==='abstract').rect
    const sampleAt=async(file,rect,ignoreIcc)=>{
      const cx=rect.x+Math.round(rect.width/2)-3,cy=rect.y+Math.round(rect.height/2)-3
      const buf=await sharp(file,{limitInputPixels:false,ignoreIcc}).extract({left:cx,top:cy,width:6,height:6}).removeAlpha().raw().toBuffer()
      return [0,1,2].map(c=>{let s=0;for(let i=c;i<buf.length;i+=3)s+=buf[i];return s/(buf.length/3)})
    }
    const masterDecor=await sampleAt(mOut.path,absRect,true)
    const videoDecor=await sampleAt(vOut.path,vOut.editorial.items.find(i=>i.kind==='abstract').rect,false)
    assert.ok(videoDecor.every((v,i)=>Math.abs(v-[200,169,110][i])<=1.5),tc.name+' 视频装饰层应保持 sRGB 原色 '+JSON.stringify(videoDecor))
    const expectedMaster=await sharp({create:{width:8,height:8,channels:3,background:{r:200,g:169,b:110}}}).withIccProfile(tc.profile).png().toBuffer()
    const expected=await sharp(expectedMaster).withIccProfile(tc.profile,{attach:false}).raw().toBuffer()
    assert.ok(masterDecor.every((v,i)=>Math.abs(v-expected[i])<=2),tc.name+' 母版装饰层应按工作色域转换 '+JSON.stringify({masterDecor,expected:[expected[0],expected[1],expected[2]]}))
    t.diagnostic(tc.name+' 母版装饰 '+masterDecor.map(v=>v.toFixed(1)).join(',')+' / 视频装饰 '+videoDecor.map(v=>v.toFixed(1)).join(','))
  }
})
