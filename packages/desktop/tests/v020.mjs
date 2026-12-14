import {launch} from './launch.mjs'
import {hashFile} from '@filmframe/core'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import sharp from 'sharp'

const exe=process.argv[2]
const {app,page,dir,output,dialog,errors}=await launch(exe)
const shotDir=path.resolve('../../logs/v030/v020-compat')
await fs.mkdir(shotDir,{recursive:true})

const snap=async name=>page.screenshot({path:path.join(shotDir,name+'.jpg'),type:'jpeg',quality:92})
const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
const click=(name,root)=>button(name,root).first().click()
const toolTab=id=>page.locator('[data-tool-tab='+id+']').click()
const ready=async()=>{
  await page.waitForFunction(()=>!document.querySelector('.stageLoading')&&document.querySelector('[data-testid=proof]')?.naturalWidth>0)
  assert.equal(await page.locator('.stageError').count(),0,await page.locator('.stage').innerText())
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
  assert.deepEqual(dims.cols.length,3)
  assert.equal(dims.cols[0],212,'左栏宽度应为 212px')
  assert.equal(dims.cols[2],308,'右栏宽度应为 308px')
  assert.ok(dims.topH<=38,`顶栏高度应紧凑 (${dims.topH})`)
  assert.ok(dims.queueH<=34,`队列栏高度应紧凑 (${dims.queueH})`)
  assert.deepEqual(dims.overflow,[],'存在横向溢出容器: '+dims.overflow.join(', '))
  return dims
}

const proofBytes=async()=>{
  const src=await page.getByTestId('proof').getAttribute('src')
  const file=new URL(src).searchParams.get('path')
  return fs.readFile(file)
}

try{
  // 1. 空状态 1280x800 截屏与零溢出检查
  await page.getByText('将照片拖入暗房').waitFor()
  await checkLayout(1280,800)
  await snap('empty')

  // 2. 生成含清晰左右连绵山脉与底边蜿蜒蓝河的高对比风景测试图
  const alpine=path.join(dir,'alpine-v020 # [01].jpg')
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2c679e"/><stop offset="100%" stop-color="#add1ea"/></linearGradient>
    </defs>
    <rect width="1200" height="500" fill="url(#sky)"/>
    <path d="M0 320 L180 185 L430 430 L590 475 L760 400 L1020 215 L1200 310 L1200 540 L0 540 Z" fill="#414854"/>
    <path d="M120 230 L180 185 L270 275 L210 290 Z" fill="#eef4f9"/>
    <path d="M960 265 L1020 215 L1115 280 L1030 295 Z" fill="#eef4f9"/>
    <rect y="500" width="1200" height="400" fill="#7c873e"/>
    <path d="M0 440 Q300 480 600 495 Q900 475 1200 445 L1200 535 L0 535 Z" fill="#2c532d"/>
    <path d="M620 515 C740 570 670 660 520 735 C370 810 420 865 390 900" fill="none" stroke="#1e80b4" stroke-width="58" stroke-linecap="round"/>
    <path d="M620 515 C740 570 670 660 520 735 C370 810 420 865 390 900" fill="none" stroke="#7fd0ef" stroke-width="18" stroke-linecap="round"/>
  </svg>`
  await sharp(Buffer.from(svg)).withMetadata({orientation:1})
    .withExifMerge({IFD0:{Make:'Test',Model:'Studio'},IFD2:{DateTimeOriginal:'2026:12:14 10:20:00',FocalLength:'50/1',FNumber:'8/1'}})
    .jpeg({quality:95}).toFile(alpine)

  await dialog(alpine);await click('选择照片');await ready()
  await dialog(output);await page.locator('.rollActions>button').click()

  // 3. 五分页截图（mount -> oil collapsed -> oil expanded -> editorial -> delivery -> advanced）
  await toolTab('mount')
  await page.locator('[data-tool-tab=mount][aria-selected=true]').waitFor()
  await snap('mount-tab')

  // 点击舞台「油画」按钮验证智能联动切至右侧 oil Tab
  await page.locator('[data-profile=art]').click()
  await page.locator('[data-tool-tab=oil][aria-selected=true]').waitFor()
  await ready()
  await snap('oil-tab-collapsed')

  // 展开「笔触微调」检查随主档联动状态
  const tweakSummary=page.locator('details.tweakBlock summary')
  await tweakSummary.click()
  await page.locator('[data-slider=artBrushScale]').waitFor()
  await page.waitForTimeout(180)
  assert.equal(await page.locator('.tweakBadge').innerText(),'随主档')
  assert.equal(await page.locator('[data-slider-value=artBrushScale]').innerText(),'1.05×')
  assert.equal(await page.locator('[data-slider-value=artAbstraction]').innerText(),'42')
  assert.equal(await page.locator('[data-slider-value=artImpasto]').innerText(),'60')
  assert.equal(await page.locator('[data-slider-value=artChroma]').innerText(),'54')
  await snap('oil-tab-expanded')

  for(const tab of ['abstract','delivery','advanced']){
    await toolTab(tab)
    await page.locator('[data-tool-tab='+tab+'][aria-selected=true]').waitFor()
    await snap(tab+'-tab')
  }

  // 4. 1280x800 与 1440x900 完整布局防溢出核验与截图
  await toolTab('oil')
  await checkLayout(1280,800)
  await snap('1280x800')
  await checkLayout(1440,900)
  await snap('1440x900')

  // 5. SteppedIntensitySlider 完整交互（点击刻度、键盘、指针拖拽、重置 + 预览差异验证）
  const styleCard=page.locator('[data-step-slider=artStyle]')
  const styleSlider=styleCard.locator('[role=slider]')
  await styleCard.locator('[data-step-tick="1"]').click()
  assert.equal(await styleCard.getAttribute('data-step-value'),'1')
  assert.ok((await styleCard.locator('.stepCurrent').innerText()).includes('写实罩染'))
  assert.equal(await page.locator('[data-slider-value=artBrushScale]').innerText(),'0.74×')
  await ready()
  const bytesStyle1=await proofBytes()

  // 指针拖拽轨道到最右 (5)
  const sBox=await styleSlider.boundingBox()
  await page.mouse.move(sBox.x+6,sBox.y+sBox.height/2)
  await page.mouse.down()
  await page.mouse.move(sBox.x+sBox.width-4,sBox.y+sBox.height/2,{steps:8})
  await page.mouse.up()
  assert.equal(await styleCard.getAttribute('data-step-value'),'5')
  assert.ok((await styleCard.locator('.stepCurrent').innerText()).includes('大刀写意'))
  assert.equal(await page.locator('[data-slider-value=artBrushScale]').innerText(),'1.88×')
  await ready()
  const bytesStyle5=await proofBytes()
  assert.ok(!bytesStyle1.equals(bytesStyle5),'1 档与 5 档预览图必须存在明显差异')

  // 键盘 ArrowLeft / Home / End + 重置
  await styleSlider.focus()
  await page.keyboard.press('ArrowLeft')
  assert.equal(await styleCard.getAttribute('data-step-value'),'4')
  assert.ok((await styleCard.locator('.stepCurrent').innerText()).includes('印象奔放'))
  await page.keyboard.press('Home')
  assert.equal(await styleCard.getAttribute('data-step-value'),'1')
  await page.keyboard.press('End')
  assert.equal(await styleCard.getAttribute('data-step-value'),'5')
  await styleCard.getByRole('button',{name:'重置艺术涂抹强度'}).click()
  assert.equal(await styleCard.getAttribute('data-step-value'),'3')
  assert.ok((await styleCard.locator('.stepCurrent').innerText()).includes('经典厚涂'))

  // artExtend 主控滑块：0 -> 拖拽至 4 -> 键盘 ArrowLeft -> 重置
  const extCard=page.locator('[data-step-slider=artExtend]')
  const extSlider=extCard.locator('[role=slider]')
  await extCard.locator('[data-step-tick="0"]').click()
  assert.equal(await extCard.getAttribute('data-step-value'),'0')
  assert.ok((await extCard.locator('.stepCurrent').innerText()).includes('收束框内'))
  await ready()
  const bytesExt0=await proofBytes()

  const eBox=await extSlider.boundingBox()
  await page.mouse.move(eBox.x+6,eBox.y+eBox.height/2)
  await page.mouse.down()
  await page.mouse.move(eBox.x+eBox.width-4,eBox.y+eBox.height/2,{steps:8})
  await page.mouse.up()
  assert.equal(await extCard.getAttribute('data-step-value'),'4')
  assert.ok((await extCard.locator('.stepCurrent').innerText()).includes('破界漫游'))
  await ready()
  const bytesExt4=await proofBytes()
  assert.ok(!bytesExt0.equals(bytesExt4),'0 档与 4 档延展预览图必须存在差异')

  await extSlider.focus()
  await page.keyboard.press('ArrowLeft')
  assert.equal(await extCard.getAttribute('data-step-value'),'3')
  await extCard.getByRole('button',{name:'重置景物延展程度'}).click()
  assert.equal(await extCard.getAttribute('data-step-value'),'2')

  // 6. DarkroomSlider 连续微调交互（拖动、双击复位、单击手输、清空 4 项联动）
  const brushTrack=page.locator('[data-slider=artBrushScale] [role=slider]')
  const bBox=await brushTrack.boundingBox()
  await page.mouse.move(bBox.x+bBox.width*0.4,bBox.y+bBox.height/2)
  await page.mouse.down()
  await page.mouse.move(bBox.x+bBox.width*0.9,bBox.y+bBox.height/2,{steps:5})
  await page.mouse.up()
  assert.equal(await page.locator('.tweakBadge').innerText(),'已微调')

  // 单击数值原地手输
  await page.locator('[data-slider-value=artAbstraction] button').click()
  await page.locator('#f-artAbstraction').fill('88')
  await page.locator('#f-artAbstraction').press('Enter')
  assert.equal(await page.locator('[data-slider-value=artAbstraction]').innerText(),'88')

  // 双击标签复位单项，再一键清空所有微调
  await page.locator('[data-slider=artBrushScale] .dkLabel').dblclick()
  assert.equal(await page.locator('[data-slider-value=artBrushScale]').innerText(),'1.05×')
  await page.getByRole('button',{name:'恢复主档联动'}).click()
  assert.equal(await page.locator('.tweakBadge').innerText(),'随主档')
  assert.equal(await page.locator('[data-slider-value=artAbstraction]').innerText(),'42')

  // 7. 舞台底栏缩放滑块与 100%/适合 联动
  await click('100%')
  assert.equal(await page.locator('[data-slider-value=stageZoom]').innerText(),'100%')
  const w100=await page.locator('.print').evaluate(n=>parseFloat(n.style.width))
  const zBox=await page.locator('[data-slider=stageZoom] [role=slider]').boundingBox()
  await page.mouse.click(zBox.x+zBox.width*0.88,zBox.y+zBox.height/2)
  const wZoomed=await page.locator('.print').evaluate(n=>parseFloat(n.style.width))
  assert.ok(wZoomed>w100,'拖动舞台缩放滑块应放大画布')
  await click('适合')

  // 8. 场景与双向模式切页校验（raw/gate + mount/abstract/oil）
  await toolTab('mount')
  await page.locator('[data-scene=raw]').click()
  assert.ok(await page.locator('#f-rawBorder').isChecked())
  await page.locator('[data-scene=gate]').click()
  assert.ok(!await page.locator('#f-rawBorder').isChecked())
  await toolTab('abstract')
  await page.locator('[data-profile=abstract][aria-pressed=true]').waitFor()
  await toolTab('oil')
  await page.locator('[data-profile=art][aria-pressed=true]').waitFor()

  // 9. 设定新参数、正式导出并与 CLI 独立复跑像素逐字节一致性校验
  await styleCard.locator('[data-step-tick="5"]').click()
  await extCard.locator('[data-step-tick="4"]').click()
  if(!await page.locator('details.tweakBlock').evaluate(n=>n.open))await tweakSummary.click()
  await page.locator('[data-slider-value=artBrushScale] button').click()
  await page.locator('#f-artBrushScale').fill('1.75')
  await page.locator('#f-artBrushScale').press('Enter')
  await page.locator('[data-slider-value=artImpasto] button').click()
  await page.locator('#f-artImpasto').fill('85')
  await page.locator('#f-artImpasto').press('Enter')
  await ready()

  await click('导出当前')
  await page.locator('.queue.done').waitFor({timeout:90000})
  const deskManifest=JSON.parse(await fs.readFile(path.join(output,'rendered-manifest.json'),'utf8'))
  const deskArt=deskManifest.items[0].outputs.art
  assert.equal(deskArt.art.impl,'art-5.2')
  assert.equal(deskArt.art.style,5)
  assert.equal(deskArt.art.extend,4)
  assert.equal(deskArt.art.recipe.brushScale,1.75)
  assert.equal(deskArt.art.recipe.impasto,85)
  assert.ok(deskArt.art.extensions.some(e=>e.kind==='mountain_ridge'),'应检测到左右山脉延展')
  assert.ok(deskArt.art.extensions.some(e=>e.kind==='river'),'应检测到蜿蜒河流延展')

  const planFile=path.join(dir,'v020-plan.json')
  await dialog(planFile)
  await page.locator('header button').filter({hasText:'保存计划'}).click()
  await page.getByText('已保存 v020-plan.json',{exact:true}).waitFor()
  const savedPlan=JSON.parse(await fs.readFile(planFile,'utf8'))
  assert.equal(savedPlan.jobs[0].artStyle,5)
  assert.equal(savedPlan.jobs[0].artExtend,4)
  assert.equal(savedPlan.jobs[0].artBrushScale,1.75)
  assert.equal(savedPlan.jobs[0].artImpasto,85)

  const cliOut=path.join(dir,'cli-v020-out')
  const cliRes=JSON.parse(execFileSync(process.execPath,['../cli/bin/filmframe.mjs','execute',planFile,'--force','-o',cliOut,'--json'],{encoding:'utf8',windowsHide:true}))
  const cliManifest=JSON.parse(await fs.readFile(cliRes.manifest,'utf8'))
  const cliArt=cliManifest.items[0].outputs.art
  assert.equal(await hashFile(deskArt.path),await hashFile(cliArt.path),'桌面导出与 CLI 独立执行艺术卡 JPEG SHA-256 必须逐字节一致')
  assert.deepEqual(deskArt.art.extensions,cliArt.art.extensions)

  assert.deepEqual(errors,[],'存在控制台报错: '+errors.join('; '))
  console.log('V020_E2E_PASS',exe?'packaged':'dev',{
    style:deskArt.art.style,
    extend:deskArt.art.extend,
    recipe:deskArt.art.recipe,
    extensionsCount:deskArt.art.extensions.length,
    sha256:await hashFile(deskArt.path)
  })
}catch(e){
  console.error('V020_E2E_FAIL',e,errors)
  await snap('v020-failure').catch(()=>{})
  throw e
}finally{
  await app.close()
}
