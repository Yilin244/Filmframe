import {launch} from './launch.mjs'
import {makeAssets} from './assets.mjs'
import {hashFile} from '@filmframe/core'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import sharp from 'sharp'

const exe=process.argv[2]
const {app,page,dir,output,photos,dialog,errors,caps}=await launch(exe)
const folder=path.resolve('../../logs/v030',exe?'packaged':'desktop')
await fs.mkdir(folder,{recursive:true})
const snap=async name=>{
  await page.screenshot({path:path.join(folder,name+'.jpg'),type:'jpeg',quality:95})
  await page.screenshot({path:path.join(folder,name+'-screen.jpg'),type:'jpeg',quality:92,scale:'css'})
}
const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
const click=(name,root)=>button(name,root).first().click()
const toolTab=k=>page.locator('[data-tool-tab='+k+']').click()
const seg=(k,v)=>page.locator('[data-field='+k+'] [data-seg-value="'+v+'"]').click()
const segVal=k=>page.locator('[data-field='+k+'] [aria-pressed=true]').getAttribute('data-seg-value')
const sliderNum=async(k,v)=>{
  await page.locator('[data-slider-value='+k+'] button').click()
  const inp=field(k)
  await inp.fill(String(v))
  await inp.press('Enter')
}
const sliderVal=k=>page.locator('[data-slider-value='+k+']').innerText()
const field=k=>page.locator('#f-'+k)
const tab=k=>page.locator('[data-profile='+k+']').click()
const scene=k=>page.locator('[data-scene='+k+']').click()
const dryError=()=>page.locator('.stageError').count()
const ready=async()=>{
  await page.waitForFunction(()=>!document.querySelector('.stageLoading')&&document.querySelector('[data-testid=proof]')?.naturalWidth>0)
  assert.equal(await dryError(),0,await page.locator('.stage').innerText())
}
const read=async f=>JSON.parse(await fs.readFile(f))
const save=async name=>{
  const f=path.join(dir,name+'.json')
  await dialog(f)
  await page.locator('header button').filter({hasText:'保存计划'}).click()
  await page.getByText('已保存 '+name+'.json',{exact:true}).waitFor()
  return f
}
const open=async name=>{
  const el=page.locator('details[data-section="'+name+'"]')
  if(!await el.evaluate(n=>n.open))await el.locator('summary').click()
  await el.locator('summary').evaluate(n=>n.scrollIntoView({block:'start'}))
}
const run=async()=>{
  const manifest=path.join(output,'rendered-manifest.json')
  const before=await fs.stat(manifest).catch(()=>null)
  await click('导出当前')
  await page.locator('.queue.done,.queue.error').waitFor({timeout:60000})
  assert.equal(await page.locator('.queue.error').count(),0,await page.locator('.queue').innerText())
  assert.notEqual((await fs.stat(manifest)).mtimeMs,before?.mtimeMs)
  const row=(await read(manifest)).items[0]
  await click('渲染队列')
  return row
}
const ctl=(method,...args)=>page.evaluate(([method,args])=>window.filmframe[method](...args),[method,args])
const cli=(...args)=>JSON.parse(execFileSync(process.execPath,['../cli/bin/filmframe.mjs',...args,'--json'],{encoding:'utf8',windowsHide:true}))
const report={}
const pass=(name,info)=>{report[name]=info;console.log('PASS',name,JSON.stringify(info))}
try{
  assert.equal(caps.version,'0.4.0')
  const assets=await makeAssets(dir)
  const mask=path.join(dir,'遮罩 # [01]');await fs.mkdir(mask)
  const local=path.join(dir,'湖畔 # [01].jpg')
  await sharp(photos[0]).extract({left:48,top:48,width:1200,height:800}).withMetadata()
    .withExifMerge({IFD0:{Make:'Test',Model:'Studio'},IFD2:{DateTimeOriginal:'2025:04:17 08:16:00',FocalLength:'50/1',FNumber:'8/1'}}).jpeg({quality:97}).toFile(local)
  const original=await hashFile(local)
  await page.getByText('将照片拖入暗房').waitFor()
  await assert.rejects(ctl('exportMatte',{output:mask,ratio:'2.39:1',sizes:'640x360'}),/未授权/)
  await assert.rejects(ctl('inspectGearAsset',assets.camera),/未授权/)
  await click('电影遮罩')
  const modal=page.locator('dialog[open]')
  await click('2.39:1',modal)
  await dialog(mask);await click('输出目录',modal)
  await click('导出遮罩')
  await modal.locator('.matteResult').waitFor()
  const overlays=(await read(path.join(mask,'rendered-manifest.json'))).overlays
  assert.equal(overlays.length,2)
  for(const o of overlays){
    const m=await sharp(o.path).metadata()
    assert.ok(m.hasAlpha&&m.format==='png')
    const win=Math.round(o.width/2.39/2)*2
    assert.equal(o.windowHeight,win)
    const b=await sharp(o.path).extract({left:20,top:0,width:1,height:o.height}).extractChannel('alpha').raw().toBuffer()
    assert.equal(b.filter(n=>n===0).length,win)
    assert.equal(b.filter(n=>n===255).length,o.height-win)
  }
  assert.equal(await page.getByTestId('tile').count(),0)
  await snap('matte')
  await app.evaluate(({shell})=>{globalThis.opened=[];shell.openPath=async file=>{globalThis.opened.push(file);return ''}})
  await click('打开目录',modal)
  await modal.locator('.matteResult button').first().click()
  await page.waitForTimeout(100)
  assert.deepEqual(await app.evaluate(()=>globalThis.opened),[mask,overlays[0].path])
  await assert.rejects(ctl('openPath',assets.camera),/未授权/)
  await modal.getByTitle('关闭').click()
  await click('渲染队列')
  pass('5 matte',overlays.map(o=>[o.width,o.height,o.windowHeight]))
  await dialog(local);await click('选择照片');await ready()
  await dialog(output);await page.locator('.rollActions>button').click()
  for(const key of ['logo','logoDir','fontDir']){
    const job={id:'probe',sources:[local],[key]:key==='logo'?assets.logo:assets.fonts}
    await assert.rejects(ctl('dryRun',{job,profile:'master',requestId:1,plan:{output,options:{},jobs:[job]}}),/未授权/)
  }
  await toolTab('delivery')
  await seg('profile','both')
  await field('videoBase').fill('960x540')
  await sliderNum('videoScale',1)
  await seg('deliveryMode','multi')
  await ready()
  const a=await save('both-before')
  for(const v of ['video','master','art','abstract']){
    await tab(v);await ready()
    await toolTab('delivery')
    assert.equal(await segVal('deliveryMode'),'multi')
    assert.equal(await page.locator('.delivers').count(),2)
    assert.equal(await page.locator('.previewNote').count(),0)
  }
  const b=await save('both-after')
  assert.deepEqual(await read(a),await read(b))
  const both=await run()
  assert.deepEqual(Object.keys(both.outputs).sort(),['master','video'])
  pass('1 profile',{deliverProfiles:(await read(b)).jobs[0].deliverProfiles,actual:Object.keys(both.outputs)})
  await seg('deliveryMode','follow');await tab('master');await toolTab('delivery');await seg('profile','master')
  await toolTab('mount');await page.locator('[data-style=minimal]').click();await seg('theme','chalk');await seg('bg','solid')
  await open('铭牌、帧号与 EXIF')
  await field('workTitle').fill('Still Waters')
  await seg('showMeta','true')
  await toolTab('abstract')
  await open('器材与外部插画')
  await dialog(assets.ink);await click('选择透明图')
  await page.locator('.bound').waitFor()
  await click('新增器材');await dialog(assets.camera);await click('选择器材图')
  for(const [key,value] of Object.entries({id:'camera-01',label:'山野相机',models:'Test Studio, Studio'}))
    await modal.locator('[data-gear='+key+']').fill(value)
  await modal.getByText(/机身 # .* × /).waitFor()
  await click('添加器材')
  await modal.waitFor({state:'hidden'})
  await page.locator('#gear-camera').selectOption('camera-01')
  await page.locator('#gear-filmStock').selectOption('@none')
  await field('editorialGear').check()
  const map=path.join(dir,'editorial-map.json')
  await dialog(map);await click('保存映射')
  await page.getByText('已保存 editorial-map.json',{exact:true}).waitFor()
  await tab('master')
  const plan=await save('editorial-plan')
  await ready()
  await toolTab('abstract')
  await page.waitForTimeout(120)
  await snap('editorial')
  await tab('master');await ready()
  const album=await run()
  const out=album.outputs.master,items=out.editorial.items
  assert.deepEqual(items.map(i=>i.kind),['abstract','title','camera'])
  assert.equal(items[1].text,'STILL WATERS')
  assert.equal(album.editorial.gear[0].camera.id,'camera-01')
  const proofSrc=await page.getByTestId('proof').getAttribute('src')
  const proofFile=new URL(proofSrc).searchParams.get('path')
  const corner=await sharp(proofFile).extract({left:0,top:0,width:1,height:1}).raw().toBuffer()
  assert.ok(corner[0]>220&&corner[1]>220)
  const proofSize=await sharp(proofFile).metadata()
  const contrasts=[]
  for(const {rect:r} of items){
    const k=proofSize.width/out.width
    const pixels=await sharp(proofFile).extract({left:Math.floor(r.x*k),top:Math.floor(r.y*k),width:Math.round(r.width*k),height:Math.round(r.height*k)}).greyscale().raw().toBuffer()
    const contrast=255-pixels.reduce((min,v)=>Math.min(min,v),255)
    assert.ok(contrast>46)
    contrasts.push(contrast)
  }
  const dry=cli('execute',plan,'--dry-run')
  assert.deepEqual(dry.jobs[0].editorial.master.items,items)
  const independent=cli('execute',plan,'--force','-o',path.join(dir,'CLI 对照'))
  const cliOutput=(await read(independent.manifest)).items[0].outputs.master
  assert.deepEqual(cliOutput.editorial.items,items)
  const albumHash=await hashFile(out.path)
  assert.equal(await hashFile(cliOutput.path),albumHash)
  pass('2 editorial',{albumHash,parts:items.map(i=>i.kind),text:items[1].text,contrasts})
  await tab('art');await ready()
  assert.equal(await field('workTitle').inputValue(),'Still Waters')
  await field('workTitle').fill('冬日，湖岸')
  await page.locator('#hideDate').check()
  assert.ok(await field('artDate').isDisabled())
  await page.locator('#hideDate').uncheck()
  assert.equal(await field('artDate').inputValue(),'')
  await field('artDate').fill('2025.04')
  await page.locator('#hideDate').check()
  await page.locator('#hideDate').uncheck()
  assert.equal(await field('artDate').inputValue(),'2025.04')
  await page.locator('#hideDate').check()
  const notes='风停了，湖面留住了天光。\n  远岸的雪还没有融化。'
  await field('artNotes').fill(notes)
  await tab('video');await ready();await tab('master');await ready();await tab('art');await ready()
  await toolTab('delivery');assert.equal(await segVal('profile'),'art')
  await toolTab('oil')
  await snap('oil')
  const artFile=await save('art-plan')
  const saved=(await read(artFile)).jobs[0]
  assert.equal(saved.artDate,'');assert.equal(saved.artNotes,notes)
  const card=(await run()).outputs.art
  assert.equal(card.art.date,'');assert.equal(card.art.notes,notes)
  assert.deepEqual(card.art.typesetting.lines.filter(l=>l.kind==='note').map(l=>l.text),notes.split('\n'))
  assert.equal(card.photoScale,1)
  pass('3 art',{title:card.art.title,notes:card.art.notes,date:card.art.date,size:[card.width,card.height],work:card.art.workSize})
  await toolTab('delivery');await seg('profile','master')
  await toolTab('mount');await scene('gate')
  await open('铭牌、帧号与 EXIF')
  await field('withExif').check()
  await dialog(assets.logos);await page.getByTitle('自定义 Logo 目录',{exact:true}).click()
  await ready()
  const withLogo=(await run()).outputs.master
  assert.ok(withLogo.logoRect?.width>0)
  await dialog(assets.logo);await click('选择本地文件')
  await ready()
  assert.ok((await run()).outputs.master.logoRect)
  await toolTab('advanced')
  await dialog(assets.fonts);await page.getByTitle('自定义字体目录',{exact:true}).click()
  await page.locator('.fontStatus').getByText('自定义',{exact:true}).waitFor()
  assert.equal(await page.locator('.fontStatus>div').count(),6)
  await ready();await snap('fonts')
  await page.getByTitle('清空自定义字体目录').click()
  await page.locator('.fontStatus').getByText('自定义',{exact:true}).waitFor({state:'hidden'})
  pass('4 logo and fonts',{logoRect:withLogo.logoRect})
  await toolTab('delivery')
  await field('masterMaxEdge').fill('1800')
  await field('masterMaxEdge').fill('')
  await toolTab('mount');await open('铭牌、帧号与 EXIF')
  for(const key of ['frameNo','tag']){
    await field(key).fill('TEST');await field(key).fill('');await ready()
  }
  await toolTab('delivery')
  await seg('profile','both')
  await field('videoBase').fill('')
  await ready()
  const cleared=(await read(await save('defaults'))).jobs[0]
  for(const k of ['masterMaxEdge','frameNo','tag','videoBase'])assert.ok(!Object.hasOwn(cleared,k),k)
  pass('6 empty',{errors:await dryError()})
  await toolTab('abstract')
  await open('器材与外部插画')
  await page.locator('#gear-camera').selectOption('@auto')
  await ready()
  await page.locator('.evidence').filter({hasText:/EXIF/}).first().waitFor()
  await page.locator('#gear-camera').selectOption('camera-01')
  await ready()
  page.once('dialog',d=>d.accept())
  await page.getByTitle('删除器材').click()
  await page.locator('.gearRow').waitFor({state:'hidden'})
  assert.equal(await page.locator('#gear-camera').inputValue(),'@auto')
  const small=path.join(dir,'small.png')
  await sharp(assets.ink).resize(280).png().toFile(small)
  await dialog(small);await click('选择透明图')
  await page.locator('.overrideRow .warn').filter({hasText:/有效像素较少|有效尺寸不足/}).waitFor()
  await ready()
  pass('gear deletion and coverage warning',{removed:true,warning:await page.locator('.overrideRow p.warn').first().innerText()})
  assert.equal(original,await hashFile(local))
  assert.deepEqual(errors,[])
  console.log('SIX SCENARIOS PASS',dir)
  await fs.writeFile(path.join(folder,'evidence.json'),JSON.stringify({dir,report,errors},null,2))
}catch(e){
  console.log('Failure',e,errors,(await page.locator('body').innerText()).slice(-1250))
  await snap('failure')
  throw e
}finally{await app.close()}
