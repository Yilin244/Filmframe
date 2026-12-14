import {useState} from 'react'
import {MatteDialog,ChapterDialog} from './Tools'
import {FilePlus2,Clapperboard,FolderTree,Aperture,ImagePlus,FolderOpen,FileInput,Save,Download,Layers3} from 'lucide-react'
import {actions,run,usePlanStore} from '../store/planStore'
import {useQueueStore} from '../store/queueStore'
import {zh,basename} from '../i18n/zh-CN'
export function TopBar(){
 const s=usePlanStore(),running=useQueueStore(q=>q.status==='running')
 const [tool,setTool]=useState<'matte'|'chapter'>()
 return <header className="top">
   <div className="brand"><Aperture size={16} strokeWidth={1.75}/><strong>{zh.brand}</strong><small>{zh.studio}</small></div>
   <button title={zh.newWorkspace} onClick={run(actions.clear)} disabled={running}><FilePlus2/>{zh.newLabel}</button>
   <button onClick={run(()=>actions.pick())}><ImagePlus/>{zh.files}</button>
   <button onClick={run(()=>actions.pick(true))}><FolderOpen/>{zh.folder}</button>
   <button disabled={running} onClick={()=>setTool('chapter')}><FolderTree/>{zh.chapter}</button>
   <i/><button disabled={running} onClick={run(actions.load)}><FileInput/>{zh.load}</button>
   <button onClick={run(actions.save)} disabled={!s.jobs.length}><Save/>{zh.save}{s.dirty&&<b className="dot"/>}</button>
   <span className="truncate subtle flex-1 topNotice">{s.notice||(s.planFilePath&&basename(s.planFilePath))}</span>
   <i/><button disabled={running} onClick={()=>setTool('matte')}><Clapperboard/>{zh.matte}</button>
   <button disabled={!s.activeJobId||running} onClick={run(()=>actions.export(true))} className="outlineBtn"><Download/>{zh.current}</button>
   <button aria-label={zh.batch} disabled={!s.jobs.length||running} onClick={run(()=>actions.export())} className="primaryBtn"><Layers3/>{zh.batch}{!!s.jobs.length&&<span className="mono">{s.jobs.length}</span>}</button>
   {tool==='matte'&&<MatteDialog close={()=>setTool(undefined)}/>}
   {tool==='chapter'&&<ChapterDialog close={()=>setTool(undefined)}/>}
 </header>
}
