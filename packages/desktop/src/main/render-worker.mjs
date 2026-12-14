import {parentPort,threadId} from 'node:worker_threads'
import path from 'node:path'
import fs from 'node:fs/promises'
import {createRequire} from 'node:module'
import * as engine from '@filmframe/core'
const requireCore=createRequire(import.meta.resolve('@filmframe/core'))
const sharp=requireCore('sharp')
const {createCanvas}=requireCore('@napi-rs/canvas')
const image=/\.(jpe?g|png|webp|tiff?)$/i
const unsupported=/\.(heic|heif|arw|raf|cr[23]|nef|dng|rw2|orf|raw|pef|srw)$/i
async function importPaths(paths){
  const files=new Set(),warnings=[]
  async function visit(file){
    const stat=await fs.lstat(file)
    if(stat.isSymbolicLink())return
    if(stat.isDirectory()){
      if((await fs.stat(path.join(file,'rendered-manifest.json')).catch(()=>null)))return
      for(const name of (await fs.readdir(file)).sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}))){
        if(!name.startsWith('.')&&!['node_modules','_filmframe_out','99_渲染成品'].includes(name))await visit(path.join(file,name))
      }
    }else if(image.test(file))files.add(file)
    else if(unsupported.test(file)||paths.includes(file))warnings.push('暂不支持 '+path.basename(file)+'，请转为 JPEG、PNG、TIFF 或 WebP 后导入')
  }
  for(const p of paths)await visit(p)
  const list=[...files],photos=[]
  for(let i=0;i<list.length;i+=2)await Promise.all(list.slice(i,i+2).map(async(file,j)=>{
    try{
      const a=await engine.inspect(file,{})
      const subjectInfo=await engine.detectSubject(file)
      photos[i+j]={...a,name:path.basename(file),subjectInfo}
    }catch(e){warnings.push(path.basename(file)+' · '+e.message)}
  }))
  const first=paths[0]
  const root=(await fs.stat(first)).isDirectory()?first:path.dirname(first)
  return {photos:photos.filter(Boolean),warnings,output:path.join(root,'_filmframe_out')}
}
async function task(type,p,signal,id){
  switch(type){
    case 'caps':return {version:engine.version,art:engine.ART_IMPL,abstract:engine.ABSTRACT_IMPL,editorial:engine.EDITORIAL_IMPL,
      fonts:engine.fonts,schema:engine.getOptionSchema(),thread:threadId,native:{sharp:sharp.versions.sharp,canvas:createCanvas(8,8).toBuffer('image/png').length}}
    case 'import':return importPaths(p)
    case 'inspect':return engine.inspect(p,{})
    case 'subject':return engine.detectSubject(p)
    case 'palette':return engine.samplePalette(...p)
    case 'abstract':{
      const [file,source,map]=p
      const result=file?await engine.inspectAbstractAsset(file):{warnings:[]}
      if(source)result.editorialMap=await engine.bindAbstract(map,source,file)
      return result
    }
    case 'gearAsset':return engine.inspectGearAsset(p)
    case 'gearEdit':return engine.editGear(...p)
    case 'chapter':return engine.makePlan(p.dir,p.options,undefined,true)
    case 'matte':return engine.exportMatte(p.output,p.ratio,p.sizes,false)
    case 'read':return engine.readDocument(...p)
    case 'write':return engine.writeDocument(...p)
    case 'thumb':{
      const bytes=await sharp(p.file).rotate().resize(p.size,p.size,{fit:'inside'}).webp({quality:80}).toBuffer()
      await engine.atomic(p.dest,bytes)
      return p.dest
    }
    case 'dry':case 'preview':{
      const {job,plan,profile,requestId,editorialMap,planDir,frameStep,maxEdge}=p
      const ctx={editorialMapData:editorialMap,planDir,signal,letterbox:p.letterbox}
      if(type==='dry'){
        const dry=await engine.execute({...plan,jobs:[job]},{profile,deliverProfiles:undefined},true,ctx)
        const row=dry.jobs[0],l=row[profile],editorial=row.editorial?.[profile==='art'?'master':profile]
        return {width:l.width,height:l.height,photoRects:l.rects||l.photoRects||[l.photo],cardRect:l.cardRect,
          editorial,gear:row.editorial?.gear,fontSources:row.fontSources,art:row.art,abstract:row.abstract,frameNumbers:row.frameNumbers,warnings:[...(l.warnings||[]),...(editorial?.warnings||[]).map(w=>w.message||w.reason||w.code)]}
      }
      const {dataBuffer,...result}=await engine.renderPreview(job,plan.options,{...ctx,profile,maxEdge,frameStep})
      signal.throwIfAborted()
      const file=path.join(p.dir,id+'.'+result.format)
      await engine.atomic(file,dataBuffer)
      return {...result,file,requestId}
    }
    case 'batch':return engine.execute(p.plan,{},false,{signal,planDir:p.planDir,editorialMapData:p.editorialMap,
      onProgress:progress=>parentPort.postMessage({id,progress,threadId})})
    default:throw Error('未知任务')
  }
}
let queue=Promise.resolve()
parentPort.on('message',({id,type,payload,cancel})=>{
  const flag=new Int32Array(cancel)
  const signal={get aborted(){return !!Atomics.load(flag,0)},throwIfAborted(){if(this.aborted)throw new DOMException('已取消','AbortError')}}
  queue=queue.then(async()=>{
    try{
      signal.throwIfAborted()
      const value=await task(type,payload,signal,id)
      parentPort.postMessage({id,value,threadId})
    }catch(e){parentPort.postMessage({id,error:e.message,cancelled:e.name==='AbortError',threadId})}
  })
})
