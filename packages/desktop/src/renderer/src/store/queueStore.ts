import {create} from 'zustand'
import type {Contract,Documents} from '../../../shared/types'
import {zh} from '../i18n/zh-CN'
type State={status:keyof typeof zh.status;batchId:string;completed:number;total:number;cacheHits:number;currentFile:string;elapsedMs:number;logs:string[];resultManifestPath?:string;resultPreviewHtmlPath?:string;output?:string;drawerOpen:boolean;stopping?:boolean;manifest?:Documents['manifest']}
const initial:State={status:'idle',batchId:'',completed:0,total:0,cacheHits:0,currentFile:'',elapsedMs:0,logs:[],drawerOpen:false}
export const useQueueStore=create<State>(()=>initial)
export const queue=useQueueStore.setState
export const resetQueue=()=>queue(initial,true)
export const message=(msg:string)=>queue(s=>({drawerOpen:true,logs:[...s.logs,msg].slice(-100)}))
export const handleError=(e:unknown)=>message(e instanceof Error?e.message:String(e))
export async function startBatch(q:Contract){
  if(useQueueStore.getState().status==='running')return
  queue({...initial,status:'running',total:q.plan.jobs.length,drawerOpen:true,stopping:false,output:undefined,resultManifestPath:undefined,resultPreviewHtmlPath:undefined})
  try{queue({batchId:await window.filmframe.startBatch(q)})}
  catch(e){queue({status:'error'});handleError(e)}
}
export function attachQueue(){
  const a=window.filmframe.onProgress(p=>queue(s=>s.batchId&&s.batchId!==p.batchId?{}:
    {...p,currentFile:p.currentFile||s.currentFile,logs:[...s.logs,...p.warnings].slice(-100)}))
  const b=window.filmframe.onFinished(p=>{
    if(useQueueStore.getState().batchId&&useQueueStore.getState().batchId!==p.batchId)return
    queue({status:p.cancelled?'cancelled':p.error?'error':'done',output:p.output,resultManifestPath:p.manifest,resultPreviewHtmlPath:p.preview,stopping:false})
    if(p.error)message(p.error)
    if(p.manifest)window.filmframe.readJson(p.manifest,'manifest').then(r=>queue({manifest:r.manifest})).catch(handleError)
  })
  return ()=>{a();b()}
}
