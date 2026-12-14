import {photoAspect} from '@filmframe/core/document'
import {useState} from 'react'
import {Film,Columns2,Trash2,Split,FolderOutput} from 'lucide-react'
import {actions,run,usePlanStore,numbered} from '../store/planStore'
import {zh} from '../i18n/zh-CN'
import type {Photo} from '../../../shared/types'
export function orientation(a:Photo,aspectClass=a.aspectClass){
 return aspectClass==='ultra_wide'?zh.wide:aspectClass==='ultra_tall'?zh.tall:a.width<a.height?zh.portrait:a.width===a.height?zh.square:zh.horizontal
}
export function FilmstripSidebar(){
 const s=usePlanStore(),[filter,choose]=useState(0),selected=s.selectedJobIds
 const list=numbered(s).filter(j=>{
   if(!filter)return true
   if(filter===5)return j.sources.length>1
   if(j.sources.length>1)return false
   const a=s.photos[j.sources[0]]
   const wide=photoAspect(a,{...s.options,...j})==='ultra_wide'
   return filter===1?a.width>=a.height&&!wide:filter===2?a.height>a.width:filter===3?wide:!!(a.film||a.rawBorder||(j.rawBorder??s.options.rawBorder)||j.preset==='film_6x7_archive')
 })
 const spread=s.jobs.find(j=>j.id===s.activeJobId)?.sources.length!>1
 const valid=selected.length>=2&&selected.length<=3&&!s.jobs.some(j=>selected.includes(j.id)&&j.sources.length>1)
 return <aside className="roll">
   <h2><Film/>{zh.library}<span className="count mono">{s.jobs.length.toString().padStart(2,'0')}</span></h2>
   <nav className="seg filters">{[zh.all,zh.horizontal,zh.portrait,zh.wideFilter,zh.film,zh.spread].map((v,i)=><button key={i} aria-pressed={filter===i} onClick={()=>choose(i)}>{v}</button>)}</nav>
   <div className="list flex-1 overflow-auto">{list.map((j,i)=>{
     const a=s.photos[j.sources[0]]
     return <button key={j.id} className={'tile '+(s.activeJobId===j.id?'active':'')} aria-pressed={selected.includes(j.id)} data-testid="tile" onClick={e=>actions.select(j.id,e.ctrlKey||e.metaKey,e.shiftKey)}>
       <section>{j.sources.map((f,k)=><img key={k} src={s.photos[f].thumb} loading="lazy"/>)}</section>
       <div className="tileInfo">
         <div className="tileMeta"><b>{j.frameNumbers?.[0]||String(i+1).padStart(2,'0')}</b><span className="truncate">{j.sources.length>1?j.sources.length+' '+zh.spread:orientation(a,photoAspect(a,{...s.options,...j}))}{a.film?' · '+zh.film:''}</span></div>
         <div className="truncate title" title={a.path}>{j.workTitle||a.name}</div>
         <small>{a.width} × {a.height}</small>
       </div>
     </button>
   })}{!list.length&&<div className="muted text-center my-9">{s.jobs.length?zh.emptyFilter:zh.emptyRoll}</div>}</div>
   <div className="rollActions"><div className="flex items-center gap-1"><small>{zh.selected} {selected.length}</small>
     <button disabled={!spread&&!valid} className="flex-1" onClick={run(spread?actions.split:actions.merge)}>{spread?<Split/>:<Columns2/>}{spread?zh.split:zh.merge}</button>
     <button disabled={!selected.length} title={zh.remove} onClick={actions.remove}><Trash2/></button></div>
     <button className="w-full" title={s.output||zh.output} onClick={run(actions.output)}><FolderOutput/><span className="truncate">{s.output||zh.output}</span></button>
   </div>
 </aside>
}
