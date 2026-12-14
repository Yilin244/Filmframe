import {useEffect,useRef,useState} from 'react'
import {FolderOpen,Plus,X} from 'lucide-react'
import {actions,run,usePlanStore} from '../store/planStore'
import {message} from '../store/queueStore'
import {zh} from '../i18n/zh-CN'
import type {MatteResult,TagRule} from '../../../shared/types'
const api=window.filmframe
type ToolProps={close:()=>void}
export function Modal({title,children,close,busy=false}:{title:string;children:React.ReactNode;busy?:boolean}&ToolProps){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[])
 return <dialog ref={ref} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
  <h3>{title}<button title={zh.close} disabled={busy} onClick={close}><X/></button></h3>
  {children}
 </dialog>
}
export function MatteDialog({close}:ToolProps){
 const [ratio,setRatio]=useState('2.35:1'),[sizes,setSizes]=useState('3840x2160, 5760x3240')
 const [output,setOutput]=useState(''),[result,setResult]=useState<MatteResult>(),[busy,setBusy]=useState(false),[error,setError]=useState('')
 async function render(){
  setBusy(true);setError('');setResult(undefined)
  try{
    const r=await api.exportMatte({output,ratio,sizes})
    setResult(r)
    r.outputs.forEach(o=>message(zh.matteReady+' · '+o.path))
  }catch(e){setError(String(e))}finally{setBusy(false)}
 }
 return <Modal title={zh.matteTitle} close={close} busy={busy}>
  <p>{zh.matteInfo}</p>
  <fieldset disabled={busy}>
   <label>{zh.ratio}<input value={ratio} onChange={e=>{setRatio(e.target.value);setResult(undefined)}}/></label>
   <nav className="seg">{['2.35:1','2.39:1','1.85:1','2.00:1'].map(r=><button key={r} aria-pressed={ratio===r} onClick={()=>{setRatio(r);setResult(undefined)}}>{r}</button>)}</nav>
   <label>{zh.sizes}<input value={sizes} onChange={e=>{setSizes(e.target.value);setResult(undefined)}}/></label>
   <button className="outlineBtn w-full" onClick={run(async()=>{const dir=await api.pickDirectory(true);if(dir){setOutput(dir);setResult(undefined)}})}>
    <FolderOpen/><span className="truncate" title={output}>{output||zh.output}</span>
   </button>
  </fieldset>
  {error&&<p className="warn" role="alert">{error}</p>}
  {result&&<section className="matteResult"><b>{zh.matteReady}</b>{result.outputs.map(o=><button key={o.path} onClick={run(()=>api.openPath(o.path))} title={o.path}>
   <span>{o.width} × {o.height} · {zh.windowHeight} {o.windowHeight} px</span><small>{o.path}</small>
  </button>)}</section>}
  <div className="dialogEnd">
   {result&&<button onClick={run(()=>api.openPath(output))}><FolderOpen/>{zh.open}</button>}
   <button className="primaryBtn" onClick={render} disabled={busy||!output||!ratio.trim()||!sizes.trim()}>{busy?zh.matteBusy:zh.exportMatte}</button>
  </div>
 </Modal>
}
export function ChapterDialog({close}:ToolProps){
 const options=usePlanStore(s=>s.options)
 const [groups,update]=useState<string[]>(options.chapterGroups||[])
 const [rules,setRules]=useState<TagRule[]>(options.tagRules||[])
 const [gallery,setGallery]=useState(!!options.selectedGallery)
 const [error,setError]=useState(''),[busy,setBusy]=useState(false)
 async function apply(){
  const chapterGroups=Array.from(groups,v=>v?.trim()||'')
  while(chapterGroups.length&&!chapterGroups.at(-1))chapterGroups.pop()
  if(chapterGroups.some(v=>!v)){setError(zh.chapterMissing);return}
  const tagRules=rules.map(({contains,label})=>({contains:contains.trim(),label:label.trim()}))
  if(tagRules.some(r=>!r.contains||!r.label)){setError(zh.chapterInvalid);return}
  setBusy(true);setError('')
  try{if(await actions.chapter({chapterGroups,tagRules,selectedGallery:gallery}))close()}
  catch(e){setError(String(e))}finally{setBusy(false)}
 }
 return <Modal title={zh.chapterTitle} close={close} busy={busy}>
  <p>{zh.groupInfo}</p>
  <fieldset disabled={busy}>
   {Array.from({length:Math.max(3,groups.length)},(_,i)=><label key={i}>{zh.groupNames[i]||zh.groups+(i+1)}
    <input value={groups[i]||''} onChange={e=>{const copy=groups.slice();copy[i]=e.target.value;update(copy)}}/></label>)}
   <label>{zh.labels.selectedGallery}<input type="checkbox" checked={gallery} onChange={e=>setGallery(e.target.checked)}/></label>
   <div className="flex items-center justify-between">{zh.rules}<button onClick={()=>setRules([...rules,{contains:'',label:''}])}><Plus/>{zh.addRule}</button></div>
   {rules.map((rule,i)=><div className="flex gap-2" key={i}>
     {(['contains','label'] as const).map(k=><input key={k} placeholder={k==='contains'?zh.keyword:zh.ruleLabel} value={rule[k]} onChange={e=>setRules(rules.map((r,n)=>n===i?{...r,[k]:e.target.value}:r))}/>)}
     <button title={zh.clear} onClick={()=>setRules(rules.filter((_,n)=>n!==i))}><X/></button>
   </div>)}
   {error&&<p className="warn" role="alert">{error}</p>}
   <div className="dialogEnd"><button className="primaryBtn" onClick={apply}><FolderOpen/>{busy?zh.opening:zh.chooseChapter}</button></div>
  </fieldset>
 </Modal>
}
