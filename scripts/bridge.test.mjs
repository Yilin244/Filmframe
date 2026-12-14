import fs from 'node:fs/promises'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import sharp from 'sharp'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readDocument,writeDocument,execute,hashFile,bindAbstract} from '../packages/core/src/index.mjs'
test('CLI 新建 → 文档 API 绑定插图与题名 → 另存 → CLI 执行与 core 清单同源',async t=>{
  await fs.mkdir('tmp',{recursive:true})
  const dir=await fs.mkdtemp(path.resolve('tmp','互通 # [01] % 空格-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  const run=(...args)=>JSON.parse(execFileSync(process.execPath,['packages/cli/bin/filmframe.mjs',...args,'--json'],{encoding:'utf8',windowsHide:true}))
  const src=path.join(dir,'源.jpg'),asset=path.join(dir,'绘制.png'),map=path.join(dir,'editorial-map.json'),file=path.join(dir,'plan.json')
  await sharp({create:{width:800,height:600,channels:3,background:'#34495a'}}).jpeg().toFile(src)
  await sharp(Buffer.from('<svg width="640" height="440" xmlns="http://www.w3.org/2000/svg"><circle cx="250" cy="230" r="180" fill="#70aee5"/></svg>')).png().toFile(asset)
  run('plan',src,'-o',file,'--profile','art')
  const {plan}=await readDocument(file,'plan')
  Object.assign(plan.options,{editorialMap:'editorial-map.json',theme:'chalk',style:'minimal',bg:'solid',artPaper:'linen',artStyle:4,artExtend:3,artBrushScale:1.35,artAbstraction:72,artImpasto:80,artChroma:65})
  Object.assign(plan.jobs[0],{workTitle:'远岸',artGuide:[{kind:'focus',box:[.2,.2,.8,.8]}],artAccent:[.4,.5]})
  const data=await bindAbstract(null,src,asset)
  await writeDocument(map,'map',data)
  await writeDocument(file,'plan',plan,data)
  const r=run('execute',file,'--dry-run')
  assert.equal(r.jobs[0].art.title,'远岸')
  assert.equal(r.jobs[0].art.style,4)
  assert.equal(r.jobs[0].art.extend,3)
  assert.deepEqual(r.jobs[0].art.guide,plan.jobs[0].artGuide)
  assert.deepEqual(r.jobs[0].art.accent,[.4,.5])
  const cli=run('execute',file)
  const {manifest}=await readDocument(cli.manifest,'manifest')
  assert.equal(manifest.items[0].outputs.art.art.impl,'art-5.2')
  assert.deepEqual(manifest.items[0].outputs.art.art.recipe,{style:4,extend:3,paper:'linen',decor:'rich',brushScale:1.35,abstraction:72,impasto:80,chroma:65,overrides:{artBrushScale:true,artAbstraction:true,artImpasto:true,artChroma:true}})
  const refs=await Promise.all(Object.values(manifest.items[0].outputs).map(o=>hashFile(o.path)))
  const reopened=await readDocument(file,'plan')
  const result=await execute(reopened.plan,{force:true},false,{editorialMapData:reopened.editorialMap})
  const fresh=await readDocument(result.manifest,'manifest')
  assert.deepEqual(await Promise.all(Object.values(fresh.manifest.items[0].outputs).map(o=>hashFile(o.path))),refs)
  assert.equal((await hashFile(src)),data.photos['源.jpg'].abstract.sourceSha256)
  assert.ok(fresh.manifest.items[0].outputs.master.editorial.items.length>0)
})

test('含 artPaper、abstract* 与 deliverProfiles 的 plan.json 双壳输出 SHA-256 逐字节一致',async t=>{
  await fs.mkdir('tmp',{recursive:true})
  const dir=await fs.mkdtemp(path.resolve('tmp','v030互通 # [01] % 空格-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  const run=(...args)=>JSON.parse(execFileSync(process.execPath,['packages/cli/bin/filmframe.mjs',...args,'--json'],{encoding:'utf8',windowsHide:true}))
  const src=path.join(dir,'山脊.jpg'),file=path.join(dir,'plan-v030.json')
  await sharp(Buffer.from('<svg width="900" height="600" xmlns="http://www.w3.org/2000/svg"><rect width="900" height="320" fill="#6f9ec2"/><path d="M0 320L320 140L640 280L900 180V600H0Z" fill="#3a4c52"/></svg>')).jpeg({quality:94}).toFile(src)
  run('plan',src,'-o',file,'--deliver-profiles','master,art,abstract','--art-paper','cotton','--abstract-style','topo','--abstract-layout','monograph','--abstract-density','4','--abstract-palette','mineral','--abstract-paper','warm_cotton','--abstract-show-palette')
  const {plan}=await readDocument(file,'plan')
  assert.deepEqual(plan.options.deliverProfiles,['master','art','abstract'])
  assert.equal(plan.options.abstractDensity,4)
  assert.equal(plan.options.artPaper,'cotton')
  plan.jobs[0].workTitle='冬岭 · Ridge'
  await writeDocument(file,'plan',plan)

  const cli=run('execute',file)
  const {manifest}=await readDocument(cli.manifest,'manifest')
  const cliOutputs=manifest.items[0].outputs
  assert.deepEqual(Object.keys(cliOutputs).sort(),['abstract','art','master'])
  assert.equal(cliOutputs.art.art.paper,'cotton')
  assert.equal(cliOutputs.abstract.abstract.impl,'abstract-2.0')
  assert.equal(cliOutputs.abstract.abstract.style,'topo')
  assert.equal(cliOutputs.abstract.abstract.layout,'monograph')
  assert.equal(cliOutputs.abstract.abstract.density,4)
  assert.equal(cliOutputs.abstract.abstract.paletteMode,'mineral')
  assert.equal(cliOutputs.abstract.abstract.paper,'warm_cotton')
  const cliHashes=Object.fromEntries(await Promise.all(Object.entries(cliOutputs).map(async([k,o])=>[k,await hashFile(o.path)])))

  const reopened=await readDocument(file,'plan')
  const coreRes=await execute(reopened.plan,{force:true})
  const coreOutputs=JSON.parse(await fs.readFile(coreRes.manifest,'utf8')).items[0].outputs
  for(const k of ['master','art','abstract']){
    assert.equal(await hashFile(coreOutputs[k].path),cliHashes[k],k+' 档 CLI 与 @filmframe/core 输出必须 SHA-256 逐字节一致')
  }
})
