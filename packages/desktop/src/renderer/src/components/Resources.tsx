import {FolderOpen,FileImage,X,ChevronDown} from 'lucide-react'
import {zh,basename} from '../i18n/zh-CN'
import {run,usePlanStore} from '../store/planStore'
import {usePreviewStore} from '../store/previewStore'
import type {Options} from '../../../shared/types'
type Props={options:Options;change:(patch:Options)=>void}
const api=window.filmframe
export function ResourceDir({options,change,name}:{name:'fontDir'|'logoDir'}&Props){
 const file=options[name],label=zh[name]
 return <div className="resource">
   <span>{label}</span>
   <button title={label} onClick={run(async()=>{
     const dir=name==='fontDir'?await api.pickFontDir():await api.pickLogoDir()
     if(dir)change(name==='fontDir'?{fontDir:dir}:{logoDir:dir,logo:'auto'})
   })}><FolderOpen/>{zh.select}</button>
   <button title={zh.clear+label} disabled={!file} onClick={()=>change({[name]:undefined})}><X/></button>
   {file&&<small className="truncate" title={file}>{file}</small>}
 </div>
}
export function Logos({options,change}:Props){
 const logo=options.logo||'auto'
 return <>
   <ResourceDir options={options} change={change} name="logoDir"/>
   <div className="resource"><span>{zh.customLogo}</span>
    <button className="link" onClick={run(async()=>{
      const file=await api.pickLogoFile()
      if(file)change({logo:file})
    })}><FileImage/>{zh.localLogo}</button>
    <button title={zh.clear+zh.customLogo} onClick={()=>change({logo:undefined})}><X/></button>
   </div>
   <nav className="seg logoMode">{['auto','none'].map(k=><button key={k} aria-pressed={k===logo} onClick={()=>change({logo:k})}>{k==='auto'?zh.auto:zh.values.none}</button>)}
    {!['auto','none'].includes(logo)&&<button className="truncate" aria-pressed="true" title={logo}>{basename(logo)}</button>}
   </nav>
 </>
}
export function FontStatus({open=false}:{open?:boolean}){
 const defaults=usePlanStore(s=>s.caps?.fonts)
 const current=usePreviewStore(s=>s.dryRunData?.fontSources)
 return <details className="subFold" open={open}>
   <summary>{zh.fontMapSummary}<ChevronDown/></summary>
   <div className="fontStatus">
     {Object.entries(current||defaults||{}).map(([alias,file])=><div key={alias} title={file}>
      <small>{alias}</small>
      <span>{defaults?.[alias]!==file?zh.external:/assets[\\/]fonts/.test(file)?zh.builtIn:zh.system}</span>
      <small className="truncate">{basename(file)}</small>
     </div>)}
   </div>
 </details>
}
