import {useEffect} from 'react'
import {usePreviewStore,preview} from '../store/previewStore'
import {zh} from '../i18n/zh-CN'
export function SpreadStepBar({count}:{count:number}){
 const step=usePreviewStore(s=>s.spreadStep)
 useEffect(()=>{
  const key=(e:KeyboardEvent)=>{
    if((e.target as HTMLElement).closest('input,textarea,select'))return
    const n=e.key==='ArrowLeft'?step-1:e.key==='ArrowRight'?step+1:Number(e.key)
    if(n>=1&&n<=count){preview({spreadStep:n});e.preventDefault()}
  }
  window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key)
 },[count,step])
 return <nav className="seg steps">{Array.from({length:count},(_,k)=><button aria-pressed={step===k+1} key={k} onClick={()=>preview({spreadStep:k+1})}>{zh.step} {k+1} {zh.beat}</button>)}</nav>
}
