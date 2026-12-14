import {create} from 'zustand'
import {makeJob,patchOptions,mergeSpread,splitSpread,resetJob,reorderSpread,numberedJobs,mapEntry as matchPhoto} from '@filmframe/core/document'
import type {Job,Photo,Plan,Options,Editorial,Capabilities,Asset,Entry,GearChange,Chapter,Profile} from '../../../shared/types'
import {preview,usePreviewStore,type InspectorTab} from './previewStore'
import {handleError,message,startBatch,useQueueStore,resetQueue} from './queueStore'
import {zh,basename} from '../i18n/zh-CN'
const api=window.filmframe
export interface State extends Plan{
  session:number;photos:Record<string,Photo>;assets:Record<string,Asset>;editorialMap?:Editorial;selectedJobIds:string[];activeJobId:string
  planFilePath?:string;mapFilePath?:string;dirty:boolean;mapDirty:boolean;busy:boolean;caps?:Capabilities;extra:Partial<Plan>;notice?:string
}
const initial:State={session:0,output:'',options:{profile:'master'},jobs:[],photos:{},assets:{},selectedJobIds:[],activeJobId:'',dirty:false,mapDirty:false,busy:false,extra:{}}
export const usePlanStore=create<State>(()=>initial)
const get=usePlanStore.getState,set=usePlanStore.setState
export const active=(s:State)=>s.jobs.find(j=>j.id===s.activeJobId)
export const effective=(s:State)=>({...s.caps?.schema.defaults,...s.options,...active(s)})
export const numbered=(s:State):Job[]=>numberedJobs(s.jobs,{...s.caps?.schema.defaults,...s.options},s.photos)
export function documentOf(s:State,current=false):Plan{
  return {schemaVersion:'1.0',...s.extra,options:s.options,output:s.output,jobs:current?numbered(s).filter(j=>j.id===s.activeJobId):s.jobs}
}
export function mapEntry(s:State,source:string):Entry|undefined{
  return matchPhoto(s.editorialMap,source)
}
async function canReplace(){
  const s=get()
  if(useQueueStore.getState().status==='running')return false
  return !(s.dirty||s.mapDirty)||await api.confirmReset()
}
function resetWorkspace(){
  set({...initial,session:get().session+1,caps:get().caps},true)
  resetQueue()
  usePreviewStore.setState(usePreviewStore.getInitialState(),true)
}
function sync(job?:Job){
  const s=get()
  const o={...s.caps?.schema.defaults,...s.options,...job}
  const spread=!!job&&job.sources.length>1
  const multiDeliver=Array.isArray(o.deliverProfiles)&&o.deliverProfiles.length>0
  const prev=usePreviewStore.getState()
  const rawProfile=job?.profile||s.options.profile||'master'
  let nextProfile:Profile=multiDeliver
    ?prev.activeProfile
    :rawProfile==='both'
      ?'master'
      :rawProfile
  if(spread&&(nextProfile==='art'||nextProfile==='abstract')){
    const list=Array.isArray(o.deliverProfiles)?o.deliverProfiles:[]
    nextProfile=list.includes('master')&&!list.includes('video')?'master':'video'
  }
  const modeTabs:InspectorTab[]=['mount','oil','abstract']
  let nextTab=prev.inspectorTab
  if(!multiDeliver&&!spread&&modeTabs.includes(prev.inspectorTab)){
    nextTab=nextProfile==='art'?'oil':nextProfile==='abstract'?'abstract':'mount'
  }
  preview({
    letterbox:false,
    activeProfile:nextProfile,
    inspectorTab:nextTab,
    viewMode:'preview',
    spreadStep:job?.sources.length||1,
    zoom:0,
    subjectInfo:job?s.photos[job.sources[0]]?.subjectInfo:undefined,
    livePalette:undefined,
    error:undefined,
    dryRunData:undefined
  })
}
function edit(change:Partial<State>){set({...change,dirty:true,notice:undefined})}
export const actions={
  async init(){set({caps:await api.getCapabilities()})},
  select(id:string,toggle=false,range=false){
    const s=get(),old=s.selectedJobIds
    let ids=[id]
    if(range&&old.length){
      const i=s.jobs.findIndex(j=>j.id===old[0]),k=s.jobs.findIndex(j=>j.id===id)
      ids=s.jobs.slice(Math.min(i,k),Math.max(i,k)+1).map(j=>j.id)
      if(i>k)ids.reverse()
    }else if(toggle)ids=old.includes(id)&&old.length>1?old.filter(k=>k!==id):[...new Set([...old,id])]
    set({activeJobId:ids.at(-1)||id,selectedJobIds:ids})
    sync(active(get()))
  },
  async add(paths:string[]){
    if(!paths.length)return
    set({busy:true})
    try{
      const result=await api.importPaths(paths),s=get()
      result.warnings.forEach(message)
      const fresh=result.photos.filter(a=>!s.photos[a.path]||!s.jobs.some(j=>j.sources.includes(a.path)))
      if(!fresh.length)return
      const photos={...s.photos,...Object.fromEntries(fresh.map(a=>[a.path,a]))},added=fresh.map(a=>makeJob(a.path))
      edit({photos,jobs:[...s.jobs,...added],output:s.output||result.output})
      actions.select(added[0].id)
    }finally{set({busy:false})}
  },
  async pick(folder=false){
    if(folder){const p=await api.pickDirectory();if(p)await actions.add([p])}
    else await actions.add(await api.pickFiles())
  },
  overlays(value:boolean){edit({extra:{...get().extra,overlays:value}})},
  async output(){const p=await api.pickDirectory(true);if(p)edit({output:p})},
  change(patch:Options,global=false){
    const s=get()
    if(global){
      const reset=['frameNo','frameStart','style','preset','rawBorder','transparentOuter'].some(k=>k in patch)
      edit({options:patchOptions(s.options,patch),jobs:reset?s.jobs.map(({frameNumbers,...j})=>j):s.jobs})
    }else edit({jobs:s.jobs.map(j=>j.id===s.activeJobId?patchOptions(j,patch) as Job:j)})
    if('profile' in patch)sync(active(get()))
  },
  reset(global:boolean){
    const s=get()
    if(global)edit({options:{profile:'master',...(s.options.editorialMap?{editorialMap:s.options.editorialMap}:{})}})
    else edit({jobs:s.jobs.map(j=>j.id===s.activeJobId?resetJob(j):j)})
    sync(active(get()))
  },
  async clear(){if(await canReplace())resetWorkspace()},
  async chapter(config:Chapter){
    if(!await canReplace())return false
    const dir=await api.pickDirectory()
    if(!dir)return false
    const {editorialMap,...options}=get().options
    const {jobs,options:opts,output,...extra}=await api.importChapter(dir,{...options,preset:'auto',...config})
    if(!jobs.length)throw Error(zh.noPhotos)
    const files=[...new Set(jobs.flatMap(j=>j.sources))]
    const result=await api.importPaths(files)
    if(result.photos.length!==files.length)throw Error(zh.missing)
    resetWorkspace()
    edit({jobs,extra,options:opts,output,photos:Object.fromEntries(result.photos.map(a=>[a.path,a]))})
    actions.select(jobs[0].id)
    return true
  },
  async gear(change:GearChange){
    const s=get(),job=active(s)
    if(!job)return
    const editorialMap=await api.editGear(s.editorialMap,job.sources[0],change)
    if(get().editorialMap!==s.editorialMap)throw Error(zh.failed)
    edit({editorialMap,mapDirty:true})
  },
  merge(){
    const s=get(),r=mergeSpread(s.jobs,s.selectedJobIds)
    edit({jobs:r.jobs as Job[]});actions.select(r.job.id)
  },
  split(){
    const s=get(),r=splitSpread(s.jobs,s.activeJobId)
    edit({jobs:r.jobs});actions.select(r.job.id)
  },
  reorder(from:number,to:number){
    const s=get()
    edit({jobs:s.jobs.map(j=>j.id===s.activeJobId?reorderSpread(j,from,to):j)})
  },
  remove(){
    const s=get(),jobs=s.jobs.filter(j=>!s.selectedJobIds.includes(j.id))
    edit({jobs,selectedJobIds:[],activeJobId:''})
    if(jobs.length)actions.select(jobs[0].id)
    else{sync();preview({previewMeta:undefined,previewUrl:undefined})}
  },
  async load(){
    if(!await canReplace())return
    const p=await api.pickPlanFile()
    if(!p)return
    set({busy:true})
    try{
      const doc=await api.readJson(p,'plan')
      const {jobs,options,output,...extra}=doc.plan!
      const paths=[...new Set(jobs.flatMap(j=>j.sources))]
      const r=await api.importPaths(paths)
      r.warnings.forEach(message)
      if(paths.length!==r.photos.length)throw Error(zh.missing)
      resetWorkspace()
      set({photos:Object.fromEntries(r.photos.map(a=>[a.path,a])),jobs,options,output,extra,
        planFilePath:p,mapFilePath:doc.mapFilePath,editorialMap:doc.editorialMap,notice:basename(p)})
      actions.select(jobs[0].id)
    }finally{set({busy:false})}
  },
  async loadMap(){
    const p=await api.pickEditorialMap()
    if(!p)return
    const {editorialMap}=await api.readJson(p,'map')
    edit({editorialMap,assets:{},mapFilePath:p,mapDirty:false,options:{...get().options,editorialMap:p}})
  },
  autoPalette(){
    const s=get(),job=active(s)
    if(!job)return
    const map=structuredClone(s.editorialMap)
    const entry=mapEntry({...s,editorialMap:map},job.sources[0])
    if(entry?.accent){delete entry.accent;edit({editorialMap:map,mapDirty:true})}
    actions.change({artAccent:undefined})
  },
  async bind(file:string|null){
    const s=get(),source=active(s)!.sources[0]
    const asset=await api.inspectAbstract(file,source,s.editorialMap)
    asset.warnings.forEach(message)
    edit({editorialMap:asset.editorialMap,mapDirty:true,assets:{...get().assets,[source]:asset}})
  },
  async saveMap(){
    if(!get().editorialMap)return false
    const p=await api.saveEditorialMap()
    if(!p)return false
    await api.writeJson(p,'map',get().editorialMap!)
    edit({mapFilePath:p,mapDirty:false,options:{...get().options,editorialMap:p}})
    set({notice:zh.saved+' '+basename(p)})
    return true
  },
  async save(){
    if(get().mapDirty&&!await actions.saveMap())return
    const p=await api.savePlanFile()
    if(!p)return
    const s=get()
    await api.writeJson(p,'plan',documentOf(s),s.editorialMap)
    set({dirty:false,planFilePath:p,notice:zh.saved+' '+basename(p)})
  },
  async export(current=false){
    const s=get()
    if(!s.output)throw Error(zh.noOutput)
    await startBatch({plan:documentOf(s,current),editorialMap:s.editorialMap})
  }
}
export function run(fn:()=>unknown){return ()=>Promise.resolve().then(fn).catch(handleError)}
export function useActive(){return usePlanStore(active)}
