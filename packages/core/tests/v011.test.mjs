import {test} from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {execute,renderPreview,exportMatte,hashFile,bindAbstract,editGear,inspectGearAsset,readDocument,writeDocument,fonts,makePlan} from '../src/index.mjs'
import {mapEntry,cleanField,deliveryProfiles} from '../src/document/actions.mjs'
import {makeAssets} from '../../desktop/tests/assets.mjs'

async function sample(t){
  const dir=await fs.mkdtemp(path.join(import.meta.dirname,'v011-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:5}))
  const photo=path.join(dir,'Winter # [01].jpg')
  await sharp({create:{width:1200,height:820,channels:3,background:'#7695a0'}})
    .withMetadata().withExifMerge({IFD0:{Make:'Test',Model:'Studio'},IFD2:{DateTimeOriginal:'2026:11:12 16:30:00',FNumber:'4/1'}}).jpeg().toFile(photo)
  const job={id:'one',sources:[photo]}
  return {dir,photo,job,plan:{output:path.join(dir,'exports'),options:{profile:'master'},jobs:[job]}}
}
const json=async file=>JSON.parse(await fs.readFile(file))
const cli=(...args)=>JSON.parse(execFileSync(process.execPath,[path.resolve(import.meta.dirname,'../../cli/bin/filmframe.mjs'),...args,'--json'],{windowsHide:true,encoding:'utf8'}))

test('v011 遮罩无图自定义比例及多尺寸，透明窗和黑边逐点实测',async t=>{
  const {plan}=await sample(t)
  const result=await exportMatte(plan.output,'2.39:1',' 960x540, 1280 × 720 ',false)
  assert.equal(result.outputs.length,2)
  for(const q of result.outputs){
    const pixels=await sharp(q.path).extractChannel('alpha').raw().toBuffer()
    const expected=Math.round(q.width/2.39/2)*2
    assert.equal(q.windowHeight,expected)
    for(let y=0;y<q.height;y++){
      const bar=y<Math.floor((q.height-expected)/2)||y>=Math.floor((q.height-expected)/2)+expected
      assert.equal(pixels[y*q.width+42],bar?255:0)
    }
  }
  assert.equal((await json(result.manifest)).overlays.length,2)
  for(const ratio of ['0:1','3:1:1','-2:-3','1:0'])await assert.rejects(exportMatte(plan.output,ratio,'800x500',true))
})
test('v011 路径等价匹配、空值回退与交付档位',()=>{
  const entry={workTitle:'T'}
  assert.equal(mapEntry({sourceRoot:'D:/Art//作品/',photos:{'./001//Ice.JPG':entry}},'d:\\art\\作品\\001\\ice.jpg'),entry)
  assert.equal(mapEntry({sourceRoot:'D:/Art',photos:{'a.jpg':entry}},'D:/Artist/a.jpg'),undefined)
  for(const k of ['masterMaxEdge','frameNo','tag','videoBase'])assert.equal(cleanField(k,'  '),undefined)
  assert.deepEqual(deliveryProfiles({profile:'both'}),['video','master'])
  assert.deepEqual(deliveryProfiles({profile:'art'}),['master','art'])
  assert.deepEqual(deliveryProfiles({preset:'flash_montage',videoOnlyWhenBoth:true,profile:'both'}),['video'])
})
test('v011 透明器材登记、三态指定、无损存取、CLI 实绘与移除引用',async t=>{
  const {dir,photo,plan,job}=await sample(t)
  const {camera,ink,stock}=await makeAssets(dir)
  assert.ok((await inspectGearAsset(camera)).alphaBounds.width>250)
  await assert.rejects(inspectGearAsset(photo))
  let map=await bindAbstract(null,photo,ink)
  const change=async data=>{map=await editGear(map,photo,data)}
  await change({op:'add',id:'body',asset:{image:camera,label:'Studio',models:['Test Studio']}})
  await change({op:'add',id:'film',asset:{image:stock,label:'Film',stocks:['Negative']}})
  await change({op:'assign',kind:'camera',id:'body'})
  await change({op:'assign',kind:'filmStock',id:null})
  const mapFile=path.join(dir,'editorial-map.json'),file=path.join(dir,'plan.json')
  plan.options={profile:'master',style:'minimal',bg:'solid',theme:'chalk',showMeta:'true',editorialGear:true,editorialMap:'editorial-map.json'}
  job.workTitle='Winter Shore'
  await writeDocument(mapFile,'map',map)
  await writeDocument(file,'plan',plan,map)
  const saved=(await readDocument(mapFile,'map')).editorialMap
  assert.deepEqual(saved,map)
  const dry=cli('execute',file,'--dry-run').jobs[0].editorial
  assert.equal(dry.gear[0].camera.source,'map')
  assert.equal(dry.gear[0].filmStock.id,null)
  const out=(await json(cli('execute',file).manifest)).items[0]
  assert.deepEqual(out.outputs.master.editorial.items,dry.master.items)
  assert.deepEqual(dry.master.items.map(x=>x.kind),['abstract','title','camera'])
  assert.equal(dry.master.items[1].text,'WINTER SHORE')
  await change({op:'assign',kind:'camera'})
  assert.equal((await execute(plan,{},true,{editorialMapData:map})).jobs[0].editorial.gear[0].camera.source,'exif')
  await change({op:'assign',kind:'filmStock',id:'film'})
  await change({op:'remove',id:'film'})
  assert.equal(mapEntry(map,photo).gear?.filmStock,undefined)
  await writeDocument(mapFile,'map',map)
})
test('v011 扫描日期为空、多行题跋保留空格，默认仍读 EXIF',async t=>{
  const {job,plan}=await sample(t)
  job.profile='art'
  assert.equal((await execute(plan,{},true)).jobs[0].art.date,'2026-11-12')
  job.artDate='';job.artNotes='First  line\nSecond  line'
  const {art}= (await json((await execute(plan)).manifest)).items[0].outputs.art
  assert.equal(art.date,'');assert.equal(art.notes,job.artNotes)
  assert.deepEqual(art.typesetting.lines.filter(l=>l.kind==='note').map(l=>l.text),job.artNotes.split('\n'))
})
test('v011 自动 Logo、自定义字体并发隔离、预检和后续无指定时回退',async t=>{
  const {plan,job,dir}=await sample(t)
  const {fonts:custom,logos,logo}=await makeAssets(dir)
  plan.options={style:'minimal',profile:'master',withExif:true,concurrency:2}
  plan.jobs=[{...job,id:'custom',fontDir:custom,logoDir:logos},{...job,id:'default',logo},{...job,id:'unset',logo:'none'}]
  const dry=await execute(plan,{},true)
  assert.equal(dry.jobs[0].fontSources.FFInter,path.join(custom,'Inter-Regular.ttf'))
  assert.equal(dry.jobs[0].fontSources.FFMono,fonts.FFMono)
  assert.deepEqual(dry.jobs[1].fontSources,fonts)
  const m=await json((await execute(plan)).manifest)
  assert.ok(m.items[0].outputs.master.logoRect)
  assert.ok(m.items[1].outputs.master.logoRect)
  assert.equal(m.items[2].outputs.master.logoRect,undefined)
  const hash=async i=>hashFile(m.items[i].outputs.master.path)
  assert.notEqual(await hash(0),await hash(1))
  const p=await Promise.all(plan.jobs.slice(0,2).map(j=>renderPreview(j,plan.options,{profile:'master'})))
  assert.notEqual(p[0].fontSources.FFInter,p[1].fontSources.FFInter)
  const again=await renderPreview({...job,logo},plan.options,{profile:'master'})
  assert.ok(again.dataBuffer.equals(p[1].dataBuffer))
  await fs.writeFile(path.join(custom,'Inter-Regular.ttf'),'corrupt')
  const fallback=await renderPreview({...job,fontDir:custom},plan.options,{profile:'master'})
  assert.deepEqual(fallback.fontSources,fonts)
})
test('v011 章节分流、目录标签、超宽与超长全览几何和预览',async t=>{
  const {photo,dir}=await sample(t)
  await fs.mkdir(path.join(dir,'精选'))
  await fs.copyFile(photo,path.join(dir,'精选','still.jpg'))
  const p=await makePlan(dir,{profile:'both',chapterGroups:['主片','精选'],selectedGallery:true,tagRules:[{contains:'精选',label:'SHORE'}]},undefined,true)
  assert.deepEqual(p.jobs.map(j=>j.preset),['flash_montage','gallery_card'])
  assert.ok(p.jobs.every(j=>j.resolvedTag==='SHORE'))
  for(const [width,height] of [[1800,400],[380,1600]]){
    const f=path.join(dir,'view'+width+'.png')
    await sharp({create:{width,height,channels:3,background:'#925656'}}).png().toFile(f)
    const o={wideAlsoLetterbox:true,tallAlsoLetterbox:true,profile:'video',videoScale:1,videoBase:'960x540'}
    const job={id:'p',sources:[f]}
    const wide=await renderPreview(job,o,{profile:'video'}),full=await renderPreview(job,o,{profile:'video',letterbox:true})
    assert.notEqual(wide.width/wide.height,16/9)
    assert.deepEqual([full.width,full.height],[960,540])
    const r=await execute({jobs:[job],options:o,output:path.join(dir,'out')},{},true,{letterbox:true})
    assert.deepEqual(r.jobs[0].video.rects,full.photoRects)
  }
})
