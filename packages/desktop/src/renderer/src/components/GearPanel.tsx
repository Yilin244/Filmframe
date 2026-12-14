import {useState} from 'react'
import {Camera,Plus,Trash2,ImagePlus,X} from 'lucide-react'
import {actions,run,active,usePlanStore,mapEntry} from '../store/planStore'
import {usePreviewStore} from '../store/previewStore'
import {zh,basename} from '../i18n/zh-CN'
import {Modal} from './Tools'
import type {GearKind,GearHit} from '../../../shared/types'
const api=window.filmframe
function GearDialog({close}:{close:()=>void}){
 const [input,setInput]=useState({id:'',label:'',image:'',models:'',stocks:''})
 const [error,setError]=useState(''),[busy,setBusy]=useState(false)
 const [dimensions,setSize]=useState(''),[checking,check]=useState(false)
 async function pick(){
   check(true);setError('')
   try{
     const image=await api.pickGearImage()
     if(!image)return
     const q=await api.inspectGearAsset(image)
     setInput(v=>({...v,image}))
     setSize(q.alphaBounds.width+' × '+q.alphaBounds.height)
   }catch(e){setError(String(e))}finally{check(false)}
 }
 async function add(){
   setBusy(true)
   const split=(s:string)=>s.split(/[,，]/).map(v=>v.trim()).filter(Boolean)
   try{
     await actions.gear({op:'add',id:input.id.trim(),asset:{image:input.image,label:input.label,models:split(input.models),stocks:split(input.stocks)}})
     close()
   }catch(e){setError(String(e))}finally{setBusy(false)}
 }
 return <Modal title={zh.newGear} close={close} busy={busy}>
   <p>{zh.gearPrompt}</p>
   <fieldset disabled={busy}>
    <button className="outlineBtn w-full" onClick={pick} disabled={checking}><ImagePlus/>{checking?zh.checking:input.image?basename(input.image)+' · '+dimensions:zh.chooseGear}</button>
    {(['id','label','models','stocks'] as const).map(k=><label key={k}>
      {k==='id'?zh.gearId:k==='label'?zh.gearName:zh[k]}
      <input data-gear={k} value={input[k]} onChange={e=>{const value=e.target.value;setInput(prev=>({...prev,[k]:value}))}}
        placeholder={k==='models'||k==='stocks'?zh.aliases:k==='id'?'studio-01':''}/>
    </label>)}
    {error&&<p role="alert" className="warn">{error}</p>}
    <div className="dialogEnd"><button className="primaryBtn" disabled={checking||!input.image||!input.id.trim()} onClick={add}>{zh.register}</button></div>
   </fieldset>
 </Modal>
}
function Evidence({hit}:{hit?:GearHit}){
 if(!hit)return null
 const source=zh.origin[hit.source as keyof typeof zh.origin]||hit.source
 const detail=[hit.matchedOn,hit.reason,hit.evidence].filter(Boolean).join(' · ')
 return <p className="evidence" title={detail}>{source} · {hit.label||hit.id||zh.unmatched}{detail?' · '+detail:''}</p>
}
export function GearPanel(){
 const s=usePlanStore(),job=active(s),[adding,show]=useState(false)
 const library=Object.entries(s.editorialMap?.gearAssets||{})
 const found=usePreviewStore(s=>s.dryRunData?.gear?.[0])
 const entry=job&&mapEntry(s,job.sources[0])
 return <div className="gearPanel">
   <div className="flex justify-between items-center"><strong><Camera/>{zh.libraryGear} · {library.length}</strong>
     <button className="link" onClick={()=>show(true)}><Plus/>{zh.newGear}</button>
   </div>
   {!library.length&&<p>{zh.gearPrompt}</p>}
   {library.map(([id,item])=><div className="gearRow" key={id} title={[item.image,...item.models||[],...item.stocks||[]].join(' · ')}>
     <span className="truncate flex-1">{item.label||id}</span><small className="truncate">{id}</small>
     <button title={zh.removeGear} onClick={run(()=>{if(confirm(zh.confirmRemove))return actions.gear({op:'remove',id})})}><Trash2/></button>
   </div>)}
   {(['camera','filmStock'] as GearKind[]).map(kind=>{
     const value=entry?.gear?.[kind]
     return <div key={kind}>
       <div className="field"><label htmlFor={'gear-'+kind}>{zh[kind]}</label>
        <select id={'gear-'+kind} value={value===null?'@none':value??'@auto'}
          onChange={e=>{const id=e.target.value;run(()=>actions.gear({op:'assign',kind,id:id==='@auto'?undefined:id==='@none'?null:id}))()}}>
          <option value="@auto">{zh.detect}</option><option value="@none">{zh.emptyGear}</option>
          {library.map(([id,item])=><option key={id} value={id}>{item.label||id}</option>)}
        </select>
       </div>
       <Evidence hit={found?.[kind]}/>
     </div>
   })}
   {adding&&<GearDialog close={()=>show(false)}/>}
 </div>
}
export function AbstractStatus(){
 const s=usePlanStore(),job=active(s)!,file=job.sources[0]
 const entry=mapEntry(s,file),hash=entry?.abstract?.sourceSha256||entry?.sourceSha256
 const {dryRunData:dry,error}=usePreviewStore()
 const absInfo=dry?.abstract
 const art=dry?.editorial?.items?.find(i=>i.kind==='abstract')
 const bounds=absInfo?.alphaBounds||art?.alphaBounds||s.assets[file]?.alphaBounds
 const messages=dry?.editorial
   ?[...(dry.editorial.warnings||[]).map(w=>w.reason+(w.requested?' · '+w.requested.width+' × '+w.requested.height:'')),
     ...(dry.editorial.reasons||[]),...(dry.editorial.skipped||[]).map(s=>s.reason)]
   :(s.assets[file]?.warnings||[])
 if(!entry?.abstract?.image)return null
 return <div className="abstractBound">
   <div className="binding">
     <span className="truncate flex-1" title={entry.abstract.image}>{basename(entry.abstract.image)}</span>
     <button type="button" className="link" title={zh.unbindAbstract} onClick={run(()=>actions.bind(null))}><X size={12}/>{zh.unbindAbstract}</button>
   </div>
   {bounds&&<small className="mono">α &gt; 8 · {bounds.width} × {bounds.height}{art?.scale?' · '+zh.scale+' '+(art.scale.x*100).toFixed(1)+'%':''}</small>}
   <small className={hash&&!error?'bound':'warn'} title={hash}>{hash?zh.bound+' · SHA256 '+hash.slice(0,10):zh.noBinding}</small>
   {messages.map((m,i)=><p key={i} className="warn">{m}</p>)}
 </div>
}
