import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const root=process.argv[2]
if(!root)throw Error('需要只读参考仓路径')
const h=createHash('sha256'),counts={}
for(const name of fs.readdirSync(root,{recursive:true}).sort()){
  const file=path.join(root,name)
  if(!fs.statSync(file).isFile())continue
  const key=name.split(path.sep)[0]
  counts[key]=(counts[key]||0)+1
  h.update(JSON.stringify([name,createHash('sha256').update(fs.readFileSync(file)).digest('hex')]))
}
const hash=h.digest('hex')
console.log({files:Object.values(counts).reduce((n,m)=>n+m,0),hash})
if(process.argv[3]){
  const baseline=JSON.parse(fs.readFileSync(process.argv[3]))
  assert.deepEqual(counts,baseline.counts)
  assert.equal(hash,baseline.hash)
}
