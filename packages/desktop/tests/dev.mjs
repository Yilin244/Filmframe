import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import path from 'node:path'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {createServer} from 'node:net'
const server=createServer()
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const port=server.address().port
await new Promise(resolve=>server.close(resolve))
const proc=spawn(process.execPath,[path.resolve('../../node_modules/electron-vite/bin/electron-vite.js'),'dev','--remoteDebuggingPort',String(port)],{windowsHide:true})
let log=''
for(const stream of [proc.stdout,proc.stderr])stream.on('data',b=>{log+=b;process.stdout.write(b)})
const errors=[]
let browser,page
try{
  for(let i=0;i<100&&!browser&&proc.exitCode===null;i++){
    await delay(200)
    try{if((await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json())).length)browser=await chromium.connectOverCDP('http://127.0.0.1:'+port)}catch{}
  }
  assert.ok(browser,'无法连接开发窗口')
  page=browser.contexts()[0].pages()[0]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.waitForURL(/^http:/,{waitUntil:'load',timeout:15000})
  await page.waitForFunction(()=>window.filmframe&&document.getElementById('root')?.children.length,null,{timeout:12000})
  await page.getByRole('button',{name:'选择照片',exact:true}).waitFor()
  const caps=await page.evaluate(()=>window.filmframe.getCapabilities())
  console.log('Development window',page.url(),caps.version,caps.native,caps.thread)
  assert.ok(caps.thread>0&&caps.native.canvas>0)
  await delay(700)
  assert.deepEqual(errors,[])
  assert.ok(!log.includes('DEV_CONSOLE_ERROR'))
  console.log('DevTools errors',errors.length)
}finally{
  console.log('console',errors)
  await page?.close().catch(()=>{})
  await browser?.close().catch(()=>{})
  if(proc.exitCode===null)await Promise.race([new Promise(r=>proc.once('exit',r)),delay(4500)])
  if(proc.exitCode===null)proc.kill()
}
