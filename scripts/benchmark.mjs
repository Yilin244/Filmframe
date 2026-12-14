import {detectSubject,renderPreview,samplePalette} from '../packages/core/src/index.mjs'
import {performance} from 'node:perf_hooks'
import assert from 'node:assert/strict'
const file=process.argv[2]
const job={id:'benchmark',sources:[file]}
const {subject,width,height}=await detectSubject(file)
console.log({width,height,subject})
for(const profile of ['art','art','art','master','video']){
  const result=await renderPreview(job,{},{profile})
  console.log({profile,ms:result.elapsedMs,size:[result.width,result.height],work:result.art?.workSize})
  assert.ok(Math.max(result.width,result.height)<=1400)
}
for(const accent of [[.2,.4],[.5,.3],[.8,.85]]){
  const start=performance.now()
  const q=await samplePalette(file,subject,accent)
  console.log({ms:Math.round(performance.now()-start),hex:q.map(c=>c.hex)})
  assert.equal(q.length,4)
}
