import {execFileSync} from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const cli='packages/cli/bin/filmframe.mjs'
const run=(...args)=>execFileSync(process.execPath,[cli,...args],{encoding:'utf8',windowsHide:true})
await Promise.all(['logs','tmp'].map(d=>fs.mkdir(d,{recursive:true})))
const dir=await fs.mkdtemp(path.resolve('tmp','中文 空格 # [01] %-'))
const input=path.join(dir,'冬湖 # [01].jpg')
await fs.copyFile(process.argv[2],input)
assert.match(run('--help'),/chapter/)
for(const command of ['inspect','render']){
  const r=JSON.parse(run(command,input,'--json',...command==='render'?['-o',path.join(dir,'out'),'--dry-run']:[]))
  if(command==='inspect')assert.ok(r.width>0&&r.height>0)
  else {assert.equal(r.jobs[0].sources[0],input);assert.ok(r.jobs[0].video&&r.jobs[0].master)}
  console.log(command,r.width||r.jobs.length,r.height||r.jobs[0].id)
  await fs.writeFile('logs/'+command+'.json',JSON.stringify(r,null,2))
}
assert.deepEqual(await fs.readdir(dir),[path.basename(input)])
