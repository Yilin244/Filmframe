import {ChevronDown,ChevronUp,ListVideo,FolderOpen,BookOpen,X} from 'lucide-react'
import {queue,useQueueStore} from '../store/queueStore'
import {run} from '../store/planStore'
import {zh,basename} from '../i18n/zh-CN'
export function QueueDrawer(){
 const s=useQueueStore(),running=s.status==='running'
 return <footer className={'queue '+s.status}>
  <div className="queueBar">
   <button onClick={()=>queue({drawerOpen:!s.drawerOpen})}><ListVideo/>{zh.queue}{s.drawerOpen?<ChevronDown/>:<ChevronUp/>}</button>
   <span className="state">{s.stopping?zh.cancelWait:zh.status[s.status]}</span>
   <progress max={s.total||1} value={s.completed}/>
   <span className="mono">{s.completed} / {s.total}</span>
   <span>{zh.cache} <b className="mono">{s.cacheHits}</b></span>
   <span>{zh.elapsed} <b className="mono">{(s.elapsedMs/1000).toFixed(1)} s</b></span>
   <span className="flex-1 truncate" title={s.currentFile}>{basename(s.currentFile)}</span>
   {running&&<button className="warn" disabled={s.stopping} onClick={run(async()=>{queue({stopping:true});await window.filmframe.cancelBatch(s.batchId)})}><X/>{zh.cancel}</button>}
   <button disabled={!s.output} onClick={run(()=>window.filmframe.openPath(s.output!))}><FolderOpen/>{zh.open}</button>
   <button disabled={!s.resultPreviewHtmlPath} onClick={run(()=>window.filmframe.openPath(s.resultPreviewHtmlPath!))}><BookOpen/>{zh.contact}</button>
  </div>
  {s.drawerOpen&&<div className="logs" role="log"><div className="mono">{s.resultManifestPath||s.currentFile}</div>
    {s.logs.slice().reverse().map((v,i)=><div key={i} className="warn">{v}</div>)}</div>}
 </footer>
}
