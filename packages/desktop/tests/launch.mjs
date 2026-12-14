import {_electron as electron} from 'playwright-core'
import path from 'node:path'
import sharp from 'sharp'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
export async function launch(exe){
  const root=path.resolve('../../tmp')
  await fs.mkdir(root,{recursive:true})
  const dir=await fs.mkdtemp(path.join(root,'暗房 # [01] 100% -'))
  const output=path.join(dir,'成品 # [01]')
  const source=path.join(dir,'原片')
  await fs.mkdir(source);await fs.mkdir(output)
  const photos=[]
  for(const [n,w,h] of [[1,1200,800],[2,660,900],[3,730,940],[4,810,1000]]){
    const p=path.join(source,'山水 # ['+n+'] %.jpg')
    const local=path.join(process.env.WINDIR||'.','Web/Wallpaper/ThemeC/img'+(27+n)+'.jpg')
    const raw=(await fs.access(local).then(()=>true,()=>false))?sharp(local):sharp({create:{width:w,height:h,channels:3,background:'#7897b2'}})
    const frame=n===1?48:0
    await raw.resize(w,h).extend({top:frame,right:frame,bottom:frame,left:frame,background:'#090909'}).withMetadata().withExifMerge({IFD0:{Make:'Test',Model:'Studio'},IFD2:{FocalLength:'50/1',FNumber:'8/1'}}).jpeg().toFile(p)
    photos.push(p)
  }
  await fs.writeFile(path.join(source,'相机.raf'),'')
  await fs.writeFile(path.join(source,'手机.heic'),'')
  const asset=path.join(dir,'透明 # [01].png')
  await sharp(Buffer.from('<svg width="1400" height="500" xmlns="http://www.w3.org/2000/svg"><path d="M20 440L450 120L660 270L1080 40L1380 440Z" fill="#7592a1"/></svg>')).png().toFile(asset)
  const args=['--user-data-dir='+path.join(dir,'userdata')]
  if(!exe)args.unshift('.')
  const app=await electron.launch({executablePath:exe||undefined,args,timeout:30000})
  const errors=[]
  app.on('console',m=>{if(m.type()==='error'&&!/DevTools/.test(m.text()))errors.push(m.text())})
  const page=await app.firstWindow({timeout:45000}).catch(async error=>{
    console.error('Startup failure',errors)
    await app.close().catch(()=>{})
    throw error
  })
  await app.evaluate(({dialog})=>{dialog.showMessageBoxSync=()=>1})
  page.setDefaultTimeout(15000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error'&&!/403|ERR_FAILED|ERR_ACCESS_DENIED/.test(m.text()))errors.push(m.text())})
  await page.waitForLoadState('load')
  await page.waitForFunction(()=>window.filmframe!==undefined)
  const dialog=async(...p)=>app.evaluate(({dialog},paths)=>{
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:paths})
    dialog.showSaveDialog=async()=>({canceled:false,filePath:paths[0]})
  },p)
  const caps=await page.evaluate(()=>window.filmframe.getCapabilities())
  if(exe){
    assert.ok(await app.evaluate(({app})=>app.isPackaged))
    assert.ok(Object.values(caps.fonts).every(f=>f.includes('app.asar.unpacked')),'未使用解包字体 '+JSON.stringify(caps.fonts))
  }
  assert.equal(caps.art,'art-5.1');assert.equal(caps.abstract,'abstract-1.0');assert.equal(caps.editorial,'editorial-2.0');assert.ok(caps.native.canvas&&caps.native.sharp)
  assert.equal(Object.keys(caps.fonts).length,6)
  console.log('Window',await page.title(),caps.version,caps.native,caps.thread,Object.values(caps.fonts)[0])
  const prefs=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences())
  assert.ok(prefs.sandbox&&prefs.contextIsolation&&prefs.webSecurity&&!prefs.nodeIntegration)
  assert.equal(await page.evaluate(()=>typeof window.require),'undefined')
  return {app,page,dir,source,output,photos,asset,dialog,errors,caps}
}
