import {RotateCcw} from 'lucide-react'
import {actions,usePlanStore,active,mapEntry} from '../store/planStore'
import {usePreviewStore} from '../store/previewStore'
import {zh,colorName} from '../i18n/zh-CN'
export function PaletteCard(){
 const palette=usePreviewStore(s=>s.livePalette)
 const s=usePlanStore(),job=active(s)
 return <div className="colors">
  <div className="flex items-center justify-between">{zh.colors}<button onClick={()=>actions.autoPalette()}><RotateCcw/>{zh.autoColor}</button></div>
  <div className="grid grid-cols-4 gap-2">{palette?.map(c=><section key={c.role} data-testid="swatch" title={JSON.stringify(c.region||c.method)}>
   <div style={{background:c.hex}}/><label>{zh.roles[c.role as keyof typeof zh.roles]}</label><small>{c.hex}</small><small>{(c.share*100).toFixed(1)}%</small><span title={c.name}>{colorName(c.name)}</span>
  </section>)}</div>
 </div>
}
