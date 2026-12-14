import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs/promises'
import {makeJob,mergeSpread,reorderSpread,splitSpread,subjectPoint} from '../packages/core/src/document/actions.mjs'
import {readDocument,writeDocument} from '../packages/core/src/document/files.mjs'
test('跨页调序后拆分保留各自覆盖与标注',()=>{
 const jobs=['l','m','r'].map(source=>({...makeJob(source),workTitle:source,artAccent:[.1,.4]}))
 const {job}=mergeSpread(jobs,jobs.map(j=>j.id))
 const moved=reorderSpread(job,2,0)
 assert.deepEqual(splitSpread([moved],job.id).jobs,[jobs[2],jobs[0],jobs[1]])
 assert.deepEqual(subjectPoint([.5,.5],{left:.25,top:.25,width:.5,height:.5}),[.5,.5])
})
test('相对路径计划另存不丢扩展字段，保留清单',async t=>{
 await fs.mkdir('tmp',{recursive:true})
 const dir=await fs.mkdtemp(path.resolve('tmp','plan-'))
 t.after(()=>fs.rm(dir,{recursive:true,force:true}))
 const input=path.join(dir,'scene.jpg')
 const {default:sharp}=await import('sharp')
 await sharp({create:{width:300,height:220,channels:3,background:'#3a7899'}}).jpeg().toFile(input)
 const p=path.join(dir,'plan.json')
 await fs.writeFile(p,JSON.stringify({output:'out',options:{profile:'master'},overlays:true,jobs:[{id:'a',sources:[path.relative(dir,input)],artAccent:[.3,.5],custom:{flag:2}}]}))
 const {plan}=await readDocument(p,'plan')
 assert.equal(plan.jobs[0].sources[0],input)
 await writeDocument(p,'plan',plan)
 assert.deepEqual((await readDocument(p,'plan')).plan,plan)
})
