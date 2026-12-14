import test from 'node:test'
import assert from 'node:assert/strict'
import exifr from 'exifr'
import {aspect,layout,even} from '../src/layout.mjs'
import {filmStock} from '../src/film-detect.mjs'
import {checkDestination} from '../src/output.mjs'
import {outputExif} from '../src/exif.mjs'
test('分类边界、宽竖锚点、升采与长边保护',()=>{
  for(const r of [.5625,2])assert.equal(aspect(r),'standard')
  const calc=(width,height,o={})=>layout([{width,height}],'gallery_card','video',o)
  for(const [w,h] of [[11648,4300],[14000,4000]])assert.equal(calc(w,h).width,even(3240*w/h))
  assert.equal(calc(4000,8800).height,12672);assert.equal(calc(6000,1600).height,2400)
  assert.equal(calc(64000,4000).width,24000);assert.ok(calc(64000,4000).warnings.length)
  assert.equal(calc(2000,6000).width,3840)
})
test('参考树输出保护（现有路径和不存在的子目录）',async()=>{
  const roots=[import.meta.dirname,import.meta.dirname+'-absent']
  process.env.FILMFRAME_READONLY_ROOTS=roots.join(process.platform==='win32'?';':':')
  try{for(const dir of roots)for(const suffix of ['', '/new/album'])await assert.rejects(checkDestination(dir+suffix),/只读/)}
  finally{delete process.env.FILMFRAME_READONLY_ROOTS}
})
test('母版短边参考、硬上限、原比例及显式 16:9',()=>{
  const portrait=[{width:4000,height:6000}],auto=layout(portrait,'native_frame','video'),wide=[{width:70000,height:3000}]
  assert.equal(auto.height,3240);assert.ok(auto.width<2300)
  const capped=layout(wide,'gallery_card','master');assert.equal(capped.width,65500);assert.ok(capped.scaleApplied<1)
  assert.equal(layout(wide,'gallery_card','master',{masterMaxEdge:18000}).width,18000)
  const wideSmall=layout([{width:18000,height:720}],'gallery_card','master')
  assert.equal(wideSmall.reference,720);assert.equal(wideSmall.overlayMode,'svg')
  const exact=layout(portrait,'native_frame','master',{masterCanvas:'16:9'})
  assert.equal(exact.width*9,exact.height*16);assert.equal(exact.rects[0].width,4000)
  for(const [dir,stock] of [['Ektar100','EKTAR 100'],['Portra160','PORTRA 160'],['Portra800','PORTRA 800']])assert.equal(filmStock(dir+'/山口'),'KODAK '+stock)
})
test('超大 EXIF (>64KB) 与损坏目录安全降级为标准元数据且重置 Orientation=1',async()=>{
  const meta={make:'FUJIFILM',model:'GFX100 II',lens:'GF45-100mmF4',focalLength:'55mm',aperture:'f/8',shutter:'1/250s',iso:80,dateTimeOriginal:'2026-12-24T09:42:15+08:00'}
  // 模拟接近 65535 字节的合法 TIFF EXIF（含大体积 MakerNote/缩略图填充）
  const hugeTiff=Buffer.alloc(65480)
  hugeTiff.write('II',0,'ascii');hugeTiff.writeUInt16LE(42,2);hugeTiff.writeUInt32LE(8,4);hugeTiff.writeUInt16LE(0,8)
  const w1=[]
  const app1Huge=outputExif(hugeTiff,5760,3240,meta,w1)
  assert.ok(w1.length===1 && /64KB/.test(w1[0]))
  assert.ok(app1Huge.length<=65537)
  // 包成最小可解析 JPEG 检查 exifr 读回字段全部准确
  const fakeJpeg1=Buffer.concat([Buffer.from([255,216]),app1Huge,Buffer.from([255,217])])
  const parsed1=await exifr.parse(fakeJpeg1,{translateValues:false})
  assert.deepEqual([parsed1.Orientation,parsed1.ImageWidth,parsed1.ImageHeight,parsed1.ExifImageWidth,parsed1.ExifImageHeight],[1,5760,3240,5760,3240])
  assert.equal(parsed1.Make,'FUJIFILM');assert.equal(parsed1.Model,'GFX100 II');assert.equal(parsed1.LensModel,'GF45-100mmF4')
  assert.equal(parsed1.FocalLength,55);assert.equal(parsed1.FNumber,8);assert.equal(parsed1.ISO,80);assert.equal(parsed1.ExposureTime,1/250)
  assert.ok(parsed1.DateTimeOriginal)
  // 模拟损坏截断的 EXIF 目录
  const badTiff=Buffer.from([73,73,42,0,8,0,0,0,99,0,1,2])
  const w2=[]
  const app1Bad=outputExif(badTiff,3840,2160,meta,w2)
  assert.ok(w2.length===1 && /异常/.test(w2[0]))
  const parsed2=await exifr.parse(Buffer.concat([Buffer.from([255,216]),app1Bad,Buffer.from([255,217])]),{translateValues:false})
  assert.deepEqual([parsed2.Orientation,parsed2.ImageWidth,parsed2.ImageHeight],[1,3840,2160])
})
test('4 套风格化边框在横图、竖图、宽幅下均保持完整居中且母版 1:1',()=>{
  for(const style of ['floating_mat','cinema_gate','museum_mat','editorial_frame']){
    for(const [w,h] of [[11648,8736],[8736,11648],[11648,4992],[13368,5580]]){
      const v=layout([{width:w,height:h}],'gallery_card','video',{style,noExif:true})
      assert.equal(v.stylized,true);assert.ok(v.cardRect)
      const c=v.cardRect,r=v.rects[0]
      assert.ok(c.x>=0&&c.y>=0&&c.x+c.width<=v.width&&c.y+c.height<=v.height)
      assert.ok(r.x>=c.x&&r.y>=c.y&&r.x+r.width<=c.x+c.width&&r.y+r.height<=c.y+c.height)
      const m=layout([{width:w,height:h}],'gallery_card','master',{style,noExif:true})
      assert.equal(m.photoScale,1);assert.deepEqual([m.rects[0].width,m.rects[0].height],[w,h])
      assert.equal(m.outer,0);assert.deepEqual(m.cardRect,{x:0,y:0,width:m.width,height:m.height})
    }
  }
  // 单图母版显式 --bg blur 或 --master-canvas 16:9 仍保留外边距
  const blurM=layout([{width:8736,height:11648}],'gallery_card','master',{style:'cinema_gate',bg:'blur'})
  assert.ok(blurM.outer>0&&blurM.cardRect.x>0&&blurM.cardRect.y>0)
  const wide169=layout([{width:11648,height:8736}],'native_frame','master',{style:'cinema_gate',masterCanvas:'16:9'})
  assert.equal(wide169.width*9,wide169.height*16);assert.ok(wide169.outer>0&&wide169.cardRect.y>0)
  // 显式 rawBorder 跳过一切装裱框，视频档顶满 16:9 高度居中，母版保持 1:1 原尺寸
  const rawV=layout([{width:4800,height:3870}],'gallery_card','video',{rawBorder:true})
  assert.equal(rawV.raw,true);assert.equal(rawV.stylized,false);assert.equal(rawV.cardRect,null)
  assert.deepEqual([rawV.width,rawV.height],[5760,3240]);assert.equal(rawV.rects[0].height,3240);assert.equal(rawV.rects[0].y,0)
  const rawM=layout([{width:4800,height:3870}],'gallery_card','master',{rawBorder:true})
  assert.equal(rawM.raw,true);assert.deepEqual([rawM.width,rawM.height],[4800,3870]);assert.deepEqual(rawM.rects[0],{x:0,y:0,width:4800,height:3870})
})
