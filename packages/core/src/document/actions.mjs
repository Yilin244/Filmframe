// Browser-safe document operations. No Node, filesystem or rendering dependencies.
export const makeJob=source=>({id:crypto.randomUUID(),sources:[source]})
export function patchOptions(target,patch){
  const out={...target,...patch}
  for(const [key,value] of Object.entries(patch))if(value===undefined)delete out[key]
  if(['frameStart','frameNo','style','preset','rawBorder','transparentOuter'].some(k=>k in patch))delete out.frameNumbers
  if('tag' in patch)delete out.resolvedTag
  return out
}
export function mergeSpread(jobs,ids){
  const selected=jobs.filter(j=>ids.includes(j.id))
  if(selected.length<2||selected.length>3||selected.some(j=>j.sources.length!==1))throw Error('请选择两至三张单图')
  const job={id:crypto.randomUUID(),preset:'spread_pair',sources:selected.flatMap(j=>j.sources),
    progressive:true,profile:'video',members:selected}
  return {jobs:jobs.flatMap(j=>j===selected[0]?[job]:selected.includes(j)?[]:[j]),job}
}
export function splitSpread(jobs,id){
  const group=jobs.find(j=>j.id===id)
  const parts=group.sources.map((source,i)=>{
    const member=group.members?.[i]
    return member?.sources?.[0]===source?member:makeJob(source)
  })
  return {jobs:jobs.flatMap(j=>j===group?parts:[j]),job:parts[0]}
}
export function reorderSpread(job,from,to){
  const move=items=>{
    const copy=[...items]
    copy.splice(to,0,...copy.splice(from,1))
    return copy
  }
  return {...job,sources:move(job.sources),...(job.members?{members:move(job.members)}:{})}
}
export function resetJob(job){
  const {id,sources,members}=job
  return {id,sources,...(sources.length>1?{preset:'spread_pair',members}:{})}
}
export function moveGuide(guides,from,to){
  const next=[...guides]
  const [item]=next.splice(from,1)
  if(to!=null)next.splice(to,0,item)
  return next
}
export function subjectPoint([x,y],rect){
  const clamp=v=>Math.max(0,Math.min(1,v))
  return [clamp((x-rect.left)/rect.width),clamp((y-rect.top)/rect.height)]
}
export {aspect,photoAspect,canPreviewOverview} from './aspect.mjs'
export {normalizeKey,mapKey,mapEntry} from './matching.mjs'
export const DELIVER_PROFILE_ORDER=['video','master','art','abstract']
export function deliveryProfiles(o){
  if(Array.isArray(o.deliverProfiles)&&o.deliverProfiles.length>0){
    const set=new Set(o.deliverProfiles)
    return DELIVER_PROFILE_ORDER.filter(p=>set.has(p))
  }
  if(o.profile==='art')return ['master','art']
  if(o.profile==='abstract')return ['abstract']
  if(o.profile==='both')return o.videoOnlyWhenBoth&&o.preset==='flash_montage'?['video']:['video','master']
  return [o.profile||'master']
}
export const scenarios={
  gate:{style:'cinema_gate',theme:'obsidian',bg:'solid',rawBorder:false,transparentOuter:false},
  album:{style:'minimal',theme:'chalk',bg:'solid',showMeta:'true',rawBorder:false,transparentOuter:false},
  oil:{profile:'art'},
  raw:{rawBorder:true,transparentOuter:false}
}
export function cleanField(key,value){
  return ['masterMaxEdge','frameNo','tag','videoBase','artDate'].includes(key)&&!value.trim()?undefined:value
}
export {numberedJobs} from './frames.mjs'
export {ART_STYLE_LEVELS,ART_EXTEND_LEVELS,ART_PAPER_PRESETS,ART_PAPER_IDS,ART_DECOR_MODES,ART_DECOR_IDS,resolveArtRecipe} from './art-presets.mjs'
export {ABSTRACT_STYLES,ABSTRACT_LAYOUTS,ABSTRACT_DENSITY_LEVELS,ABSTRACT_FIDELITY_LEVELS,ABSTRACT_PALETTES,ABSTRACT_PAPERS,ABSTRACT_STYLE_IDS,ABSTRACT_LAYOUT_IDS,ABSTRACT_PALETTE_IDS,ABSTRACT_PAPER_IDS,resolveAbstractRecipe} from './abstract-presets.mjs'
