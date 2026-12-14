import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const [root,file,previous]=process.argv.slice(2)
const digest=b=>createHash('sha256').update(b).digest('hex')
const files={}
const aggregate=createHash('sha256')
for(const p of fs.readdirSync(root,{recursive:true}).sort()){
  const f=path.join(root,p)
  if(!fs.statSync(f).isFile())continue
  files[p]=digest(fs.readFileSync(f))
  aggregate.update(JSON.stringify([p,files[p]]))
}
const hash=aggregate.digest('hex')
const changes=previous?Object.entries({...JSON.parse(fs.readFileSync(previous)).files,...files}).filter(([key])=>files[key]!==JSON.parse(fs.readFileSync(previous)).files[key]).map(([key])=>key):[]
console.log({count:Object.keys(files).length,hash,changes})
fs.writeFileSync(file,JSON.stringify({hash,files,changes},null,2))
assert.equal(changes.length,0)
