import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'

const run=promisify(execFile)
const here=fileURLToPath(new URL('.',import.meta.url))
const entry=fileURLToPath(new URL('../../cli/bin/filmframe.mjs',import.meta.url))
const offline=new URL('offline.mjs',import.meta.url).href
const json=async f=>JSON.parse(await fs.readFile(f,'utf8'))
async function cli(...args){
  const {stdout}=await run(process.execPath,['--import',offline,entry,...args,'--json'],{windowsHide:true,maxBuffer:16e6})
  return JSON.parse(stdout)
}
async function items(...args){return (await json((await cli(...args)).manifest)).items}

test('E15 独立 --profile video 与 --profile master 入口实跑，两档均含画册层',async t=>{
  const tmp=await fs.mkdtemp(path.join(here,'v12b-'))
  t.after(()=>fs.rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:120}))
  const src=path.join(tmp,'src')
  await fs.mkdir(src,{recursive:true})
  await sharp({create:{width:1200,height:800,channels:3,background:'#5d7d6e'}}).jpeg({quality:96}).toFile(path.join(src,'a.jpg'))
  const gear='<svg xmlns="http://www.w3.org/2000/svg" width="300" height="220"><rect x="20" y="40" width="260" height="160" rx="18" fill="#23272c"/></svg>'
  const abs='<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect x="10" y="40" width="580" height="120" fill="#2c92b8"/></svg>'
  await fs.mkdir(path.join(tmp,'assets'),{recursive:true})
  await sharp(Buffer.from(gear)).png().toFile(path.join(tmp,'assets','cam.png'))
  await sharp(Buffer.from(abs)).png().toFile(path.join(tmp,'assets','abs.png'))
  const map=path.join(tmp,'map.json')
  await fs.writeFile(map,JSON.stringify({schemaVersion:'1.0',sourceRoot:'./src',gearAssets:{'cam-a':{image:'assets/cam.png',models:['SMOKE CAM']}},
    photos:{'a.jpg':{gear:{camera:'cam-a'},abstract:{image:'assets/abs.png',title:'Solo Profile'}}}},null,2))
  const base=['--theme','chalk','--style','minimal','--bg','solid','--no-exif','--editorial-map',map,'--video-base','1280x720','--video-scale','1']
  const [v]=await items('render',src,'-o',path.join(tmp,'out-video'),'--profile','video',...base)
  assert.deepEqual(Object.keys(v.outputs),['video'])
  assert.equal(v.outputs.video.editorial.enabled,true)
  assert.ok(v.outputs.video.editorial.items.some(i=>i.kind==='abstract'))
  assert.ok(v.outputs.video.editorial.items.some(i=>i.kind==='title'))
  assert.ok(!v.outputs.video.editorial.items.some(i=>i.kind==='camera'),'器材默认不上画')
  const [m]=await items('render',src,'-o',path.join(tmp,'out-master'),'--profile','master',...base)
  assert.deepEqual(Object.keys(m.outputs),['master'])
  assert.equal(m.outputs.master.editorial.enabled,true)
  assert.ok(m.outputs.master.editorial.items.some(i=>i.kind==='abstract'))
  assert.deepEqual([m.outputs.master.photoRects[0].width,m.outputs.master.photoRects[0].height],[1200,800])
  for(const dir of ['out-video','out-master']){
    const files=await fs.readdir(path.join(tmp,dir))
    assert.ok(files.includes('rendered-manifest.json')&&files.includes('preview.html'))
  }
})
