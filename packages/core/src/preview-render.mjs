import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {preparePlan} from './planner.mjs'
import {withFonts} from './theme.mjs'
import {aspect,dimensions} from './layout.mjs'
import {renderArt} from './art.mjs'
import {renderAbstract} from './abstract-render.mjs'
import {renderProfile} from './renderer.mjs'

export async function renderPreview(job,options={},context={}){
  const start=performance.now()
  const {profile='master',maxEdge=1400,frameStep,signal}=context
  if(!['master','video','art','abstract'].includes(profile)||!Number.isInteger(maxEdge)||maxEdge<64||maxEdge>8192)throw Error('预览尺寸或档位无效')
  const override={profile,deliverProfiles:undefined,preserveIcc:false,quality:84,masterMaxEdge:maxEdge}
  if(profile==='video'){
    const base=dimensions(job.videoBase??options.videoBase??'3840x2160')
    const k=Math.min(1,Math.floor(maxEdge/2)*2/Math.max(...base))
    Object.assign(override,{videoBase:base.map(v=>Math.max(2,2*Math.round(v*k/2))).join('x'),videoScale:1,videoMaxLongEdge:maxEdge})
  }
  const {entries:[{images,preset,masterPreset,o,editorial,fontSources}]}=await preparePlan({options,jobs:[job],output:os.tmpdir()},override,context)
  const temp=await fs.mkdtemp(path.join(context.tempDir||os.tmpdir(),'filmframe-preview-'))
  try{
    const overview=profile==='video'&&context.letterbox===true
    if(overview)o.tallOverview=aspect(images[0].width/images[0].height,o)==='ultra_tall'
    const q=await withFonts(fontSources,()=>profile==='art'?renderArt(images,o,temp,'proof',temp,signal,true):
      profile==='abstract'?renderAbstract(images,o,temp,'proof',temp,editorial,signal,true):
      renderProfile(images,profile==='master'?masterPreset:preset,profile,o,temp,'proof',temp,overview,editorial,signal))
    const {path:file,sequenceFrames,...meta}=q
    const imagePath=sequenceFrames[frameStep-1]||file
    const dataBuffer=await fs.readFile(imagePath)
    return {...meta,fontSources,dataBuffer,format:path.extname(file).slice(1),sequenceFrames:sequenceFrames.map((_,i)=>i+1),
      layout:{width:q.width,height:q.height,photoRects:q.photoRects,cardRect:q.cardRect,art:q.art,editorial:q.editorial,abstract:q.abstract},
      elapsedMs:Math.round(performance.now()-start)}
  }finally{await fs.rm(temp,{recursive:true,force:true,maxRetries:5})}
}
