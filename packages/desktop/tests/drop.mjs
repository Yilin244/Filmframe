import {launch} from './launch.mjs'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs/promises'
const {app,page,photos,source,asset,dir,dialog,errors}=await launch(process.argv[2])
try{
 const cdp=await page.context().newCDPSession(page)
 async function drag(locator,files){
  const r=await locator.boundingBox(),data={items:[],files,dragOperationsMask:1}
  assert.ok(r)
  for(const type of ['dragEnter','dragOver','drop'])await cdp.send('Input.dispatchDragEvent',{type,x:r.x+r.width/2,y:r.y+r.height/2,data})
 }
 const button=name=>page.getByRole('button',{name,exact:true}).first()
 const click=name=>button(name).click()
 await page.locator('.empty').waitFor()
 await drag(page.locator('.empty'),[source])
 await page.getByTestId('tile').nth(3).waitFor({timeout:5500})
 await page.getByTestId('proof').waitFor()
 const proof=page.getByTestId('proof')
 const first=await proof.getAttribute('src')
 for(const k of ['floating_mat','museum_mat','editorial_frame','cinema_gate','minimal'])
   await page.locator('[data-style='+k+']').click()
 await page.locator('[data-field=theme] [data-seg-value=chalk]').click()
 await page.locator('.stageLoading').waitFor({state:'hidden'})
 assert.notEqual(first,await proof.getAttribute('src'))
 await page.locator('[data-tool-tab=abstract]').click()
 await page.locator('details[data-section="器材与外部插画"] summary').click()
 await page.locator('.overrideRow').scrollIntoViewIfNeeded()
 await drag(page.locator('.overrideRow'),[asset])
 await page.locator('.binding').waitFor({timeout:5500})
 const map=path.join(dir,'画册 # [01].json')
 await dialog(map);await click('保存映射')
 await page.getByText('已保存 画册 # [01].json').waitFor()
 await click('解除恢复自动')
 await page.locator('.binding').waitFor({state:'hidden'})
 await click('导入映射')
 await page.locator('.binding').waitFor()
 assert.ok(JSON.parse(await fs.readFile(map,'utf8')).photos[path.basename(photos[0])].abstract.sourceSha256)
 await click('油画');await click('原图标注')
 await page.locator('.subject').waitFor()
 await page.waitForTimeout(200)
 const rect=await page.locator('.subject').boundingBox()
 const pos=(x,y)=>page.mouse.move(rect.x+x*rect.width,rect.y+y*rect.height)
 for(const [i,name] of ['细节保护','水光','天空','雪面','树枝'].entries()){
   await click(name);await pos(.05+i*.19,.2);await page.mouse.down();await pos(.16+i*.19,.4);await page.mouse.up()
 }
 assert.equal(await page.locator('[data-guide]').count(),5)
 await pos(.1,.3);await page.mouse.down();await pos(.2,.6);await page.mouse.up()
 assert.ok(parseFloat(await page.locator('[data-guide="0"]').evaluate(n=>n.style.top))>45)
 await click('吸管');await pos(.32,.4);await page.mouse.down();await page.mouse.up()
 await page.locator('.cross').waitFor();await click('恢复自动取色')
 await page.locator('.cross').waitFor({state:'hidden'})
 await click('成品预览')
 await page.locator('.stageLoading').waitFor({state:'hidden'})
 await click('100%')
 await page.mouse.move(620,415);await page.mouse.wheel(0,-130);await page.waitForTimeout(180)
 await page.keyboard.down('Space');await page.mouse.down();await page.mouse.move(640,450);await page.mouse.up();await page.keyboard.up('Space')
 const transform=await page.locator('.print').evaluate(n=>n.style.transform)
 assert.match(transform,/20px, 35px/)
 await click('适合')
 await click('重置')
 await page.locator('[data-tool-tab=delivery]').click()
 assert.equal(await page.locator('[data-field=profile] [aria-pressed=true]').getAttribute('data-seg-value'),'master')
 assert.deepEqual(errors,[])
 console.log('DROP PASS · folder + PNG, five styles, map reimport, all brushes, move, picker reset, zoom/pan, per-job reset',dir)
}catch(e){
 console.log(errors,(await page.locator('body').innerText()).slice(-700))
 throw e
}finally{await app.close()}
