import {createHash} from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const root=path.resolve('release/win-unpacked')
const exe=path.join(root,'FilmFrame Studio.exe')
const resources=path.join(root,'resources')
const unpacked=path.join(resources,'app.asar.unpacked')
const sha=async f=>createHash('sha256').update(await fs.readFile(f)).digest('hex')
const checks={}
async function check(name,source){
 const dest=path.join(unpacked,name)
 const hash=await sha(dest)
 assert.equal(hash,await sha(path.resolve('../..',source||name)),name)
 checks[name]={bytes:(await fs.stat(dest)).size,sha256:hash}
}
for(const f of ['@img/sharp-win32-x64/lib/sharp-win32-x64.node','@img/sharp-win32-x64/lib/libvips-42.dll',
  '@img/sharp-win32-x64/lib/libvips-cpp-8.17.3.dll','@napi-rs/canvas-win32-x64-msvc/skia.win32-x64-msvc.node',
  'sharp/lib/index.js','@napi-rs/canvas/index.js'])await check('node_modules/'+f)
for(const f of await fs.readdir('../../assets/fonts'))await check('out/assets/fonts/'+f,'assets/fonts/'+f)
for(const f of await fs.readdir('../core/src',{recursive:true}))if(f.endsWith('.mjs'))await check('node_modules/@filmframe/core/src/'+f,'packages/core/src/'+f)
await check('out/main/render-worker.mjs','packages/desktop/src/main/render-worker.mjs')
await fs.mkdir('../../logs/v030',{recursive:true})
const report={exe:await sha(exe),asar:await sha(path.join(resources,'app.asar')),checks}
await fs.writeFile('../../logs/v030/unpacked.json',JSON.stringify(report,null,2))
console.log('verified',Object.keys(checks).length,'files, exe',report.exe,'asar',report.asar)
execFileSync(process.execPath,['tests/ipc.mjs',exe],{stdio:'inherit',windowsHide:true,timeout:120000})
