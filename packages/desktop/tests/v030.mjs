import {launch} from './launch.mjs'
import {hashFile} from '@filmframe/core'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import sharp from 'sharp'

const exe=process.argv[2]
const {app,page,dir,output,photos,asset,dialog,errors,caps}=await launch(exe)
const shotDir=path.resolve('../../logs/v030',exe?'packaged-v030':'screenshots')
await fs.mkdir(shotDir,{recursive:true})

const snap=async name=>page.screenshot({path:path.join(shotDir,name+'.jpg'),type:'jpeg',quality:94})
const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
const click=(name,root)=>button(name,root).first().click()
const toolTab=id=>page.locator('[data-tool-tab='+id+']').click()
const stageProf=id=>page.locator('[data-profile='+id+']').click()
const seg=(k,v)=>page.locator('[data-field='+k+'] [data-seg-value="'+v+'"]').click()
const segVal=k=>page.locator('[data-field='+k+'] [aria-pressed=true]').getAttribute('data-seg-value')
const field=k=>page.locator('#f-'+k)
const ready=async()=>{
  await page.waitForFunction(()=>!document.querySelector('.stageLoading')&&document.querySelector('[data-testid=proof]')?.naturalWidth>0)
  assert.equal(await page.locator('.stageError').count(),0,await page.locator('.stage').innerText())
}
const proofBytes=async()=>{
  const src=await page.getByTestId('proof').getAttribute('src')
  const file=new URL(src).searchParams.get('path')
  return fs.readFile(file)
}
const checkDarkroomAesthetics=async()=>{
  const audit=await page.evaluate(()=>{
    const blueRe=/\b(rgb\(\s*76\s*,\s*154\s*,\s*255\s*\)|rgb\(\s*95\s*,\s*166\s*,\s*255\s*\)|#4c9aff|#5fa6ff)\b/i
    const hits=[]
    for(const el of document.querySelectorAll('*')){
      const cs=getComputedStyle(el)
      for(const prop of ['color','backgroundColor','borderTopColor','borderRightColor','borderBottomColor','borderLeftColor','outlineColor','fill','stroke']){
        const val=cs[prop]
        if(val&&blueRe.test(val))hits.push({tag:el.tagName,cls:el.className,prop,val})
      }
    }
    return {
      blueHits:hits,
      stepCards:document.querySelectorAll('.stepCard').length,
      previewNotes:document.querySelectorAll('.previewNote').length,
      oilNotices:document.querySelectorAll('.oilNotice').length
    }
  })
  assert.deepEqual(audit.blueHits,[],'界面不得残留亮蓝 #4C9AFF: '+JSON.stringify(audit.blueHits))
  assert.equal(audit.stepCards,0,'应移除 .stepCard 卡片盒')
  assert.equal(audit.previewNotes,0,'应彻底移除 .previewNote 分裂提示条')
  assert.equal(audit.oilNotices,0,'应彻底移除 .oilNotice 提示条')
}
const checkLayout=async(w,h)=>{
  await app.evaluate(({BrowserWindow},[w,h])=>BrowserWindow.getAllWindows()[0].setSize(w,h),[w,h])
  await page.waitForTimeout(260)
  const dims=await page.evaluate(()=>({
    w:innerWidth,
    h:innerHeight,
    x:document.documentElement.scrollWidth,
    y:document.documentElement.scrollHeight,
    cols:[...document.querySelector('.work').children].map(c=>Math.round(c.getBoundingClientRect().width)),
    topH:document.querySelector('.top')?.getBoundingClientRect().height||0,
    queueH:document.querySelector('.queueBar')?.getBoundingClientRect().height||0,
    overflow:[...document.querySelectorAll('.top,.tools,.work,.roll .filters,.toolTabs,.panels,.statusbar,.queueBar')]
      .filter(n=>n.scrollWidth>n.clientWidth+1)
      .map(n=>n.className)
  }))
  assert.equal(dims.w,dims.x,'横向窗口溢出')
  assert.equal(dims.h,dims.y,'纵向窗口溢出')
  assert.equal(dims.cols.length,3)
  assert.equal(dims.cols[0],212,'左栏宽度应为 212px')
  assert.equal(dims.cols[2],308,'右栏宽度应为 308px')
  assert.ok(dims.topH<=36,`顶栏高度应 <= 36px (${dims.topH})`)
  assert.ok(dims.queueH<=32,`队列栏高度应 <= 32px (${dims.queueH})`)
  assert.deepEqual(dims.overflow,[],'存在横向溢出容器: '+dims.overflow.join(', '))
  return dims
}
const read=async f=>JSON.parse(await fs.readFile(f,'utf8'))
const runExport=async()=>{
  const manifestPath=path.join(output,'rendered-manifest.json')
  const before=await fs.stat(manifestPath).catch(()=>null)
  await click('导出当前')
  await page.locator('.queue.done,.queue.error').waitFor({timeout:90000})
  assert.equal(await page.locator('.queue.error').count(),0,await page.locator('.queue').innerText())
  assert.notEqual((await fs.stat(manifestPath)).mtimeMs,before?.mtimeMs)
  return read(manifestPath)
}

try{
  assert.equal(caps.version,'0.4.0')
  assert.equal(caps.art,'art-5.2')
  assert.equal(caps.abstract,'abstract-2.0')

  // 1. 空状态 1280x800 截屏与暗房无亮蓝/无套盒审计
  await page.getByText('将照片拖入暗房').waitFor()
  await checkLayout(1280,800)
  await checkDarkroomAesthetics()
  await snap('empty')

  // 准备真实风景图（Windows 壁纸）与第二张图
  const landSrc=path.join(process.env.WINDIR||'C:/Windows','Web/Wallpaper/ThemeC/img28.jpg')
  const hasReal=await fs.access(landSrc).then(()=>true,()=>false)
  const photo1=path.join(dir,'帕米尔雪峰 # [01].jpg')
  await (hasReal?sharp(landSrc):sharp(photos[0])).resize(1400,933,{fit:'cover'})
    .withMetadata({orientation:1})
    .withExifMerge({IFD0:{Make:'FUJIFILM',Model:'GFX100 II'},IFD2:{DateTimeOriginal:'2026:12:14 10:20:00',FocalLength:'55/1',FNumber:'8/1',ISOSpeedRatings:'80'}})
    .jpeg({quality:95}).toFile(photo1)

  await dialog(photo1);await click('选择照片');await ready()
  await dialog(output);await page.locator('.rollActions>button').click()

  // 2. 1440x900 与五分页 + 双向所见即所得联动校验 + 全套截屏
  await checkLayout(1440,900)
  await toolTab('mount')
  await page.locator('[data-tool-tab=mount][aria-selected=true]').waitFor()
  await page.locator('[data-profile=master][aria-pressed=true]').waitFor()
  await checkDarkroomAesthetics()
  await snap('mount-tab')

  // 点油画 Tab -> 舞台立即切为 art 且交付 profile 同步为 art
  await toolTab('oil')
  await page.locator('[data-tool-tab=oil][aria-selected=true]').waitFor()
  await page.locator('[data-profile=art][aria-pressed=true]').waitFor()
  await ready()
  await checkDarkroomAesthetics()
  await snap('oil-tab')

  // 点抽象画 Tab -> 舞台立即切为 abstract 且交付 profile 同步为 abstract
  await toolTab('abstract')
  await page.locator('[data-tool-tab=abstract][aria-selected=true]').waitFor()
  await page.locator('[data-profile=abstract][aria-pressed=true]').waitFor()
  await ready()
  await checkDarkroomAesthetics()
  await snap('abstract-tab')
  await snap('1440x900')

  await toolTab('delivery')
  await page.locator('[data-tool-tab=delivery][aria-selected=true]').waitFor()
  assert.equal(await segVal('profile'),'abstract')
  await checkDarkroomAesthetics()
  await snap('delivery-tab')

  await toolTab('advanced')
  await page.locator('[data-tool-tab=advanced][aria-selected=true]').waitFor()
  await checkDarkroomAesthetics()
  await snap('advanced-tab')

  // 1280x800 下切到 oil tab 检查零溢出并截屏
  await toolTab('oil');await ready()
  await checkLayout(1280,800)
  await snap('1280x800')
  await checkLayout(1440,900)

  // 舞台顶部 4 档按钮反向联动右侧 Tab 与 profile
  await stageProf('video');await ready()
  await page.locator('[data-tool-tab=mount][aria-selected=true]').waitFor()
  await toolTab('mount')
  await page.locator('[data-profile=video][aria-pressed=true]').waitFor() // 保持 video
  await toolTab('delivery');assert.equal(await segVal('profile'),'video')

  await stageProf('master');await ready()
  await page.locator('[data-tool-tab=mount][aria-selected=true]').waitFor()
  await toolTab('delivery');assert.equal(await segVal('profile'),'master')

  await stageProf('art');await ready()
  await page.locator('[data-tool-tab=oil][aria-selected=true]').waitFor()
  await stageProf('abstract');await ready()
  await page.locator('[data-tool-tab=abstract][aria-selected=true]').waitFor()

  // 3. 5 种艺术纸基（art-5.2）与装帧装饰切换与导出校验
  await toolTab('oil');await ready()
  const paperHashes=new Map()
  for(const pid of ['linen','postcard','album','cotton','xuan']){
    await page.locator('[data-art-paper='+pid+']').click()
    await page.locator('[data-art-paper='+pid+'][aria-pressed=true]').waitFor()
    await ready()
    paperHashes.set(pid,await proofBytes())
  }
  assert.ok(!paperHashes.get('linen').equals(paperHashes.get('cotton')),'冷白棉纸与老旧亚麻预览应不同')
  assert.ok(!paperHashes.get('postcard').equals(paperHashes.get('xuan')),'明信片与宣纸预览应不同')
  await page.locator('[data-art-paper=xuan]').click();await ready()
  const xuanRich=await proofBytes()
  await seg('artDecor','minimal');await ready()
  const xuanMin=await proofBytes()
  assert.ok(!xuanRich.equals(xuanMin),'典藏丰富与克制雅致装饰预览应存在差异')
  await seg('artDecor','rich');await ready()
  const xuanMan=await runExport()
  assert.equal(xuanMan.items[0].outputs.art.art.impl,'art-5.2')
  assert.equal(xuanMan.items[0].outputs.art.art.paper,'xuan')
  assert.equal(xuanMan.items[0].outputs.art.art.decor,'rich')

  // 4. 独立离线半具象画（4 流派 × 3 版式 × 还原度/密度刻尺 × 纸底）与外部透明 PNG 覆写/解除恢复
  await toolTab('abstract');await ready()
  const fidCard=page.locator('[data-step-slider=abstractFidelity]')
  await fidCard.locator('[data-step-tick="5"]').click()
  assert.equal(await fidCard.getAttribute('data-step-value'),'5')
  await fidCard.locator('[role=slider]').focus()
  await page.keyboard.press('ArrowLeft')
  assert.equal(await fidCard.getAttribute('data-step-value'),'4')

  const densCard=page.locator('[data-step-slider=abstractDensity]')
  await densCard.locator('[data-step-tick="5"]').click()
  assert.equal(await densCard.getAttribute('data-step-value'),'5')
  await densCard.locator('[role=slider]').focus()
  await page.keyboard.press('ArrowLeft')
  assert.equal(await densCard.getAttribute('data-step-value'),'4')

  const styleProofs=new Map()
  for(const sid of ['woodblock','swiss','topo','mineral']){
    await page.locator('[data-abstract-style='+sid+']').click()
    await page.locator('[data-abstract-style='+sid+'][aria-pressed=true]').waitFor()
    await ready()
    styleProofs.set(sid,await proofBytes())
  }
  assert.ok(!styleProofs.get('woodblock').equals(styleProofs.get('swiss')))
  assert.ok(!styleProofs.get('topo').equals(styleProofs.get('mineral')))

  await page.locator('[data-abstract-style=swiss]').click()
  await seg('abstractLayout','monograph')
  await seg('abstractPalette','mineral')
  await page.locator('[data-abstract-paper=warm_cotton]').click()
  await field('workTitle').fill('帕米尔冷银版心')
  await ready()
  const genMan=await runExport()
  const absOut=genMan.items[0].outputs.abstract
  assert.equal(absOut.abstract.impl,'abstract-2.0')
  assert.equal(absOut.abstract.source,'generated')
  assert.equal(absOut.abstract.style,'swiss')
  assert.equal(absOut.abstract.layout,'monograph')
  assert.equal(absOut.abstract.density,4)
  assert.equal(absOut.abstract.fidelity,4)
  assert.equal(absOut.abstract.paletteMode,'mineral')
  assert.equal(absOut.abstract.paper,'warm_cotton')
  assert.equal(absOut.photoScale,1)

  // 展开器材与外部插画区块，绑定外部透明 PNG 自动覆写，再解除恢复自动生成
  const assetDetails=page.locator('details[data-section="器材与外部插画"]')
  if(!await assetDetails.evaluate(n=>n.open))await assetDetails.locator('summary').click()
  await dialog(asset);await click('选择透明图')
  await page.locator('.binding').waitFor();await ready()
  const extMan=await runExport()
  assert.equal(extMan.items[0].outputs.abstract.abstract.source,'external')

  await click('解除恢复自动')
  await page.locator('.binding').waitFor({state:'hidden'});await ready()
  const recMan=await runExport()
  assert.equal(recMan.items[0].outputs.abstract.abstract.source,'generated')

  const mapFile=path.join(dir,'v030-map.json')
  await dialog(mapFile);await click('保存映射')
  await page.getByText('已保存 v030-map.json',{exact:true}).waitFor()

  // 5. 多档组合导出（deliverProfiles）自由预览不破坏 + 保存计划与 CLI SHA-256 逐字节一致
  await toolTab('delivery')
  await seg('deliveryMode','multi')
  // 当前单档是 abstract，开启多档初始为 ['abstract']；加选 master 和 art
  await page.locator('[data-deliver-profile=master]').click()
  await page.locator('[data-deliver-profile=art]').click()
  assert.equal(await page.locator('.delivers').count(),3)
  await stageProf('video');await ready()
  await toolTab('oil');await ready()
  await toolTab('abstract');await ready()
  await toolTab('delivery')
  assert.equal(await segVal('deliveryMode'),'multi')
  assert.equal(await page.locator('.delivers').count(),3)

  const planFile=path.join(dir,'v030-plan.json')
  await dialog(planFile)
  await page.locator('header button').filter({hasText:'保存计划'}).click()
  await page.getByText('已保存 v030-plan.json',{exact:true}).waitFor()
  const savedPlan=await read(planFile)
  assert.deepEqual(savedPlan.jobs[0].deliverProfiles,['master','art','abstract'])
  assert.equal(savedPlan.jobs[0].artPaper,'xuan')
  assert.equal(savedPlan.jobs[0].artDecor,'rich')
  assert.equal(savedPlan.jobs[0].abstractStyle,'swiss')
  assert.equal(savedPlan.jobs[0].abstractLayout,'monograph')
  assert.equal(savedPlan.jobs[0].abstractFidelity,4)

  const multiMan=await runExport()
  const deskOuts=multiMan.items[0].outputs
  assert.deepEqual(Object.keys(deskOuts).sort(),['abstract','art','master'])

  const cliOut=path.join(dir,'cli-v030-out')
  const cliRes=JSON.parse(execFileSync(process.execPath,['../cli/bin/filmframe.mjs','execute',planFile,'--force','-o',cliOut,'--json'],{encoding:'utf8',windowsHide:true}))
  const cliOuts=(await read(cliRes.manifest)).items[0].outputs
  for(const prof of ['master','art','abstract']){
    assert.equal(await hashFile(deskOuts[prof].path),await hashFile(cliOuts[prof].path),`桌面与 CLI ${prof} 输出 SHA-256 必须逐字节一致`)
  }

  // 6. 跨页任务保护：禁用油画/抽象舞台按钮，切到 oil/abstract Tab 友好看板提示无报错
  await dialog(photos[1]);await click('导入照片');await ready()
  const tiles=page.getByTestId('tile')
  await tiles.nth(0).click();await tiles.nth(1).click({modifiers:['Control']})
  await click('合并为跨页');await ready()
  assert.ok(await page.locator('[data-profile=art]').isDisabled())
  assert.ok(await page.locator('[data-profile=abstract]').isDisabled())
  await toolTab('oil');await page.locator('.singleOnlyHint').waitFor()
  await toolTab('abstract');await page.locator('.singleOnlyHint').waitFor()
  await checkDarkroomAesthetics()

  assert.deepEqual(errors,[],'存在控制台报错: '+errors.join('; '))
  console.log('V030_E2E_PASS',exe?'packaged':'dev',{
    version:caps.version,
    art:caps.art,
    abstract:caps.abstract,
    multiDeliver:Object.keys(deskOuts).sort(),
    xuanSha:await hashFile(deskOuts.art.path),
    abstractSha:await hashFile(deskOuts.abstract.path)
  })
}catch(e){
  console.error('V030_E2E_FAIL',e,errors)
  await snap('v030-failure').catch(()=>{})
  throw e
}finally{
  await app.close()
}
