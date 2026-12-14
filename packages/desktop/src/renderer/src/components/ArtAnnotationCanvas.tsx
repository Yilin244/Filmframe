import {useState,useRef} from 'react'
import type {PointerEvent} from 'react'
import {Pipette,ArrowUp,ArrowDown,X} from 'lucide-react'
import {subjectPoint,moveGuide} from '@filmframe/core/document'
import {actions,active,usePlanStore,mapEntry} from '../store/planStore'
import type {Point,Guide} from '../../../shared/types'
import {zh} from '../i18n/zh-CN'

export type Tool=Guide['kind']|'accent'
const colors={focus:'#f7b858',water:'#63c7ed',sky:'#baa5fa',trees:'#77ce8d',snow:'#f2f6fa'}
function useGuides(){
 const s=usePlanStore(),job=active(s)!
 return job.artGuide??mapEntry(s,job.sources[0])?.guide??[]
}
export function GuideList(){
 const guides=useGuides()
 const move=(i:number,to:number|null)=>actions.change({artGuide:moveGuide(guides,i,to)})
 return <div className="guideList">
  <p>{zh.order}</p>
  {guides.map((g,i)=><div className="flex items-center gap-1" key={i}>
    <span className="flex-1" style={{color:colors[g.kind]}}>{i+1} · {zh.kinds[g.kind]}</span>
    <button aria-label={zh.moveUp} disabled={!i} onClick={()=>move(i,i-1)}><ArrowUp/></button>
    <button aria-label={zh.moveDown} disabled={i===guides.length-1} onClick={()=>move(i,i+1)}><ArrowDown/></button>
    <button aria-label={zh.removeGuide} onClick={()=>move(i,null)}><X/></button>
  </div>)}
 </div>
}
export function Brushes({tool,choose}:{tool:Tool;choose:(t:Tool)=>void}){
 return <nav className="brushes">{(Object.keys(zh.kinds) as Guide['kind'][]).map(k=>
  <button key={k} aria-pressed={k===tool} onClick={()=>choose(k)}><b style={{background:colors[k]}}/>{zh.kinds[k]}</button>)}
  <button aria-pressed={tool==='accent'} onClick={()=>choose('accent')}><Pipette/>{zh.accent}</button></nav>
}
export function ArtAnnotationCanvas({tool}:{tool:Tool}){
 const s=usePlanStore(),job=active(s)!,photo=s.photos[job.sources[0]],r=photo.subjectInfo.normalized
 const guides=useGuides(),accent=job.artAccent??mapEntry(s,photo.path)?.accent
 const drag=useRef<{start:Point;index:number;resize:boolean}|null>(null)
 const [draft,set]=useState<Guide[]|null>(null)
 const point=(e:PointerEvent<HTMLDivElement>)=>{
   const b=e.currentTarget.getBoundingClientRect()
   return subjectPoint([(e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height],r) as Point
 }
 function down(e:PointerEvent<HTMLDivElement>){
   if(e.button!==0)return
   const p=point(e)
   if(tool==='accent'){actions.change({artAccent:p});return}
   const node=(e.target as HTMLElement).closest<HTMLElement>('[data-guide]')
   drag.current={start:p,index:e.shiftKey?-1:Number(node?.dataset.guide??-1),resize:(e.target as HTMLElement).tagName==='I'}
   e.currentTarget.setPointerCapture(e.pointerId)
 }
 function update(e:PointerEvent<HTMLDivElement>){
   if(!drag.current||tool==='accent')return
   const {start:[sx,sy],index,resize}=drag.current,[x,y]=point(e)
   const next=guides.slice()
   if(index<0)next.push({kind:tool,box:[Math.min(x,sx),Math.min(y,sy),Math.max(x,sx),Math.max(y,sy)]})
   else{
     const g=guides[index],[l,t,right,b]=g.box
     const dx=Math.max(-l,Math.min(x-sx,1-right)),dy=Math.max(-t,Math.min(y-sy,1-b))
     next[index]={...g,box:resize?[l,t,Math.max(l,x),Math.max(t,y)]:[l+dx,t+dy,right+dx,b+dy]}
   }
   return next
 }
 return <div className="annotation" data-testid="annotation" onPointerDown={down} onPointerMove={e=>{const next=update(e);if(next)set(next)}}
   onPointerUp={e=>{const next=update(e);drag.current=null;set(null)
    if(next?.every(({box:[l,t,x,y]})=>x-l>.001&&y-t>.001))actions.change({artGuide:next})}}
   onPointerCancel={()=>{drag.current=null;set(null)}}>
   <img src={photo.original} draggable={false}/>
   <div className="subject" style={{left:r.left*100+'%',top:r.top*100+'%',width:r.width*100+'%',height:r.height*100+'%'}}>
     {(draft||guides).map(({kind,box:[l,t,x,y]},i)=><div key={i} data-guide={i} className="region" style={{left:l*100+'%',top:t*100+'%',width:(x-l)*100+'%',height:(y-t)*100+'%',color:colors[kind]}}>
       <span>{i+1} {zh.kinds[kind]}</span><i/></div>)}
     {accent&&<b className="cross" style={{left:accent[0]*100+'%',top:accent[1]*100+'%'}}/>}
   </div>
 </div>
}
