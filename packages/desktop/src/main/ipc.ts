import {dialog,ipcMain,shell,BrowserWindow} from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import {Media,mediaUrl} from './media-protocol'
import {Pool} from './worker-host'
import type {Contract,Editorial,ImportResult,Kind,Plan,Proof,Options,GearChange,MatteInput} from '../shared/types'

const photos=['jpg','jpeg','png','tif','tiff','webp']
const image=(p:string)=>photos.includes(path.extname(p).slice(1).toLowerCase())
const full=(f:string)=>{
  if(typeof f!=='string'||!path.isAbsolute(f)||f.includes('\0')||/^[/\\]{2}/.test(f))throw Error('需要本地绝对路径')
  return path.resolve(f)
}
function expect(ok:unknown):asserts ok{if(!ok)throw Error('路径未授权或请求无效')}
export function registerIPC(win:BrowserWindow,pool:Pool,media:Media,guard:(value:boolean)=>void,confirmReset:()=>boolean){
  const inputs=new Set<string>(),outputs=new Set<string>(),openable=new Set<string>()
  const readable=new Map<string,Kind>(),writable=new Map<string,Kind>(),assets=new Set<string>()
  const engine=pool.interactive
  const on=(channel:string,fn:(...args:any[])=>unknown)=>ipcMain.handle(channel,async(e,...args)=>{
    try{
      expect(e.sender===win.webContents&&e.senderFrame===win.webContents.mainFrame)
      return {value:await fn(...args)}
    }catch(error){return {error:error instanceof Error?error.message:String(error)}}
  })
  const send=(key:string,data:unknown)=>{if(!win.isDestroyed())win.webContents.send('engine:'+key,data)}
  const grant=(files:string[],abstract=false)=>{
    expect(Array.isArray(files)&&files.length<=10000)
    for(const file of files){
      if(abstract){expect(/\.(png|webp)$/i.test(file));assets.add(full(file))}
      else inputs.add(full(file))
    }
    return files
  }
  const pick=async(extensions:string[],multi=false)=>{
    const r=await dialog.showOpenDialog(win,{properties:multi?['openFile','multiSelections']:['openFile'],filters:[{name:'FilmFrame',extensions}]})
    return r.canceled?[]:r.filePaths
  }
  on('app:getCapabilities',()=>engine.run('caps'))
  on('dialog:pickFiles',async()=>grant(await pick(photos,true)))
  on('dialog:pickAbstractImage',async()=>grant(await pick(['png','webp']),true)[0])
  on('dialog:pickDirectory',async(output=false)=>{
    const r=await dialog.showOpenDialog(win,{properties:['openDirectory','createDirectory']})
    if(r.canceled)return
    const file=full(r.filePaths[0])
    if(output){outputs.add(file);media.output=await fs.realpath(file)}
    else inputs.add(file)
    return file
  })
  for(const [suffix,kind,name] of [['PlanFile','plan','plan.json'],['EditorialMap','map','editorial-map.json']] as const){
    on('dialog:pick'+suffix,async()=>{
      const [file]=await pick(['json'])
      if(!file)return
      const f=full(file);expect(/\.json$/i.test(f))
      readable.set(f,kind)
      return f
    })
    on('dialog:save'+suffix,async()=>{
      const r=await dialog.showSaveDialog(win,{defaultPath:name,filters:[{name:'JSON',extensions:['json']}]})
      if(r.canceled||!r.filePath)return
      const f=full(r.filePath)
      expect(/\.json$/i.test(f)&&!/^\.filmframe-|^rendered-manifest\.json$/i.test(path.basename(f)))
      expect(!writable.has(f)||writable.get(f)===kind)
      writable.set(f,kind)
      return f
    })
  }
  on('workspace:drop',grant)
  on('workspace:importPaths',async(paths:string[])=>{
    expect(Array.isArray(paths)&&paths.length&&paths.every(p=>inputs.has(full(p))))
    const result:ImportResult=await engine.run('import',paths)
    outputs.add(full(result.output))
    for(const photo of result.photos){
      await media.grant(photo.path)
      photo.thumb=mediaUrl(photo.path,true)
      photo.original=mediaUrl(photo.path,true).replace('size=480','size=4096')
    }
    return result
  })
  const grantAssets=(map?:Editorial)=>{
    for(const v of Object.values(map?.photos||{}))if(v.abstract?.image)assets.add(full(v.abstract.image))
    for(const v of Object.values(map?.gearAssets||{}))assets.add(full(v.image))
  }
  const checkMap=(map?:Editorial)=>{
    for(const v of Object.values(map?.photos||{}))if(v.abstract?.image)expect(assets.has(full(v.abstract.image)))
    for(const v of Object.values(map?.gearAssets||{}))expect(assets.has(full(v.image)))
  }
  const custom=new Set<string>(),gearCandidates=new Set<string>()
  on('workspace:closeGuard',(value:boolean)=>{expect(typeof value==='boolean');guard(value)})
  on('workspace:confirmReset',confirmReset)
  on('dialog:pickGearImage',async()=>{
    const [p]=await pick(['png','webp'])
    if(!p)return
    const file=full(await fs.realpath(p))
    expect(/\.(png|webp)$/i.test(file))
    gearCandidates.add(file)
    return file
  })
  on('engine:inspectGearAsset',async(file:string)=>{
    expect(gearCandidates.has(full(file))||assets.has(full(file)))
    const asset=await engine.run('gearAsset',file)
    assets.add(full(file))
    return asset
  })
  on('engine:editGear',(map:Editorial|undefined,source:string,change:GearChange)=>{
    expect(media.imported.has(full(source)))
    checkMap(map)
    if(change.op==='add')expect(assets.has(full(change.asset.image)))
    return engine.run('gearEdit',[map,source,change])
  })
  for(const [channel,key] of [['pickLogoDir','logoDir'],['pickFontDir','fontDir'],['pickLogoFile','logo']] as const){
    on('dialog:'+channel,async()=>{
      const [p]=key==='logo'?await pick(['png','webp']):(await dialog.showOpenDialog(win,{properties:['openDirectory']})).filePaths
      if(!p)return
      const file=full(await fs.realpath(p))
      const stat=await fs.stat(file)
      expect(key==='logo'?stat.isFile()&&/\.(png|webp)$/i.test(file):stat.isDirectory())
      custom.add(key+'|'+file)
      return file
    })
  }
  const checkOptions=(o:Options,map?:Editorial)=>{
    if(o.editorialMap)expect(map||readable.get(full(o.editorialMap))==='map')
    for(const k of ['fontDir','logoDir','logo']){
      const value=o[k]
      if(value===undefined||k==='logo'&&(value==='auto'||value==='none'))continue
      expect(typeof value==='string'&&custom.has(k+'|'+value))
    }
  }
  on('workspace:importChapter',async(dir:string,options:Options)=>{
    expect(inputs.has(full(dir))&&(await fs.stat(dir)).isDirectory())
    checkOptions(options)
    const plan:Plan=await engine.run('chapter',{dir,options})
    if(!plan.jobs.length)throw Error('章节分组内未找到可用照片，请检查目录名称')
    outputs.add(full(plan.output))
    for(const j of plan.jobs)for(const p of j.sources)inputs.add(full(p))
    return plan
  })
  on('engine:exportMatte',async(q:MatteInput)=>{
    expect(outputs.has(full(q.output))&&typeof q.ratio==='string'&&typeof q.sizes==='string'&&q.sizes.length<=2048)
    const result=await pool.exportMatte(q)
    for(const p of [q.output,result.preview,...result.outputs.map(v=>v.path)])openable.add(full(p))
    readable.set(full(result.manifest),'manifest')
    return result
  })
  const checkPlan=(plan:Plan,map?:Editorial)=>{
    expect(plan&&Array.isArray(plan.jobs)&&plan.jobs.length&&plan.jobs.length<=10000&&outputs.has(full(plan.output)))
    for(const j of plan.jobs)expect(j.sources.every(p=>media.imported.has(full(p))))
    for(const o of [plan.options,...plan.jobs])checkOptions(o,map)
    checkMap(map)
  }
  on('workspace:readJson',async(file:string,kind:Kind)=>{
    expect(readable.get(full(file))===kind)
    const doc=await engine.run('read',[file,kind])
    if(doc.plan){
      const plan:Plan=doc.plan
      for(const j of plan.jobs)for(const source of j.sources){
        expect(image(source))
        inputs.add(full(source))
      }
      for(const o of [plan.options,...plan.jobs])for(const k of ['fontDir','logoDir','logo'])if(o[k])custom.add(k+'|'+String(o[k]))
      outputs.add(full(plan.output))
    }
    if(doc.mapFilePath)readable.set(full(doc.mapFilePath),'map')
    grantAssets(doc.editorialMap)
    return doc
  })
  on('workspace:writeJson',async(file:string,kind:'plan'|'map',data:Plan|Editorial,map?:Editorial)=>{
    expect(writable.get(full(file))===kind)
    if(kind==='plan')checkPlan(data as Plan,map)
    else checkMap(data as Editorial)
    const saved=await engine.run('write',[file,kind,data,map])
    readable.set(file,kind)
    return saved
  })
  on('workspace:openPath',async(file:string)=>{
    expect(openable.has(full(file)))
    const error=await shell.openPath(file)
    if(error)throw Error(error)
  })
  on('engine:detectSubject',(file:string)=>{expect(media.imported.has(full(file)));return engine.run('subject',file)})
  on('engine:samplePalette',(file:string,rect:unknown,hint?:number[])=>{
    expect(media.imported.has(full(file))&&(!hint||hint.length===2&&hint.every(n=>Number.isFinite(n)&&n>=0&&n<=1)))
    return engine.run('palette',[file,rect,hint])
  })
  on('engine:inspectAbstract',(file:string|null,source?:string,map?:Editorial)=>{
    if(file)expect(assets.has(full(file)))
    if(source)expect(media.imported.has(full(source)))
    checkMap(map)
    return engine.run('abstract',[file,source,map])
  })
  for(const [name,kind] of [['dryRun','dry'],['renderPreview','preview']]){
    on('engine:'+name,async(q:Proof)=>{
      expect(Number.isSafeInteger(q.requestId)&&['art','master','video','abstract'].includes(q.profile))
      checkPlan({...q.plan,jobs:[q.job]},q.editorialMap)
      const r=await engine.run(kind,{...q,dir:media.preview})
      if(kind==='dry')return r
      const {file,...value}=r
      void media.prune().catch(()=>{})
      return {...value,url:mediaUrl(file)}
    })
  }
  on('engine:startBatch',(q:Contract)=>{
    checkPlan(q.plan,q.editorialMap)
    media.output=full(q.plan.output)
    return pool.start(q,p=>send('batchProgress',p),result=>{
      if(result.output&&result.manifest&&result.preview){
        readable.set(full(result.manifest),'manifest')
        openable.add(full(result.preview));openable.add(full(result.output))
      }
      send('batchFinished',result)
    })
  })
  on('engine:cancelBatch',(id:string)=>{expect(typeof id==='string');pool.cancel(id)})
}
