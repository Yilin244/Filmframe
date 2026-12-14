import {scenarios,cleanField} from '@filmframe/core/document'
import {AbstractStatus,GearPanel} from './GearPanel'
import {FontStatus,Logos,ResourceDir} from './Resources'
import {useRef,useState} from 'react'
import {SlidersHorizontal,RotateCcw,ChevronDown,GripVertical,X,ArrowLeft,ArrowRight,FileInput,Save,ImagePlus} from 'lucide-react'
import {actions,active,effective,mapEntry,run,usePlanStore} from '../store/planStore'
import {usePreviewStore,preview} from '../store/previewStore'
import {handleError} from '../store/queueStore'
import {zh,valueLabel,fieldLabel,basename} from '../i18n/zh-CN'
import {PaletteCard} from './PaletteCard'
import {GuideList} from './ArtAnnotationCanvas'
import type {Options} from '../../../shared/types'
const api=window.filmframe
const num=new Set('videoScale quality frameStart wideThreshold tallThreshold maxVideoUpscale videoMaxLongEdge concurrency'.split(' '))
const bool=new Set('withExif preserveIcc rawBorder wideAlsoLetterbox tallAlsoLetterbox transparentOuter editorialGear progressive artColorLabels force selectedGallery'.split(' '))
const styleIds=['cinema_gate','floating_mat','museum_mat','editorial_frame','minimal']
type Scene=keyof typeof scenarios
function Block({name,children,open=false,highlight=false}:{name:string;children:React.ReactNode;open?:boolean;highlight?:boolean}){
 return <details data-section={name} className={highlight?'highlight':''} open={open||highlight}><summary>{name}<ChevronDown/></summary><section>{children}</section></details>
}
export function InspectorPanel(){
 const s=usePlanStore(),job=active(s),p=usePreviewStore(),[scope,scopeSet]=useState(false)
 const global=scope||!job
 const local=global?s.options:job!
 const o=global?{...s.caps?.schema.defaults,...s.options}:effective(s)
 const choices=s.caps?.schema.choices||{}
 const spread=!!job&&job.sources.length>1,art=p.activeProfile==='art'
 const source=job?.sources[0],entry=source&&mapEntry(s,source)
 const panels=useRef<HTMLDivElement>(null)
 const dates=useRef(new Map<string,string>())
 const dateKey=global?'global':job?.id||''
 const hidden=o.artDate===''
 const actual=effective(s)
 const chalk=actual.style==='minimal'&&actual.theme==='chalk'&&actual.bg==='solid'&&!actual.rawBorder
 const change=(values:Options)=>actions.change(values,global)
 const scene:Scene|undefined=art?'oil':actual.rawBorder?'raw':chalk?'album':actual.style==='cinema_gate'?'gate':undefined
 function applyScene(id:Scene){
   const config:Options={...scenarios[id]} as Options
   if(!spread&&job&&id!=='oil'&&id!=='raw'&&(s.photos[job.sources[0]].rawBorder||actual.preset==='flash_montage'))config.preset='gallery_card'
   change(config)
   if(job){
     if(id==='oil')preview({activeProfile:'art',viewMode:'preview'})
     else if(art)preview({activeProfile:'master',viewMode:'preview'})
   }
   const section=id==='album'?zh.album:id==='oil'?zh.oil:zh.mount
   requestAnimationFrame(()=>{
     const el=panels.current?.querySelector<HTMLDetailsElement>('details[data-section="'+section+'"]')
     if(el){el.open=true;el.scrollIntoView({block:'start'})}
   })
 }
 function field(k:string,id='f-'+k){
   const v=o[k],allowed=choices[k],override=Object.hasOwn(local,k)
   const write=(value:unknown)=>change({[k]:value})
   const name=fieldLabel(k)
   const unset=<button title={zh.override} className={'inherit '+(override?'set':'')} disabled={!override} onClick={()=>write(undefined)}><RotateCcw size={11}/></button>
   return <div key={k} className={'field '+(bool.has(k)?'toggle':'')} data-field={k}>
    <label htmlFor={id}>{name}</label>
    {allowed?<select id={id} value={String(v)} onChange={e=>write(e.target.value)}>
      {allowed.filter(x=>k!=='preset'||(spread&&!global?x==='spread_pair':x!=='spread_pair')).map(x=><option key={x} value={x} disabled={k==='profile'&&x==='art'&&spread&&!global}>{valueLabel(x)}</option>)}
    </select>:bool.has(k)?<input type="checkbox" role="switch" id={id} checked={!!v} onChange={e=>write(e.target.checked)}/>:
    k==='artNotes'?<textarea id={id} rows={3} value={String(v??'')} onChange={e=>write(e.target.value)}/>:
    <input disabled={k==='artDate'&&hidden} type={num.has(k)?'number':'text'} id={id} min={k==='frameStart'?0:0.001} max={k==='quality'?100:undefined} step="any" value={String(v??'')}
      placeholder={k==='artDate'?(hidden?zh.values.none:zh.autoDate):k==='frameNo'||k==='tag'?zh.frameAuto:k==='workTitle'&&entry?entry.workTitle:zh.defaultValue}
      onChange={e=>{const value=e.target.value;write(num.has(k)?(value===''?undefined:Number(value)):cleanField(k,value))}}/>}
    {unset}
   </div>
 }
 const fields=(keys:string)=>keys.split(' ').map(k=>field(k))
 function dateFields(){
   return <>
    {field('artDate')}
    <label className="hideDate">{zh.hideDate}<input id="hideDate" type="checkbox" role="switch" checked={hidden} onChange={e=>{
      if(e.target.checked){
        if(o.artDate)dates.current.set(dateKey,o.artDate)
        else dates.current.delete(dateKey)
        change({artDate:''})
      }else change({artDate:dates.current.get(dateKey)})
    }}/></label>
   </>
 }
 function insert(variable:string){
   const el=document.getElementById('f-caption') as HTMLInputElement
   const a=el.selectionStart??el.value.length,b=el.selectionEnd??a
   change({caption:el.value.slice(0,a)+variable+el.value.slice(b)})
   requestAnimationFrame(()=>{el.focus();el.setSelectionRange(a+variable.length,a+variable.length)})
 }
 const bindDrop=async(e:React.DragEvent)=>{
    e.preventDefault();e.stopPropagation()
    const files=await api.drop([...e.dataTransfer.files],true)
    if(files.length!==1)throw Error(zh.badAsset)
    await actions.bind(files[0])
 }
 return <aside className="inspector">
  <h2><SlidersHorizontal/>{zh.inspector}<button className="ml-auto" title={global?zh.resetGlobal:zh.resetLocal} onClick={()=>actions.reset(global)}><RotateCcw/>{zh.reset}</button></h2>
  <nav className="seg filters"><button aria-pressed={global} onClick={()=>scopeSet(true)}>{zh.global}</button><button disabled={!job} aria-pressed={!global} onClick={()=>scopeSet(false)}>{zh.local}</button></nav>
  <nav className="scenes" aria-label={zh.sceneBar}>
    {(Object.keys(scenarios) as Scene[]).map(id=><button key={id} data-scene={id} disabled={spread&&id==='oil'} aria-pressed={scene===id} onClick={()=>applyScene(id)}>{zh.scenes[id]}</button>)}
  </nav>
  <div className="panels flex-1 overflow-auto" key={job?.id} ref={panels}>
   <Block name={zh.delivery} open>
    {fields('profile preset')}
    {o.profile==='art'&&<p>{zh.exportInfo}</p>}
    {(o.profile==='video'||o.profile==='both')&&fields('videoBase videoScale')}
    {o.profile!=='video'&&fields('masterCanvas masterMaxEdge')}
    {fields('quality preserveIcc')}
   </Block>
   {spread&&job&&<Block name={zh.sequence} highlight>
    <p>{zh.reorder}</p><div className="members">{job.sources.map((src,i)=><div key={i} draggable data-testid="member"
      onDragStart={e=>e.dataTransfer.setData('application/x-filmframe',String(i))}
      onDragOver={e=>e.preventDefault()} onDrop={e=>{e.stopPropagation();e.preventDefault();const from=e.dataTransfer.getData('application/x-filmframe');if(from!=='')actions.reorder(Number(from),i)}}>
       <GripVertical/><img src={s.photos[src].thumb} draggable={false}/><span className="truncate flex-1">{basename(src)}</span>
       <button disabled={!i} onClick={()=>actions.reorder(i,i-1)}><ArrowLeft/></button><button disabled={i===job.sources.length-1} onClick={()=>actions.reorder(i,i+1)}><ArrowRight/></button>
     </div>)}</div>{field('progressive')}
   </Block>}
   {art&&job&&<Block name={zh.oil} highlight>
     {fields('workTitle artNotes artLocation')}{dateFields()}{fields('artEdge artColorLabels')}
     <PaletteCard/><GuideList/>
   </Block>}
   <Block name={zh.mount} open>
    <div className="styles">{styleIds.map(k=><button data-style={k} key={k} aria-pressed={o.style===k} onClick={()=>change({style:k})}>
      <svg viewBox="0 0 48 34" aria-hidden><rect x="1" y="1" width="46" height="32" fill={k==='floating_mat'?'#ccc6bd':k==='minimal'?'#343d47':k==='museum_mat'?'#737779':'#161819'}/>
      <rect x="5" y="4" width="38" height="23" fill="none" stroke={k==='museum_mat'?'#ddd':'transparent'} strokeWidth="3"/>
      <path d="M7 6H41V24H7Z" fill="#697481"/><path d="M7 21L19 10L27 19L32 14L41 21V24H7Z" fill="#39434f"/>
      {k==='cinema_gate'&&<path d="M7 28h7m19 0h8" stroke="#c4a472" strokeWidth="2"/>}
      {k==='editorial_frame'&&<path d="M7 28h18m5 0h11" stroke="#adb9c4"/>}</svg>{valueLabel(k)}</button>)}</div>
    {field('theme')}
    {o.style!=='minimal'&&<p className="hint">{zh.themeNote}<button className="link" onClick={()=>change({style:'minimal'})}>{zh.minimal}</button></p>}
    {field('bg')}
    {o.bg==='blur'&&o.style==='museum_mat'&&<p className="hint">{zh.museumNote}</p>}
    {fields('rawBorder transparentOuter')}
    {!!o.transparentOuter&&o.preset!=='native_frame'&&<p className="hint">{zh.transparentNote}</p>}
   </Block>
   <Block name={zh.info}>
    {field('workTitle',art?'info-title':'f-workTitle')}
    {field('caption')}
    <nav className="variables" aria-label={zh.variables}>{['camera','lens','location','date','exif','filmStock'].map(k=><button key={k} onMouseDown={e=>e.preventDefault()} onClick={()=>insert('{'+k+'}')}>{'{'+k+'}'}</button>)}</nav>
    {fields('frameNo '+(global?'frameStart ':'')+'tag showMeta withExif filmStock filmCameraLabel logoTone')}
    <Logos options={o} change={change}/>
   </Block>
   {!art&&<Block name={zh.oil}>{fields('artEdge artLocation')}{dateFields()}{fields('artNotes artColorLabels')}</Block>}
   <Block name={zh.album} highlight={chalk}>
    {field('workTitle','album-title')}
    <p>{zh.titleHint}</p>
    {!chalk&&<button className="outlineBtn w-full" onClick={()=>applyScene('album')}>{zh.activate}</button>}
    {job&&!spread&&<div className="asset" onDrop={e=>bindDrop(e).catch(handleError)} onDragOver={e=>e.preventDefault()}>
     <p>{zh.mapHint}</p>
     <button onClick={run(async()=>{const f=await api.pickAbstractImage();if(f)await actions.bind(f)})}><ImagePlus/>{zh.chooseAsset}</button>
     <AbstractStatus/>
    </div>}
    {field('editorialGear')}
    {job&&!spread&&<GearPanel/>}
    <div className="flex justify-between"><button className="outlineBtn" onClick={run(actions.loadMap)}><FileInput/>{zh.loadMap}</button>
     <button disabled={!s.editorialMap} className="outlineBtn" onClick={run(actions.saveMap)}><Save/>{zh.saveMap}</button></div>
   </Block>
   <Block name={zh.more}>
    <ResourceDir options={o} change={change} name="fontDir"/>
    <FontStatus/>{fields('wideThreshold tallThreshold wideAlsoLetterbox tallAlsoLetterbox maxVideoUpscale videoMaxLongEdge flashFit '+(global?'concurrency ':'')+'force')}
    {global&&<div className="field toggle"><label htmlFor="overlays">{fieldLabel('overlays')}</label><input type="checkbox" id="overlays" checked={!!s.extra.overlays} onChange={e=>actions.overlays(e.target.checked)}/></div>}</Block>
  </div>
 </aside>
}
