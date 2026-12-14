import {execute,hashFile,version} from '../packages/core/src/index.mjs'
import {makeAssets} from '../packages/desktop/tests/assets.mjs'
import fs from 'node:fs/promises'
import sharp from 'sharp'
import path from 'node:path'
import assert from 'node:assert/strict'
const dir=path.resolve('tmp/legacy-reference')
const {ink,camera}=await makeAssets(dir)
const photo=path.join(dir,'lake.jpg')
await fs.mkdir('logs/v011',{recursive:true})
await sharp(path.join(process.env.WINDIR,'Web/Wallpaper/ThemeC/img28.jpg')).resize(1620,1080).jpeg().toFile(photo)
const editorialMapData={schemaVersion:'1.0',sourceRoot:dir,gearAssets:{model:{image:camera}},photos:{'lake.jpg':{gear:{camera:'model'},abstract:{image:ink,sourceSha256:await hashFile(photo)}}}}
const plan={output:path.join(dir,version),options:{profile:'art',theme:'chalk',style:'minimal',showMeta:'true',editorialGear:true},jobs:[{id:'A1',sources:[photo],workTitle:'Winter Light',artNotes:'The quiet shore',artAccent:[.34,.45]}]}
const result=await execute(plan,{force:true},false,{editorialMapData})
const {master,art}=JSON.parse(await fs.readFile(result.manifest)).items[0].outputs
const hashes={source:await hashFile(photo),master:await hashFile(master.path),art:await hashFile(art.path),seed:art.art.seed,workSize:art.art.workSize,gear:master.editorial.items.map(i=>i.kind)}
console.log(version,hashes)
await fs.writeFile('logs/v011/pixels-'+version+'.json',JSON.stringify(hashes,null,2))
assert.deepEqual(hashes,JSON.parse(await fs.readFile(new URL('./pixels-0.1.0.json',import.meta.url))))
