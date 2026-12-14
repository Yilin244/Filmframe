import {canPreviewOverview} from '@filmframe/core/document'
import {useEffect} from 'react'
import {usePlanStore,numbered,mapEntry} from './planStore'
import {usePreviewStore,preview} from './previewStore'
import type {Proof} from '../../../shared/types'
const api=window.filmframe
export function useProof(){
  const {jobs,options,photos,output,editorialMap,activeJobId,caps}=usePlanStore()
  const {activeProfile:profile,viewMode,spreadStep,letterbox}=usePreviewStore()
  useEffect(()=>{
    const requestId=usePreviewStore.getState().requestId+1
    preview({requestId,error:undefined,loading:false})
    if(!activeJobId||!caps)return
    const s=usePlanStore.getState()
    const job=numbered(s).find(j=>j.id===activeJobId)
    if(!job)return
    const q:Proof={job,profile,letterbox:profile==='video'&&letterbox&&canPreviewOverview(photos[job.sources[0]],{...caps.schema.defaults,...options,...job},job.sources.length>1),requestId,frameStep:spreadStep,plan:{options,jobs:[job],output},editorialMap}
    let live=true
    const fail=(e:Error)=>{if(live)preview({error:e.message,loading:false})}
    api.dryRun(q).then(d=>{if(live)preview({dryRunData:d})}).catch(fail)
    if(viewMode==='annotate'){
      const file=job.sources[0],subject=photos[file].subjectInfo.subject
      const accent=job.artAccent??mapEntry(s,file)?.accent
      api.samplePalette(file,subject,accent).then(livePalette=>{if(live)preview({livePalette})}).catch(fail)
      return ()=>{live=false}
    }
    preview({loading:true})
    const timer=setTimeout(()=>{
      api.renderPreview(q).then(async result=>{
        if(!live)return
        const image=new Image();image.src=result.url;await image.decode()
        if(live&&result.requestId===usePreviewStore.getState().requestId)
          preview({loading:false,previewUrl:result.url,previewMeta:result,livePalette:result.art?.palette??result.abstract?.palette})
      }).catch(fail)
    },180)
    return ()=>{live=false;clearTimeout(timer)}
  },[jobs,options,photos,output,editorialMap,activeJobId,caps,profile,viewMode,spreadStep,letterbox])
}
