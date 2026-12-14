import path from 'node:path'
import fs from 'node:fs/promises'
import {atomic} from '../renderer.mjs'
import {loadEditorialMap,inspectAbstractAsset} from '../editorial.mjs'
import {normalizeKey,mapKey} from './matching.mjs'
import {checkDestination} from '../output.mjs'
import {execute,hashFile} from '../planner.mjs'

// Resolve references before Save As so moving a plan never changes its meaning.
export function absoluteMap(data,dir){
  const map=structuredClone(data)
  map.sourceRoot=path.resolve(dir,map.sourceRoot||'.')
  for(const asset of Object.values(map.gearAssets||{}))asset.image=path.resolve(dir,asset.image)
  for(const photo of Object.values(map.photos||{}))if(photo.abstract?.image)photo.abstract.image=path.resolve(dir,photo.abstract.image)
  return map
}
export async function readDocument(file,kind){
  const data=JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,''))
  const dir=path.dirname(file)
  if(kind==='map'){
    await loadEditorialMap(file,{data})
    return {editorialMap:absoluteMap(data,dir),mapFilePath:file}
  }
  if(kind==='manifest'){
    if(data.tool!=='filmframe-cli'||!Array.isArray(data.items))throw Error('成品清单无效')
    return {manifest:data}
  }
  if(!Array.isArray(data.jobs)||!data.jobs.length)throw Error('计划缺少任务')
  data.options??={}
  data.output=path.resolve(dir,data.output)
  for(const entry of [data.options,...data.jobs]){
    if(entry.sources)entry.sources=entry.sources.map(s=>path.resolve(dir,s))
    for(const k of ['fontDir','logoDir','editorialMap'])if(entry[k])entry[k]=path.resolve(dir,entry[k])
    if(entry.logo&&/[\\/]/.test(entry.logo))entry.logo=path.resolve(dir,entry.logo)
  }
  const mapFilePath=data.options.editorialMap
  const extra=mapFilePath?await readDocument(mapFilePath,'map'):{}
  await execute(data,{},true,{planDir:dir,editorialMapData:extra.editorialMap})
  return {plan:data,planFilePath:file,...extra}
}
export async function writeDocument(file,kind,data,map){
  if(path.extname(file).toLowerCase()!=='.json')throw Error('仅可保存 JSON')
  await checkDestination(file)
  if(kind==='map')await loadEditorialMap(file,{data})
  else if(kind==='plan')await execute(data,{},true,{planDir:path.dirname(file),editorialMapData:map})
  else throw Error('未知文件类型')
  await atomic(file,JSON.stringify(data,null,2))
  return file
}
function editablePhoto(map,source){
  const data=structuredClone(map||{schemaVersion:'1.0',sourceRoot:path.dirname(source),photos:{}})
  data.photos??={}
  let root=data.sourceRoot
  while(path.relative(root,source).startsWith('..'+path.sep)){
    if(root===path.dirname(root))throw Error('无法确定共同根目录')
    root=path.dirname(root)
  }
  if(path.isAbsolute(path.relative(root,source)))throw Error('同一画册的照片须位于同一磁盘')
  if(root!==data.sourceRoot){
    data.photos=Object.fromEntries(Object.entries(data.photos).map(([key,value])=>
      [normalizeKey(path.relative(root,path.resolve(data.sourceRoot,key))),value]))
    data.sourceRoot=root
  }
  const key=mapKey(data,source)||normalizeKey(path.relative(root,source))
  const entry=data.photos[key]??={}
  return {data,entry}
}
export async function bindAbstract(map,source,asset){
  const {data,entry}=editablePhoto(map,source)
  if(asset){
    const sha=await hashFile(source)
    if(entry.sourceSha256&&entry.sourceSha256.toLowerCase()!==sha)throw Error('源图指纹不符')
    entry.abstract={...entry.abstract,image:asset,sourceSha256:sha}
  }else{
    if(entry.abstract?.sourceSha256)entry.sourceSha256=entry.abstract.sourceSha256
    delete entry.abstract
  }
  return data
}

export const inspectGearAsset=inspectAbstractAsset
export async function editGear(map,source,change){
  const {data,entry}=change.op==='assign'?editablePhoto(map,source):{
    data:structuredClone(map||{schemaVersion:'1.0',sourceRoot:path.dirname(source),photos:{}})
  }
  const library=data.gearAssets??={}
  const {id,kind}=change
  if(change.op==='assign'){
    if(!['camera','filmStock'].includes(kind))throw Error('器材类型无效')
    if(id!=null&&!Object.hasOwn(library,id))throw Error('器材未登记')
    const gear=entry.gear??={}
    if(id===undefined)delete gear[kind]
    else gear[kind]=id
    if(!Object.keys(gear).length)delete entry.gear
  }else if(change.op==='remove'){
    if(!Object.hasOwn(library,id))throw Error('器材未登记')
    delete library[id]
    for(const photo of Object.values(data.photos||{})){
      for(const key of ['camera','filmStock'])if(photo.gear?.[key]===id)delete photo.gear[key]
      if(photo.gear&&!Object.keys(photo.gear).length)delete photo.gear
    }
  }else if(change.op==='add'){
    if(typeof id!=='string'||!/^[-\w.]{1,80}$/.test(id)||id in Object.prototype)throw Error('器材 ID 仅允许字母、数字、点、横线及下划线')
    if(Object.hasOwn(library,id))throw Error('器材 ID 已存在')
    const {image,label,models=[],stocks=[]}=change.asset
    await inspectGearAsset(image)
    if(![models,stocks].every(list=>Array.isArray(list)&&list.every(x=>typeof x==='string'&&x.trim())))throw Error('器材别名无效')
    library[id]={image:path.resolve(image),label:label?.trim()||id,models,stocks}
  }else throw Error('器材操作无效')
  return data
}
