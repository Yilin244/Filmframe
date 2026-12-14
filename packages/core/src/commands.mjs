import {createHash} from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {matte,atomic} from './renderer.mjs'
import {preview} from './preview.mjs'
import {checkDestination,lockOutput} from './output.mjs'
import {dimensions} from './layout.mjs'
export async function exportMatte(out,ratio,sizes,dry){
    const parts=String(ratio??'2.35:1').split(/[:：]/).map(Number)
    if(parts.length>2||parts.some(n=>!Number.isFinite(n)||n<=0))throw Error('无效遮罩比例')
    const r=parts[0]/(parts[1]??1)
    if(!Number.isFinite(r)||r<=0)throw Error('无效遮罩比例')
    const values=String(sizes??'3840x2160,5760x3240').split(/[,，]/).map(v=>v.trim().replace(/\s*[×Xx]\s*/,'x'))
    const dims=[...new Set(values)].map(dimensions)
    if(dims.some(([w,h])=>w>65500||h>65500||w*h>268402689))throw Error('遮罩画布尺寸超限')
    if(dry)return {sizes:dims,ratio:r}
    const dir=path.resolve(out||'overlays'),release=await lockOutput(dir)
    try{
    const outputs=await matte(dir,dims,r)
    const manifest={schemaVersion:'1.0',generatedAt:new Date().toISOString(),tool:'filmframe-cli',items:[],overlays:outputs}
    // A mask export may share the output directory of a previously rendered photo batch.
    const file=path.join(dir,'rendered-manifest.json')
    const previous=await fs.readFile(file,'utf8').then(JSON.parse).catch(e=>{if(e.code!=='ENOENT')throw e})
    if(previous?.tool==='filmframe-cli'){
      manifest.items=previous.items
      manifest.videoConfig=previous.videoConfig
      manifest.overlays=[...new Map([...(previous.overlays||[]),...outputs].map(q=>[q.path,q])).values()]
    }
    await preview(manifest,dir);await atomic(file,JSON.stringify(manifest,null,2))
    return {preset:'cinema_235_matte',outputs,manifest:file,preview:path.join(dir,'preview.html')}
    }finally{await release()}
  }

export function makeSpread(positionals,o,out){
    if(positionals.length<2||positionals.length>3)throw Error('spread 需要两张或三张照片')
    const sources=positionals.map(f=>path.resolve(f)),id=createHash('sha256').update(JSON.stringify(sources)).digest('hex').slice(0,16)
    return {schemaVersion:'1.0',output:out||path.join(path.dirname(sources[0]),'_filmframe_out'),options:o,jobs:[{id,sources,preset:'spread_pair'}]}
  }

export async function savePlan(plan,out){
    const dest=path.resolve(out||'plan.json')
    if(path.extname(dest).toLowerCase()!=='.json')throw Error('plan 输出须为 .json')
    {await checkDestination(dest);await fs.mkdir(path.dirname(dest),{recursive:true});await atomic(dest,JSON.stringify(plan,null,2))}
    return {path:dest,jobs:plan.jobs.length,output:plan.output}
  }
