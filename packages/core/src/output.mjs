import fs from 'node:fs/promises'
import path from 'node:path'
const roots=()=> (process.env.FILMFRAME_READONLY_ROOTS||'').split(path.delimiter).filter(Boolean).map(d=>path.resolve(d).toLowerCase())
function checkReadOnly(candidate){
  const location=candidate.toLowerCase()
  if(roots().some(root=>location===root||location.startsWith(root+path.sep)))throw Error('参考源码与实拍样本目录只读，请指定其他输出目录')
}
export async function checkDestination(destination){
  let parent=path.resolve(destination),suffix=[]
  checkReadOnly(parent)
  while(true){
    try{parent=await fs.realpath(parent);break}
    catch(e){if(e.code!=='ENOENT')throw e}
    suffix.unshift(path.basename(parent));parent=path.dirname(parent)
  }
  checkReadOnly(path.join(parent,...suffix))
}
function isPidAlive(pid){
  if(!Number.isInteger(pid)||pid<=0)return false
  try{process.kill(pid,0);return true}
  catch(e){return e.code==='EPERM'}
}
export async function lockOutput(dir){
  await checkDestination(dir)
  await fs.mkdir(dir,{recursive:true})
  const file=path.join(dir,'.filmframe.lock')
  let handle
  try{
    handle=await fs.open(file,'wx')
  }catch(e){
    if(e.code!=='EEXIST')throw e
    const raw=await fs.readFile(file,'utf8').catch(()=>'')
    const pid=Number(raw.trim())
    if(isPidAlive(pid))throw Error('同一输出目录已加锁 '+file)
    // 僵尸锁（进程已意外退出）自动回收后重试一次
    await fs.unlink(file).catch(()=>{})
    handle=await fs.open(file,'wx').catch(err=>{throw Error(err.code==='EEXIST'?'同一输出目录已加锁 '+file:err.message)})
  }
  const release=async()=>{await handle.close();await fs.unlink(file).catch(()=>{})}
  try{await handle.writeFile(String(process.pid))}catch(e){await release();throw e}
  return release
}
