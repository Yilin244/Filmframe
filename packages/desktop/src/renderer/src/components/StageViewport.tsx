import {useEffect,useRef,useState} from 'react'
import {Scan,Frame,ImagePlus,FolderOpen,Maximize2,AlertTriangle} from 'lucide-react'
import {actions,active,run,usePlanStore,effective} from '../store/planStore'
import {usePreviewStore,preview,type InspectorTab} from '../store/previewStore'
import {deliveryProfiles,canPreviewOverview} from '@filmframe/core/document'
import {useProof} from '../store/useProof'
import {zh,valueLabel} from '../i18n/zh-CN'
import {SpreadStepBar} from './SpreadStepBar'
import {ArtAnnotationCanvas,Brushes,type Tool} from './ArtAnnotationCanvas'
import {DarkroomSlider} from './Sliders'
import type {Geometry,Profile} from '../../../shared/types'

function Lines({layout:l}:{layout:Geometry}){
 const list=[l.cardRect,...l.photoRects,l.art?.painting,l.art?.text,l.abstract?.artworkRect,l.abstract?.textRect,...(!l.art&&!l.abstract?l.editorial?.items?.map(d=>d.rect)||[]:[])]
 return <svg className="lines" preserveAspectRatio="none" viewBox={'0 0 '+l.width+' '+l.height}>
  {list.map((item,i)=>{
    const r=item
    return r&&r.width?<rect key={i} x={r.x} y={r.y} width={r.width} height={r.height} vectorEffect="non-scaling-stroke" fill="none" stroke={i?'#C9A97D':'#F2EFE9'} strokeDasharray="5 4"/>:null
  })}
 </svg>
}
const profiles:Profile[]=['master','video','art','abstract']
export function StageViewport(){
 useProof()
 const s=usePlanStore(),job=active(s),p=usePreviewStore(),a=job&&s.photos[job.sources[0]],o=effective(s)
 const [tool,choose]=useState<Tool>('focus'),[area,measure]=useState([640,560]),[pan,move]=useState([0,0])
 const viewport=useRef<HTMLDivElement>(null),space=useRef(false),drag=useRef<number[]|null>(null)
 const annotating=p.viewMode==='annotate',spread=!!job&&job.sources.length>1
 const img=annotating?a:p.previewMeta
 const fit=img?Math.min((area[0]-64)/img.width,(area[1]-58)/img.height):1
 const scale=p.zoom||fit
 function zoom(z:number){preview({zoom:z});if(!z)move([0,0])}
 useEffect(()=>{
  const node=viewport.current
  if(!node)return
  const ro=new ResizeObserver(()=>measure([node.clientWidth,node.clientHeight]))
  ro.observe(node)
  const hold=(e:KeyboardEvent)=>{
    if(e.code==='Space'&&!((e.target as HTMLElement).closest('input,textarea,select'))){space.current=e.type==='keydown';e.preventDefault()}
  }
  const release=()=>{space.current=false;drag.current=null}
  window.addEventListener('keydown',hold);window.addEventListener('keyup',hold);window.addEventListener('blur',release)
  return ()=>{ro.disconnect();window.removeEventListener('keydown',hold);window.removeEventListener('keyup',hold);window.removeEventListener('blur',release)}
 },[!!a])
 useEffect(()=>{move([0,0]);preview({zoom:0})},[job?.id,p.activeProfile,annotating])
 const overview=p.activeProfile==='video'&&canPreviewOverview(a,o,spread)
 useEffect(()=>{if(!overview&&p.letterbox)preview({letterbox:false})},[overview,p.letterbox])
 const delivery=deliveryProfiles(o)
 const multiDeliver=Array.isArray(o.deliverProfiles)&&o.deliverProfiles.length>0

 function selectStageProfile(v:Profile){
  const nextTab:InspectorTab=v==='art'?'oil':v==='abstract'?'abstract':'mount'
  if(!multiDeliver&&o.profile!==v){
    actions.change({profile:v},p.scopeGlobal&&!job?.profile)
  }
  preview({activeProfile:v,viewMode:'preview',letterbox:false,inspectorTab:nextTab})
 }

 if(!a||!job)return <main className="stage empty">
  <div className="dropCard">
   <span className="vfCorner tl" aria-hidden="true"/>
   <span className="vfCorner tr" aria-hidden="true"/>
   <span className="vfCorner bl" aria-hidden="true"/>
   <span className="vfCorner br" aria-hidden="true"/>
   <div className="negative"><Frame size={48} strokeWidth={1}/><ImagePlus size={20} strokeWidth={1.5}/></div>
   <h1>{s.busy?zh.opening:zh.empty}</h1><p>{zh.emptyHint}</p>
   <div className="flex gap-2 justify-center my-5"><button className="primaryBtn" onClick={run(()=>actions.pick())}><ImagePlus/>{zh.choose}</button><button className="outlineBtn" onClick={run(()=>actions.pick(true))}><FolderOpen/>{zh.chooseFolder}</button></div>
   <small>{zh.types}</small>
  </div></main>
 const warnings=[...new Set([...(p.dryRunData?.warnings||[]),...(p.previewMeta?.warnings||[])])].filter(w=>!w.includes('长边触及上限')||p.dryRunData?.warnings.includes(w))
 const zoomPct=Math.min(400,Math.max(10,scale*100))
 const fitPct=Math.min(400,Math.max(10,fit*100))
 return <main className="stage">
   <div className="tools">
    <nav className="seg">{profiles.map(v=><button key={v} data-profile={v} aria-label={valueLabel(v)} disabled={(v==='art'||v==='abstract')&&spread} aria-pressed={v===p.activeProfile} onClick={()=>selectStageProfile(v)}>{valueLabel(v)}{delivery.includes(v)&&<i className="delivers" aria-hidden="true" title={zh.deliverDot}/>}</button>)}</nav>
    {overview&&<nav className="seg">{[false,true].map(v=><button key={String(v)} aria-pressed={p.letterbox===v} onClick={()=>preview({letterbox:v})}>{v?zh.overview:zh.normal}</button>)}</nav>}
    {p.activeProfile==='art'&&<nav className="seg">{(['preview','annotate'] as const).map(v=><button key={v} aria-pressed={p.viewMode===v} onClick={()=>preview({viewMode:v})}>{v==='preview'?zh.proof:zh.annotate}</button>)}</nav>}
    <div className="flex-1"/>
    <button title={zh.fit} aria-pressed={!p.zoom} onClick={()=>zoom(0)}><Maximize2/></button>
    <button className="mono" aria-pressed={p.zoom===1} onClick={()=>zoom(1)}>100%</button>
    <button aria-pressed={p.showGuides} disabled={annotating} title={zh.guides} onClick={()=>preview({showGuides:!p.showGuides})}><Scan/></button>
   </div>
   {annotating&&<Brushes tool={tool} choose={choose}/>}
   <div className="viewport" ref={viewport}
    onWheel={e=>zoom(Math.min(4,Math.max(0.1,scale*Math.exp(-e.deltaY*.0015))))}
    onPointerDownCapture={e=>{if(space.current||e.button===1||(!annotating&&p.zoom)){drag.current=[e.clientX-pan[0],e.clientY-pan[1]];e.currentTarget.setPointerCapture(e.pointerId);e.stopPropagation()}}}
    onPointerMove={e=>{if(drag.current)move([e.clientX-drag.current[0],e.clientY-drag.current[1]])}}
    onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null} onDoubleClick={()=>!annotating&&zoom(0)}>
    {img&&<div className="print" style={{width:img.width*scale,height:img.height*scale,transform:'translate('+pan[0]+'px,'+pan[1]+'px)'}}>
     {annotating?<ArtAnnotationCanvas key={job.id} tool={tool}/>:<>
      <img data-testid="proof" src={p.previewUrl} draggable={false}/>
      {p.showGuides&&p.dryRunData&&<Lines layout={p.dryRunData}/>}</>}
    </div>}
    {(p.loading||s.busy)&&<>
      <div className="stageBar" role="progressbar" aria-label={s.busy?zh.opening:zh.loading}/>
      <span className="stageLoading">{s.busy?zh.opening:zh.loading}</span>
    </>}
    {p.error&&<div className="stageError">{p.error}</div>}
   </div>
   {spread&&o.progressive&&<SpreadStepBar count={job.sources.length}/>}
   <div className="statusbar" title={warnings.join(' · ')||zh.move}>
    <span className="mono">{a.width} × {a.height}</span><span className="truncate flex-1">{annotating?(tool==='accent'?zh.point:zh.pick):[a.exif.model,a.exif.focalLength,a.exif.aperture,a.exif.shutter].filter(Boolean).join(' · ')||zh.move}</span>
    {!!warnings.length&&<span className="warn truncate max-w-48"><AlertTriangle/>{warnings[0]}</span>}
    <DarkroomSlider fieldKey="stageZoom" label={zh.zoomLabel} value={zoomPct} defaultValue={fitPct} min={10} max={400} step={1} precision={0} unit="%" logarithmic compact onChange={v=>zoom(v/100)} onReset={()=>zoom(0)}/>
    <span className="mono">{p.previewMeta?.elapsedMs||'—'} ms</span>
   </div>
 </main>
}
