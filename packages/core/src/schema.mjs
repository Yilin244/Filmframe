import {defaults,presets} from './presets/index.mjs'
import {STYLE_IDS,STYLE_SPECS} from './styles.mjs'
import {dimensions} from './layout.mjs'
export const guideKinds=['focus','water','sky','snow','trees']
const choices={profile:['both','video','master','art'],preset:['auto',...Object.keys(presets).filter(p=>p!=='cinema_235_matte')],theme:['obsidian','chalk'],style:STYLE_IDS,bg:['solid','blur'],masterCanvas:['auto','16:9'],logoTone:['silver','dark','original'],showMeta:['auto','true','false'],flashFit:['cover','contain'],artEdge:['organic','vignette']}
export function getOptionSchema(){
  return {defaults,choices,guideKinds,styles:STYLE_SPECS,formats:['jpg','jpeg','png','tif','tiff','webp'],ranges:{quality:[1,100],frameStart:[0,Number.MAX_SAFE_INTEGER]}}
}
export function validateHints(guide,accent){
  const unit=n=>Number.isFinite(n)&&n>=0&&n<=1
  if(accent!==undefined&&(!Array.isArray(accent)||accent.length!==2||!accent.every(unit)))throw Error('artAccent 需要归一化坐标')
  if(guide!==undefined&&(!Array.isArray(guide)||guide.some(g=>!guideKinds.includes(g?.kind)||!Array.isArray(g.box)||g.box.length!==4||!g.box.every(unit)||g.box[0]>=g.box[2]||g.box[1]>=g.box[3])))throw Error('artGuide 需要有效类型及归一化矩形')
}
export function visualOptions({noExif,...fields}={}){
  if(noExif===true&&fields.withExif===undefined)fields.withExif=false
  return fields
}
export function checkOptions(opt){
  const o={...defaults,...visualOptions(opt)}
  for(const [key,allowed] of Object.entries(choices))if(!allowed.includes(o[key]))throw Error(key+' 无效 '+o[key])
  for(const key of ['videoScale','wideThreshold','tallThreshold','maxVideoUpscale','videoMaxLongEdge','concurrency','masterMaxEdge']){
    if(o[key]===undefined || key==='masterMaxEdge'&&o[key]==='auto')continue
    o[key]=Number(o[key])
    if(!Number.isFinite(o[key])||o[key]<=0||(['concurrency','videoMaxLongEdge','masterMaxEdge'].includes(key)&&!Number.isInteger(o[key])))throw Error(key+' 必须为正数')
  }
  if(typeof o.withExif!=='boolean')throw Error('withExif 必须是布尔值')
  if(typeof o.preserveIcc!=='boolean')throw Error('preserveIcc 必须是布尔值')
  if(typeof o.rawBorder!=='boolean')throw Error('rawBorder 必须是布尔值')
  for(const field of ['frameNo','tag']){
    if(typeof o[field]!=='string'||!o[field].trim())throw Error(field+' 需要 auto、none 或文本')
  }
  o.frameStart=Number(o.frameStart)
  if(!Number.isSafeInteger(o.frameStart)||o.frameStart<0)throw Error('frameStart 必须为非负安全整数')
  if(o.quality!==undefined){
    o.quality=Number(o.quality)
    if(!Number.isInteger(o.quality)||o.quality<1||o.quality>100)throw Error('quality 必须为 1–100 的整数')
  }
  if(o.tallThreshold>=o.wideThreshold)throw Error('构图阈值顺序错误')
  if(dimensions(o.videoBase).some(n=>n*o.videoScale>65500)||o.videoMaxLongEdge<2)throw Error('视频尺寸超限')
  if(o.editorialMap!==undefined&&(typeof o.editorialMap!=='string'||!o.editorialMap.trim()))throw Error('editorialMap 必须是非空路径')
  if(o.editorialGear!==undefined&&typeof o.editorialGear!=='boolean')throw Error('editorialGear 必须是布尔值')
  for(const key of ['artLocation','artDate','artNotes','workTitle'])if(o[key]!==undefined&&typeof o[key]!=='string')throw Error(key+' 必须是文本')
  if(o.artColorLabels!==undefined&&typeof o.artColorLabels!=='boolean')throw Error('artColorLabels 必须是布尔值')
  validateHints(o.artGuide,o.artAccent)
  for(const key of ['progressive','transparentOuter','wideAlsoLetterbox','tallAlsoLetterbox','force','selectedGallery'])
    if(o[key]!==undefined&&typeof o[key]!=='boolean')throw Error(key+' 必须为布尔值')
  for(const key of ['fontDir','logoDir','logo','caption','filmCameraLabel','filmStock'])
    if(o[key]!==undefined&&typeof o[key]!=='string')throw Error(key+' 必须是文本')
  if(!Array.isArray(o.chapterGroups)||o.chapterGroups.some(g=>typeof g!=='string'||!g.trim()||/[\\/]/.test(g)||g==='..'||g==='.'))throw Error('chapterGroups 需要目录名数组')
  if(!Array.isArray(o.tagRules)||o.tagRules.some(r=>!r||typeof r.contains!=='string'||!r.contains||typeof r.label!=='string'))throw Error('tagRules 需要 contains 与 label')
  return o
}
