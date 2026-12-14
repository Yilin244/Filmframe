import {contextBridge,ipcRenderer,webUtils} from 'electron'
import type {Bridge} from '../shared/types'
const call=(channel:string,...args:unknown[])=>ipcRenderer.invoke(channel,...args).then(reply=>{
  if(reply.error)throw Error(reply.error)
  return reply.value
})
function subscribe<T>(channel:string,fn:(event:T)=>void){
  const listener=(_:Electron.IpcRendererEvent,data:T)=>fn(data)
  ipcRenderer.on(channel,listener)
  return ()=>{ipcRenderer.removeListener(channel,listener)}
}
const api:Bridge={
  setCloseGuard:value=>call('workspace:closeGuard',value),
  confirmReset:()=>call('workspace:confirmReset'),
  pickGearImage:()=>call('dialog:pickGearImage'),
  pickLogoDir:()=>call('dialog:pickLogoDir'),pickLogoFile:()=>call('dialog:pickLogoFile'),
  pickFontDir:()=>call('dialog:pickFontDir'),
  inspectGearAsset:file=>call('engine:inspectGearAsset',file),
  editGear:(...args)=>call('engine:editGear',...args),
  importChapter:(...args)=>call('workspace:importChapter',...args),
  exportMatte:params=>call('engine:exportMatte',params),
  getCapabilities:()=>call('app:getCapabilities'),
  pickFiles:()=>call('dialog:pickFiles'),
  pickDirectory:output=>call('dialog:pickDirectory',output),
  pickPlanFile:()=>call('dialog:pickPlanFile'),savePlanFile:()=>call('dialog:savePlanFile'),
  pickEditorialMap:()=>call('dialog:pickEditorialMap'),saveEditorialMap:()=>call('dialog:saveEditorialMap'),
  pickAbstractImage:()=>call('dialog:pickAbstractImage'),
  drop:(files,abstract)=>call('workspace:drop',files.map(f=>webUtils.getPathForFile(f)).filter(Boolean),abstract),
  importPaths:paths=>call('workspace:importPaths',paths),
  readJson:(...args)=>call('workspace:readJson',...args),
  writeJson:(...args)=>call('workspace:writeJson',...args),
  openPath:path=>call('workspace:openPath',path),
  detectSubject:path=>call('engine:detectSubject',path),
  samplePalette:(...args)=>call('engine:samplePalette',...args),
  inspectAbstract:(...args)=>call('engine:inspectAbstract',...args),
  dryRun:q=>call('engine:dryRun',q),renderPreview:q=>call('engine:renderPreview',q),
  startBatch:q=>call('engine:startBatch',q),cancelBatch:id=>call('engine:cancelBatch',id),
  onProgress:fn=>subscribe('engine:batchProgress',fn),onFinished:fn=>subscribe('engine:batchFinished',fn)
}
contextBridge.exposeInMainWorld('filmframe',api)
