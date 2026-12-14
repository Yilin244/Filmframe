import {useEffect,useState} from 'react'
import {TopBar} from './components/TopBar'
import {FilmstripSidebar} from './components/FilmstripSidebar'
import {StageViewport} from './components/StageViewport'
import {InspectorPanel} from './components/InspectorPanel'
import {QueueDrawer} from './components/QueueDrawer'
import {actions,usePlanStore} from './store/planStore'
import {attachQueue,handleError,useQueueStore} from './store/queueStore'
import {zh} from './i18n/zh-CN'
import './styles/darkroom.css'
export default function App(){
 const [over,set]=useState(false)
 const session=usePlanStore(s=>s.session)
 const pending=usePlanStore(s=>s.dirty||s.mapDirty)
 const running=useQueueStore(s=>s.status==='running')
 useEffect(()=>{window.filmframe.setCloseGuard(pending||running).catch(handleError)},[pending,running])
 useEffect(()=>{actions.init().catch(handleError);return attachQueue()},[])
 return <div className="app" onDragOver={e=>{e.preventDefault();set(e.dataTransfer.types.includes('Files'))}}
   onDragLeave={e=>{if(!e.relatedTarget)set(false)}}
   onDragEnd={()=>set(false)}
   onDropCapture={()=>set(false)}
   onDrop={e=>{e.preventDefault();if(e.dataTransfer.files.length)window.filmframe.drop([...e.dataTransfer.files]).then(actions.add).catch(handleError)}}>
   <TopBar/><div className="work" key={session}><FilmstripSidebar/><StageViewport/><InspectorPanel/></div><QueueDrawer/>
   {over&&<div className="dragTarget">{zh.empty}</div>}
 </div>
}
