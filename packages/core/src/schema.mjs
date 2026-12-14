import {defaults,presets} from './presets/index.mjs'
import {STYLE_IDS,STYLE_SPECS} from './styles.mjs'
import {dimensions} from './layout.mjs'
import {ART_PAPER_IDS,ART_DECOR_IDS} from './document/art-presets.mjs'
import {ABSTRACT_STYLE_IDS,ABSTRACT_LAYOUT_IDS,ABSTRACT_PALETTE_IDS,ABSTRACT_PAPER_IDS} from './document/abstract-presets.mjs'
import {DELIVER_PROFILE_ORDER} from './document/actions.mjs'
export const guideKinds=['focus','water','sky','snow','trees']
const choices={
  profile:['both','video','master','art','abstract'],
  preset:['auto',...Object.keys(presets).filter(p=>p!=='cinema_235_matte')],
  theme:['obsidian','chalk'],
  style:STYLE_IDS,
  bg:['solid','blur'],
  masterCanvas:['auto','16:9'],
  logoTone:['silver','dark','original'],
  showMeta:['auto','true','false'],
  flashFit:['cover','contain'],
  artEdge:['organic','vignette'],
  artPaper:[...ART_PAPER_IDS],
  artDecor:[...ART_DECOR_IDS],
  abstractStyle:[...ABSTRACT_STYLE_IDS],
  abstractLayout:[...ABSTRACT_LAYOUT_IDS],
  abstractPalette:[...ABSTRACT_PALETTE_IDS],
  abstractPaper:[...ABSTRACT_PAPER_IDS]
}
export function getOptionSchema(){
  return {defaults,choices,guideKinds,styles:STYLE_SPECS,formats:['jpg','jpeg','png','tif','tiff','webp'],ranges:{
    quality:[1,100],frameStart:[0,Number.MAX_SAFE_INTEGER],
    artStyle:[1,5],artExtend:[0,4],artBrushScale:[0.5,2.0],artAbstraction:[0,100],artImpasto:[0,100],artChroma:[0,100],
    abstractDensity:[1,5],abstractFidelity:[1,5],
    videoScale:[0.5,3.0],maxVideoUpscale:[1.0,4.0],wideThreshold:[1.3,3.5],tallThreshold:[0.3,0.9],concurrency:[1,12]
  }}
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
function parseArtNumber(val,name,lo,hi,integer){
  if(val===undefined)return undefined
  if(typeof val!=='number'&&typeof val!=='string')throw Error(name+' 必须为 '+lo+'–'+hi+' 的'+(integer?'整数':'实数'))
  if(typeof val==='string'){
    const trimmed=val.trim()
    if(!trimmed)throw Error(name+' 不能为空或纯空白')
    if(integer&&trimmed.includes('.'))throw Error(name+' 必须为 '+lo+'–'+hi+' 的整数')
    val=Number(trimmed)
  }
  if(!Number.isFinite(val)||(integer&&!Number.isInteger(val))||val<lo||val>hi){
    throw Error(name+' 必须为 '+lo+'–'+hi+' 的'+(integer?'整数':'实数'))
  }
  return val
}
function normalizeDeliverProfiles(val){
  if(val===undefined)return undefined
  let items
  if(typeof val==='string'){
    if(!val.trim())throw Error('deliverProfiles 不能为空')
    items=val.split(',').map(s=>s.trim())
  }else if(Array.isArray(val)){
    items=val
  }else{
    throw Error('deliverProfiles 必须为档位数组')
  }
  if(!items.length||items.some(p=>typeof p!=='string'||!DELIVER_PROFILE_ORDER.includes(p))){
    throw Error('deliverProfiles 仅支持 video、master、art、abstract 非空组合')
  }
  const set=new Set(items)
  return DELIVER_PROFILE_ORDER.filter(p=>set.has(p))
}
export function checkOptions(opt){
  const o={...defaults,...visualOptions(opt)}
  if(o.artStyle===undefined)o.artStyle=defaults.artStyle
  if(o.artExtend===undefined)o.artExtend=defaults.artExtend
  if(o.abstractDensity===undefined)o.abstractDensity=defaults.abstractDensity
  if(o.abstractFidelity===undefined)o.abstractFidelity=defaults.abstractFidelity
  o.artStyle=parseArtNumber(o.artStyle,'artStyle',1,5,true)
  o.artExtend=parseArtNumber(o.artExtend,'artExtend',0,4,true)
  o.artBrushScale=parseArtNumber(o.artBrushScale,'artBrushScale',0.5,2.0,false)
  o.artAbstraction=parseArtNumber(o.artAbstraction,'artAbstraction',0,100,false)
  o.artImpasto=parseArtNumber(o.artImpasto,'artImpasto',0,100,false)
  o.artChroma=parseArtNumber(o.artChroma,'artChroma',0,100,false)
  o.abstractDensity=parseArtNumber(o.abstractDensity,'abstractDensity',1,5,true)
  o.abstractFidelity=parseArtNumber(o.abstractFidelity,'abstractFidelity',1,5,true)
  if(typeof o.abstractShowPalette!=='boolean')throw Error('abstractShowPalette 必须是布尔值')
  o.deliverProfiles=normalizeDeliverProfiles(o.deliverProfiles)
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
