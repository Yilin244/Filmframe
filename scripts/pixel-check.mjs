import {execute,hashFile,version} from '../packages/core/src/index.mjs'
import {makeAssets} from '../packages/desktop/tests/assets.mjs'
import fs from 'node:fs/promises'
import sharp from 'sharp'
import path from 'node:path'
import assert from 'node:assert/strict'
const dir=path.resolve('tmp/legacy-reference')
const {ink,camera}=await makeAssets(dir)
const photo=path.join(dir,'lake.jpg')
await fs.mkdir('logs/v030',{recursive:true})
await sharp(path.join(process.env.WINDIR,'Web/Wallpaper/ThemeC/img28.jpg')).resize(1620,1080).jpeg().toFile(photo)
const editorialMapData={schemaVersion:'1.0',sourceRoot:dir,gearAssets:{model:{image:camera}},photos:{'lake.jpg':{gear:{camera:'model'},abstract:{image:ink,sourceSha256:await hashFile(photo)}}}}
const plan={output:path.join(dir,version),options:{profile:'art',theme:'chalk',style:'minimal',showMeta:'true',editorialGear:true},jobs:[{id:'A1',sources:[photo],workTitle:'Winter Light',artNotes:'The quiet shore',artAccent:[.34,.45]}]}
const result=await execute(plan,{force:true},false,{editorialMapData})
const {master,art}=JSON.parse(await fs.readFile(result.manifest)).items[0].outputs
const again=await execute(plan,{force:true},false,{editorialMapData})
const artAgain=JSON.parse(await fs.readFile(again.manifest)).items[0].outputs.art

const absPlan={output:path.join(dir,version+'-abs'),options:{profile:'abstract',abstractStyle:'woodblock',abstractLayout:'asymmetric',abstractDensity:3,abstractPalette:'faithful',abstractPaper:'chalk'},jobs:[{id:'AB1',sources:[photo],workTitle:'Winter Light'}]}
const abs1=JSON.parse(await fs.readFile((await execute(absPlan,{force:true})).manifest)).items[0].outputs.abstract
const abs2=JSON.parse(await fs.readFile((await execute(absPlan,{force:true})).manifest)).items[0].outputs.abstract

const hashes={
  source:await hashFile(photo),
  master:await hashFile(master.path),
  art:await hashFile(art.path),
  artImpl:art.art.impl,
  artPaper:art.art.paper,
  abstract:await hashFile(abs1.path),
  abstractImpl:abs1.abstract.impl,
  abstractSeed:abs1.abstract.seed,
  seed:art.art.seed,
  workSize:art.art.workSize,
  gear:master.editorial.items.map(i=>i.kind),
  impl:art.art.impl
}
console.log(version,hashes)
await fs.writeFile('logs/v030/pixels-'+version+'.json',JSON.stringify(hashes,null,2))
const baseline=JSON.parse(await fs.readFile(new URL('./pixels-0.1.0.json',import.meta.url)))
assert.equal(hashes.source,baseline.source,'源图输入哈希一致')
assert.equal(hashes.master,baseline.master,'柔白画册 master 必须与 v0.1.0/v0.2.0 逐字节一致（0 回归）')
assert.equal(hashes.seed,baseline.seed,'内容派生 seed 保持一致')
assert.deepEqual(hashes.workSize,baseline.workSize,'工作网格尺寸保持一致')
assert.deepEqual(hashes.gear,baseline.gear,'画册元素识别列表一致')
assert.equal(hashes.impl,'art-5.1','艺术档升级为 art-5.1')
assert.equal(hashes.art,await hashFile(artAgain.path),'art-5.1 双跑确定性逐字节一致')
assert.equal(hashes.abstractImpl,'abstract-1.0','独立抽象画引擎升级为 abstract-1.0')
assert.equal(hashes.abstract,await hashFile(abs2.path),'abstract-1.0 双跑确定性逐字节一致')
