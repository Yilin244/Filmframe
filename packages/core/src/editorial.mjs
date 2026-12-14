// 白底画册层：逐图器材识别、抽象素材解码与纸面装饰排版。只在显式启用且有连续柔白纸面时生效。
import fs from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {createCanvas} from '@napi-rs/canvas'
import {themes,fontSpec} from './theme.mjs'
import {textLayer} from './overlay.mjs'
import {layout,aspect,dimensions} from './layout.mjs'

export const EDITORIAL_IMPL='editorial-2.0'
const ALNUM=/[A-Za-z0-9]/
const SEP='[\\s_\\-.]*'
const SOFTWARE_RE=/(adobe|photoshop|lightroom|capture\s*one|darktable|rawtherapee|affinity|gimp|pixelmator|vuescan|silverfast|epson|noritsu|frontier|flextight|phocus|scanner|tiff\s*file|digital\s*ice|irfanview|faststone|windows\s*photo|nikon\s*scan|scangear|hs-1800|sp-3000)/i
// 画册层面积上限：参考图自身约 8.6%，按用户「底部图形放大」的要求放宽到 12%
const EDGE_RATIO=0.02, CLEAR_RATIO=0.012, AREA_RATIO=0.12
const BAND_RATIO={video:0.12, master:0.14}, SIDE_RATIO=0.24
// 白底画册版式：照片上移，底部留白带放大到画布高的三成
const ALBUM_BAND={video:0.30, master:0.30}, ALBUM_TOP=0.022, ALBUM_SIDE=0.022, ALBUM_MASTER_PAD=0.03
const PORTRAIT_MASTER_SIDE=0.055, PORTRAIT_VIDEO_BAND=0.20, PORTRAIT_ART_WIDTH=0.68
const TITLE_TRACK=0.32, TITLE_MAX_RATIO=0.13, ABSTRACT_RATIO=0.52, TITLE_GAP_RATIO=0.09
const measureCtx=createCanvas(8,8).getContext('2d')

const isObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const fail=msg=>{throw Error('画册映射无效：'+msg)}
import {normalizeKey,mapEntry} from './document/matching.mjs'
export {normalizeKey}
export async function sha256File(file){
  const h=createHash('sha256')
  for await(const chunk of createReadStream(file))h.update(chunk)
  return h.digest('hex')
}

function aliasesOf(list,id,field){
  if(list===undefined)return []
  if(!Array.isArray(list))fail('器材 '+id+' 的 '+field+' 必须是数组')
  for(const v of list)if(typeof v!=='string'||!v.trim())fail('器材 '+id+' 的 '+field+' 含空别名')
  return list.map(v=>v.trim())
}

export async function loadEditorialMap(file,{baseDir,data}={}){
  const abs=path.resolve(baseDir||process.cwd(),file)
  if(data===undefined){
  let raw
  try{raw=await fs.readFile(abs,'utf8')}catch(e){throw Error('画册映射无法读取：'+abs+'（'+(e.code||e.message)+'）')}
  raw=raw.replace(/^\uFEFF/,'')   // Windows 记事本等工具保存的 UTF-8 BOM
  try{data=JSON.parse(raw)}catch(e){fail('JSON 解析失败：'+e.message)}
  }
  if(!isObject(data))fail('顶层必须是对象')
  if(data.schemaVersion!=='1.0')fail('schemaVersion 必须为 "1.0"')
  const dir=path.dirname(abs)
  const sourceRoot=data.sourceRoot?path.resolve(dir,data.sourceRoot):dir
  const gearAssets=Object.create(null)
  if(data.gearAssets!==undefined){
    if(!isObject(data.gearAssets))fail('gearAssets 必须是对象')
    for(const [id,asset] of Object.entries(data.gearAssets)){
      if(!/^[\w.-]{1,80}$/.test(id))fail('器材 id 非法：'+id)
      if(!isObject(asset))fail('器材 '+id+' 必须是对象')
      if(typeof asset.image!=='string'||!asset.image.trim())fail('器材 '+id+' 缺少 image')
      gearAssets[id]={id,image:path.resolve(dir,asset.image),relImage:asset.image,
        models:aliasesOf(asset.models,id,'models'),stocks:aliasesOf(asset.stocks,id,'stocks'),
        label:typeof asset.label==='string'&&asset.label.trim()?asset.label.trim():id}
    }
  }
  const photos=Object.create(null)
  if(data.photos!==undefined){
    if(!isObject(data.photos))fail('photos 必须是对象')
    for(const [key,entry] of Object.entries(data.photos)){
      const rel=normalizeKey(key)
      if(!rel)fail('photos 键非法：'+key)
      if(!isObject(entry))fail('photos.'+key+' 必须是对象')
      const out={key:rel}
      if(entry.gear!==undefined){
        if(!isObject(entry.gear))fail('photos.'+key+'.gear 必须是对象')
        const g={}
        for(const field of ['camera','filmStock']){
          if(!Object.hasOwn(entry.gear,field))continue
          const v=entry.gear[field]
          if(v===null){g[field]=null;continue}
          if(typeof v!=='string'||!gearAssets[v])fail('photos.'+key+'.gear.'+field+' 引用了未登记器材：'+String(v))
          g[field]=v
        }
        if(entry.gear.evidence!==undefined){
          if(typeof entry.gear.evidence!=='string')fail('photos.'+key+'.gear.evidence 必须是字符串')
          g.evidence=entry.gear.evidence
        }
        out.gear=g
      }
      if(entry.abstract!==undefined){
        if(!isObject(entry.abstract))fail('photos.'+key+'.abstract 必须是对象')
        if(entry.abstract.image!==undefined){
        if(typeof entry.abstract.image!=='string'||!entry.abstract.image.trim())fail('photos.'+key+'.abstract.image 必须是非空字符串')
        const a={image:path.resolve(dir,entry.abstract.image),relImage:entry.abstract.image}
        if(entry.abstract.title!==undefined){
          if(typeof entry.abstract.title!=='string')fail('photos.'+key+'.abstract.title 必须是字符串')
          a.title=entry.abstract.title.trim()
        }
        out.abstract=a
        }else if(!entry.abstract.sourceSha256)fail(key+'.abstract.image 必须是非空字符串')
        if(entry.abstract.sourceSha256!==undefined){
          if(typeof entry.abstract.sourceSha256!=='string'||!/^[0-9a-f]{64}$/i.test(entry.abstract.sourceSha256))fail('photos.'+key+'.abstract.sourceSha256 必须是 64 位十六进制')
          out.sourceSha256=entry.abstract.sourceSha256.toLowerCase()
          if(out.abstract)out.abstract.sourceSha256=out.sourceSha256
        }
      }
      if(entry.sourceSha256!==undefined){
        if(typeof entry.sourceSha256!=='string'||!/^[0-9a-f]{64}$/i.test(entry.sourceSha256))fail(key+'.sourceSha256 无效')
        if(out.sourceSha256&&out.sourceSha256!==entry.sourceSha256.toLowerCase())fail(key+' 指纹冲突')
        out.sourceSha256=entry.sourceSha256.toLowerCase()
      }
      if(entry.workTitle!==undefined){
        if(typeof entry.workTitle!=='string')fail(key+'.workTitle 必须为字符串')
        out.workTitle=entry.workTitle.trim()
      }
      const unit=x=>Number.isFinite(x)&&x>=0&&x<=1
      if(entry.accent!==undefined){
        if(!out.sourceSha256||!Array.isArray(entry.accent)||entry.accent.length!==2||!entry.accent.every(unit))fail(key+'.accent 需要源图指纹和归一化坐标')
        out.accent=entry.accent
      }
      if(entry.guide!==undefined){
        if(!out.sourceSha256||!Array.isArray(entry.guide)||entry.guide.some(g=>!isObject(g)||!['focus','water','trees','sky','snow'].includes(g.kind)||
          !Array.isArray(g.box)||g.box.length!==4||!g.box.every(unit)||g.box[0]>=g.box[2]||g.box[1]>=g.box[3]))fail(key+'.guide 需要源图指纹、类型与归一化区域')
        out.guide=entry.guide.map(({kind,box})=>({kind,box}))
      }
      photos[rel]=out
    }
  }
  // 声明素材一律预解码：损坏、缺透明通道或缺失在写任何输出前报错
  for(const asset of Object.values(gearAssets))await loadAsset(asset.image)
  for(const entry of Object.values(photos))if(entry.abstract)await loadAsset(entry.abstract.image)
  return {file:abs,dir,sourceRoot,gearAssets,photos}
}

export function photoEntry(map,file){
  return mapEntry(map,path.resolve(file))??null
}

// ---- 型号与卷材别名匹配（保留型号边界与代际后缀）----
function aliasRegex(alias,relaxed=false){
  const chars=[...alias].filter(c=>ALNUM.test(c))
  if(!chars.length)return null
  const body=chars.map(c=>c.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join(SEP)
  const tail=relaxed?'':'(?![A-Za-z])'+(/[0-9]/.test(chars.at(-1))?'(?![0-9])':'')
  return new RegExp('(?<![A-Za-z0-9])'+body+tail,'gi')
}
function collectMatches(text,assets,kind){
  const out=[]
  for(const asset of assets){
    for(const alias of kind==='camera'?asset.models:asset.stocks){
      const re=aliasRegex(alias)
      if(!re)continue
      for(const m of text.matchAll(re))out.push({id:asset.id,alias,text:m[0],start:m.index,end:m.index+m[0].length})
    }
  }
  return out
}
function decide(matches){
  if(!matches.length)return null
  const sorted=[...matches].sort((a,b)=>a.start-b.start||(b.end-b.start)-(a.end-a.start))
  const chosen=[]
  for(const m of sorted){
    const prev=chosen.at(-1)
    if(prev&&m.start<prev.end)continue
    chosen.push(m)
  }
  const ids=[...new Set(chosen.map(m=>m.id))]
  const matchedOn=chosen.map(m=>m.text).join(' / ')
  return ids.length===1?{id:ids[0],matchedOn,candidates:[]}:{id:null,matchedOn,candidates:ids}
}
function nearMiss(text,assets,kind){
  for(const asset of assets){
    for(const alias of kind==='camera'?asset.models:asset.stocks){
      const re=aliasRegex(alias,true)
      if(!re)continue
      for(const m of text.matchAll(re)){
        const tail=/^[A-Za-z0-9]+/.exec(text.slice(m.index+m[0].length))
        if(tail)return {text:m[0]+tail[0],asset:asset.id}
      }
    }
  }
  return null
}
function probe(text,assets,kind){
  const decided=decide(collectMatches(text,assets,kind))
  if(decided)return decided.candidates.length?{conclusive:true,id:null,candidates:decided.candidates,matchedOn:decided.matchedOn}
    :{conclusive:true,id:decided.id,matchedOn:decided.matchedOn}
  const near=nearMiss(text,assets,kind)
  if(near)return {conclusive:true,id:null,unknown:near.text,matchedOn:near.text}
  return {conclusive:false}
}

function finalize(kind,picked,lower,notes){
  const base={id:null,source:'none',matchedOn:null,evidence:null,reason:null,conflicts:[],candidates:[]}
  if(!picked){
    base.reason=notes.length?notes.join('；'):'未找到可靠的'+ (kind==='camera'?'机身':'卷材') +'线索'
    return base
  }
  base.source=picked.source
  base.matchedOn=picked.matchedOn??null
  base.evidence=picked.evidence??null
  if(picked.id){base.id=picked.id;base.label=picked.label??picked.id}
  else if(picked.candidates?.length){base.candidates=picked.candidates;base.reason='同一优先级出现多个不同型号，留空待确认'}
  else if(picked.unknown){base.reason='识别到「'+picked.unknown+'」但器材表未登记该型号（缺图）'}
  else if(picked.explicitNull){base.reason='逐图配置显式留空'}
  else base.reason=picked.reason??'未找到可靠线索'
  for(const low of lower){
    if(!low.conclusive)continue
    if(low.id&&picked.id&&low.id!==picked.id)base.conflicts.push({source:low.source,id:low.id,matchedOn:low.matchedOn})
    else if(low.id&&!picked.id)base.conflicts.push({source:low.source,id:low.id,matchedOn:low.matchedOn,note:'高优先级线索未采用'})
    else if(low.unknown&&(picked.id||picked.unknown))base.conflicts.push({source:low.source,id:null,matchedOn:low.unknown,note:'低优先级出现未登记型号'})
    else if(low.candidates?.length)base.conflicts.push({source:low.source,id:null,matchedOn:low.matchedOn,note:'低优先级同层冲突：'+low.candidates.join(' / ')})
  }
  return base
}

export function identifyGear(image,entry,map){
  const assets=Object.values(map.gearAssets), exif=image.exif||{}
  const out={}
  for(const kind of ['camera','filmStock']){
    const field=kind
    const notes=[]
    // 1) 逐图明确指定
    if(entry?.gear&&Object.hasOwn(entry.gear,field)){
      const v=entry.gear[field]
      out[kind]=v===null
        ?{id:null,source:'map',matchedOn:entry.key,evidence:entry.gear.evidence??null,reason:'逐图配置显式留空',conflicts:[],candidates:[]}
        :{id:v,source:'map',matchedOn:entry.key,evidence:entry.gear.evidence??null,label:map.gearAssets[v].label,reason:null,conflicts:[],candidates:[]}
      continue
    }
    const lower=[]
    // 2) 可信拍摄机身 EXIF（仅机身）
    let exifProbe={conclusive:false}
    if(kind==='camera'){
      const vendor=[exif.make,exif.model].filter(Boolean).join(' ').trim()
      const capture=[exif.shutter,exif.aperture,exif.focalLength].filter(Boolean).length
      if(!exif.model)notes.push('源图 EXIF 无机身型号')
      else if(SOFTWARE_RE.test(vendor))notes.push('EXIF 为扫描器或导出软件字段（'+vendor+'），不作为拍摄机身')
      else{
        const decided=probe(vendor,assets,'camera')
        const hit='EXIF '+vendor+(decided.matchedOn?' 命中「'+decided.matchedOn+'」':'')
        if(decided.conclusive&&(decided.id||decided.unknown))exifProbe={...decided,source:'exif',matchedOn:hit}
        else if(capture>=1)exifProbe={conclusive:true,id:null,unknown:vendor,source:'exif',matchedOn:hit}
        else notes.push('EXIF 仅有厂牌/型号且无拍摄参数佐证（'+vendor+'）')
      }
    }
    // 3) 文件名
    const base=path.parse(image.path).name
    const fileHit=probe(base,assets,kind)
    const fileProbe={...fileHit,source:'filename',matchedOn:'文件名 '+base+(fileHit.matchedOn?' 命中「'+fileHit.matchedOn+'」':'')}
    // 4) 由近到远的目录名（含 sourceRoot 自身目录名）
    const dirProbes=[]
    const start=path.dirname(image.path)
    const within=map.sourceRoot&&(start.toLowerCase()===map.sourceRoot.toLowerCase()||start.toLowerCase().startsWith(map.sourceRoot.toLowerCase()+path.sep))
    let cursor=start, guard=0
    while(guard++<6){
      const name=path.basename(cursor)
      if(name){const hit=probe(name,assets,kind);dirProbes.push({...hit,source:'dirname',matchedOn:'目录名 '+name+(hit.matchedOn?' 命中「'+hit.matchedOn+'」':'')})}
      if(within&&cursor.toLowerCase()===map.sourceRoot.toLowerCase())break
      const parent=path.dirname(cursor)
      if(parent===cursor)break
      cursor=parent
      if(!within&&guard>=3)break
    }
    const firstDir=dirProbes.find(p=>p.conclusive)
    if(!firstDir&&dirProbes.length)notes.push('目录名未命中已登记器材')
    const order=[exifProbe,fileProbe,...(firstDir?[firstDir]:[])]
    const picked=order.find(p=>p.conclusive)
    if(picked&&picked.source==='exif')lower.push(fileProbe,...(firstDir?[firstDir]:[]))
    else if(picked&&picked.source==='filename')lower.push(...(firstDir?[firstDir]:[]))
    const chosen=picked?{...picked,evidence:null}:null
    out[kind]=finalize(kind,chosen,lower.filter(p=>p.conclusive),notes)
  }
  return out
}

// ---- 素材解码与透明裁边 ----
const assetCache=new Map()
export async function loadAsset(file){
  const st=await fs.stat(file).catch(()=>null)
  if(!st||!st.isFile())throw Error('画册素材不存在：'+file)
  const key=file+'|'+st.size+'|'+st.mtimeMs
  if(assetCache.has(key))return assetCache.get(key)
  let meta
  try{meta=await sharp(file,{limitInputPixels:false}).metadata()}catch(e){throw Error('画册素材无法解码：'+file+'（'+e.message+'）')}
  if(!['png','webp'].includes(meta.format))throw Error('画册素材仅支持透明 PNG 或 WebP：'+file)
  if(!meta.hasAlpha)throw Error('画册素材必须带透明通道：'+file)
  const {data,info}=await sharp(file,{limitInputPixels:false}).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  let x0=info.width,y0=info.height,x1=-1,y1=-1
  for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++){
    if(data[(y*info.width+x)*4+3]>8){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
  }
  if(x1<x0)throw Error('画册素材完全透明，无可绘制内容：'+file)
  const width=x1-x0+1,height=y1-y0+1
  const png=await sharp(data,{raw:{width:info.width,height:info.height,channels:4}})
    .extract({left:x0,top:y0,width,height}).png().toBuffer()
  const asset={file,width,height,aspect:width/height,alphaBounds:{x:x0,y:y0,width,height},png,bytes:st.size,sha256:await sha256File(file)}
  if(assetCache.size>=32)assetCache.delete(assetCache.keys().next().value)
  assetCache.set(key,asset)
  return asset
}

export async function inspectAbstractAsset(file){
  const {width,height,format,hasAlpha}=await sharp(file).metadata()
  if(format==='webp'){
    const b=await fs.readFile(file)
    let lossless=false
    for(let i=12;i+8<=b.length;){
      const n=b.readUInt32LE(i+4)
      if(b.toString('ascii',i,i+4)==='VP8L')lossless=true
      i+=8+n+(n%2)
    }
    if(!lossless)throw Error('画册插画请使用无损 WebP 或透明 PNG')
  }
  const {alphaBounds,sha256}=await loadAsset(file)
  return {width,height,alphaBounds,sha256,hasAlpha,warnings:Math.min(alphaBounds.width,alphaBounds.height)<128?['有效像素较少，请检查落版尺寸']:[]}
}

export async function prepareEditorial(map,images,{hashOf}={}){
  const hash=hashOf||sha256File
  const perImage=[]
  for(const image of images){
    const entry=photoEntry(map,image.path)
    const gear=identifyGear(image,entry,map)
    const assets={camera:null,filmStock:null,abstract:null}
    if(gear.camera.id)assets.camera=await loadAsset(map.gearAssets[gear.camera.id].image)
    if(gear.filmStock.id)assets.filmStock=await loadAsset(map.gearAssets[gear.filmStock.id].image)
    let title=null,abstractEntry=null
    if(entry?.sourceSha256&&await hash(image.path)!==entry.sourceSha256)throw Error('画册素材源图指纹不符：'+image.path)
    if(entry?.abstract){
      abstractEntry=entry.abstract
      assets.abstract=await loadAsset(abstractEntry.image)
      title=(entry.workTitle??abstractEntry.title)||null
    }
    perImage.push({key:entry?.key??null,entry:entry??null,gear,assets,title,sourceSha256:entry?.sourceSha256??null})
  }
  return {map,perImage,impl:EDITORIAL_IMPL}
}

// ---- 纸面几何 ----
const overlap=(a,b)=>a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height
function largestFree(band,blocked,centerX){
  if(!band||band.width<=0||band.height<=0)return null
  const xs=new Set([band.x,band.x+band.width]),ys=new Set([band.y,band.y+band.height])
  for(const b of blocked){
    for(const v of [b.x,b.x+b.width])if(v>band.x&&v<band.x+band.width)xs.add(v)
    for(const v of [b.y,b.y+b.height])if(v>band.y&&v<band.y+band.height)ys.add(v)
  }
  const X=[...xs].sort((a,b)=>a-b),Y=[...ys].sort((a,b)=>a-b)
  let best=null
  for(let i=0;i<X.length-1;i++)for(let j=i+1;j<X.length;j++)
    for(let k=0;k<Y.length-1;k++)for(let m=k+1;m<Y.length;m++){
      const half=centerX===undefined?null:Math.min(centerX-X[i],X[j]-centerX)
      if(half!==null&&half<=0)continue
      const r={x:half===null?X[i]:centerX-half,y:Y[k],width:half===null?X[j]-X[i]:2*half,height:Y[m]-Y[k]}
      if(blocked.some(b=>overlap(r,b)))continue
      if(!best||r.width*r.height>best.width*best.height)best=r
    }
  return best
}
export function paperRect(l){return l.stylized&&l.cardRect?l.cardRect:{x:0,y:0,width:l.width,height:l.height}}
function bands(l,rect,reserved){
  const P=paperRect(l),short=Math.min(l.width,l.height)
  const edge=Math.ceil(EDGE_RATIO*Math.min(P.width,P.height)),clear=Math.ceil(CLEAR_RATIO*short)
  const x0=P.x+edge,x1=P.x+P.width-edge,y0=P.y+edge,y1=P.y+P.height-edge
  const single=l.rects.length===1
  const bx0=single?x0:Math.max(x0,rect.x),bx1=single?x1:Math.min(x1,rect.x+rect.width)
  const raw={
    bottom:{x:bx0,y:rect.y+rect.height+clear,width:bx1-bx0,height:y1-(rect.y+rect.height+clear)},
    top:{x:bx0,y:y0,width:bx1-bx0,height:rect.y-clear-y0},
    left:{x:x0,y:y0,width:rect.x-clear-x0,height:y1-y0},
    right:{x:rect.x+rect.width+clear,y:y0,width:x1-(rect.x+rect.width+clear),height:y1-y0}
  }
  const out={}
  for(const [k,v] of Object.entries(raw))out[k]=largestFree(v,reserved)
  return {out,edge,clear,short}
}
export function measureLabel(text,font,size,tracking){
  measureCtx.font=fontSpec(size+'px '+font+', FFSans')
  measureCtx.letterSpacing=(tracking*size)+'px'
  return measureCtx.measureText(text).width
}
const box=(aspect,maxW,maxH)=>{const w=Math.min(maxW,maxH*aspect);return {width:w,height:w/aspect}}
function abstractBox(c,maxW,maxH){
  const {abstract:a}=c
  return c.limitAbstract?box(a.aspect,Math.min(a.width,maxW),Math.min(a.height,maxH)):box(a.aspect,maxW,maxH)
}
const even=n=>Math.max(2,Math.round(n/2)*2)
const px=n=>Math.max(1,Math.round(n))

export function editorialOrBaseLayout(images,preset,profile,o,editorial,letterbox=false){
  const album=editorial&&editorialEligible(o,preset,images,letterbox)
  return album?editorialLayout(images,preset,profile,o):layout(images,preset,profile,o,letterbox)
}

export function editorialEligible(o,preset,images,letterbox=false){
  if(letterbox||!Array.isArray(images)||images.length!==1)return false
  if(o.theme!=='chalk'||o.bg!=='solid'||o.tallOverview||o.rawBorder)return false
  if(preset==='flash_montage'||preset==='cinema_235_matte')return false
  if(preset==='native_frame'&&o.transparentOuter)return false
  return true
}

// 自然母版按最终宽度计算纸边。受限母版与视频使用指定画布内的等比摄影区。
export function editorialLayout(images,preset,profile,o){
  const a=images[0],ratio=a.width/a.height,cls=aspect(ratio,o)
  const portrait=ratio<1
  const warnings=[]
  const base=layout(images,preset,profile,o,false)
  let W=base.width,H=base.height,rect,scale=1
  if(profile==='master'&&o.masterCanvas!=='16:9'){
    const short=Math.min(a.width,a.height)
    const sideTarget=portrait?a.width*PORTRAIT_MASTER_SIDE/(1-2*PORTRAIT_MASTER_SIDE):short*ALBUM_MASTER_PAD
    const side=Math.max(2,Math.round(sideTarget)),top=Math.max(2,Math.round(short*ALBUM_MASTER_PAD))
    W=a.width+2*side
    H=Math.round((a.height+top)/(1-ALBUM_BAND.master))
    const cap=Math.min(65500,o.masterMaxEdge==='auto'?65500:Number(o.masterMaxEdge))
    const k=Math.min(1,cap/Math.max(W,H))
    if(k<1){W=px(W*k);H=px(H*k);scale=k;warnings.push('母版长边触及上限，照片等比缩放')}
    const width=px(a.width*scale)
    rect={x:portrait?Math.round((W-width)/2):Math.round(side*scale),y:Math.round(top*scale),width,height:px(a.height*scale)}
  }else if(portrait){
    const isVideo=profile==='video'
    const cap=isVideo?Math.floor(Math.min(o.videoMaxLongEdge,65500)/2)*2
      :Math.min(65500,o.masterMaxEdge==='auto'?65500:Number(o.masterMaxEdge))
    if(isVideo){
      [W,H]=dimensions(o.videoBase).map(n=>even(n*o.videoScale))
    }else if(cls==='ultra_tall'){
      const unit=Math.ceil(Math.max(W/16,H/9))
      W=16*unit
      H=9*unit
    }
    const k=Math.min(1,cap/Math.max(W,H))
    if(k<1){
      const round=isVideo?even:px
      W=round(W*k)
      H=round(H*k)
    }
    if(k<1||!isVideo&&base.warnings.length)warnings.push(isVideo?'视频长边受上限保护':'母版长边触及上限，照片等比缩放')
    const top=Math.min(H-1,Math.max(1,Math.round(H*ALBUM_TOP)))
    const bottom=Math.round(H*(isVideo?PORTRAIT_VIDEO_BAND:ALBUM_BAND.master))
    const side=Math.round(W*ALBUM_SIDE)
    const maxHeight=Math.max(1,H-top-bottom)
    scale=Math.min(maxHeight/a.height,Math.max(1,W-2*side)/a.width,isVideo?Infinity:1)
    const width=px(a.width*scale)
    rect={x:Math.round((W-width)/2),y:top,width,height:px(a.height*scale)}
    scale=rect.height/a.height
  }else{
    const top=Math.max(2,Math.round(H*ALBUM_TOP))
    const sideMin=Math.max(2,Math.round(W*ALBUM_SIDE))
    let ph,pw
    if(cls==='standard'){
      ph=H-top-Math.round(H*(profile==='video'?.24:ALBUM_BAND.master));pw=ph*ratio
      if(pw>W-2*sideMin){pw=W-2*sideMin;ph=pw/ratio}
    }else if(cls==='ultra_wide'){
      ph=H-top-Math.round(H*ALBUM_BAND.video);pw=ph*ratio
      W=even(Math.round(pw)+2*sideMin)
    }else{
      pw=W-2*sideMin;ph=pw/ratio
      H=Math.round((ph+top)/(1-ALBUM_BAND.video))
    }
    const k=Math.min(1,Math.floor(Math.min(o.videoMaxLongEdge,65500)/2)*2/Math.max(W,H))
    if(k<1){W=even(W*k);H=even(H*k);warnings.push('视频长边受上限保护')}
    rect={x:Math.round((W-pw*k)/2),y:Math.round(top*k),width:px(pw*k),height:px(ph*k)}
    scale=rect.height/a.height
  }
  const reference=profile==='master'?Math.min(rect.width,rect.height):Math.min(W,H)
  return {width:W,height:H,rects:[rect],cardRect:null,metaBand:0,stylized:false,
    footerY:Math.round(rect.y+rect.height+(H-rect.y-rect.height)*0.5),reference,
    scaleApplied:scale,photoScale:scale,outer:0,aspectClass:cls,warnings,raw:false,
    overlayMode:Math.max(W,H)>16000?'svg':'skia',editorialBand:true,...(portrait?{editorialPortrait:true}:{})}
}
// 参考图式字迹：全大写、宽字距，宽度对齐抽象图形
function fitTitleWidth(text,targetW,maxSize){
  targetW=Math.min(16000,targetW)
  if(!text||targetW<8)return null
  const label=String(text).toUpperCase()
  let s=Math.max(6,maxSize)
  while(s>6&&measureLabel(label,'FFSerif',s,TITLE_TRACK)+8>targetW)s*=0.94
  const width=measureLabel(label,'FFSerif',s,TITLE_TRACK)+8
  return width<=targetW?{size:s,width,height:Math.ceil(s*2),label}:null
}
function bandRect(l,reserved){
  const r=l.rects[0]
  const edge=Math.ceil(EDGE_RATIO*Math.min(l.width,l.height)),clear=Math.ceil(CLEAR_RATIO*Math.min(l.width,l.height))
  return largestFree({x:edge,y:r.y+r.height+clear,width:l.width-2*edge,height:l.height-edge-(r.y+r.height+clear)},
    reserved,l.width/2)
}
// 装饰组超过面积上限时整体等比收紧（保持构图），而不是回退到旧版式
function scaleItems(items,k,centerX){
  const x0=Math.min(...items.map(i=>i.rect.x)),y0=Math.min(...items.map(i=>i.rect.y))
  const x1=Math.max(...items.map(i=>i.rect.x+i.rect.width)),y1=Math.max(...items.map(i=>i.rect.y+i.rect.height))
  const cx=centerX??(x0+x1)/2,cy=(y0+y1)/2
  return items.map(i=>({...i,size:i.size?i.size*k:undefined,baseline:i.baseline?Math.round(cy+(i.baseline-cy)*k):undefined,rect:roundRect({x:cx+(i.rect.x-cx)*k,y:cy+(i.rect.y-cy)*k,width:i.rect.width*k,height:i.rect.height*k})}))
}
function layoutBand(B,c){
  if(!c.abstract&&!c.camera&&!c.film)return null
  const gap=Math.max(6,Math.round(B.height*TITLE_GAP_RATIO))
  // 器材默认不上画；显式 --editorial-gear 时靠右排在同一留白带内
  const gearH=Math.max(8,Math.round(B.height*0.5))
  const cam=c.camera?box(c.camera.aspect,1e9,gearH*0.86):null
  const film=c.film?box(c.film.aspect,1e9,gearH*0.7):null
  const gearW=(cam?cam.width:0)+(film?(cam?gap*0.6:0)+film.width:0)
  const availW=Math.max(8,B.width-(gearW?gearW+gap*2:0))
  const items=[]
  if(c.abstract){
    const abs=abstractBox(c,availW*0.9,Math.max(8,Math.round(B.height*ABSTRACT_RATIO)))
    const tf=c.title?fitTitleWidth(c.title,abs.width*0.92,Math.max(6,Math.round(B.height*TITLE_MAX_RATIO))):null
    const total=abs.height+(tf?gap+tf.height:0)
    if(total>B.height)return null
    const cx=B.x+availW/2
    let y=B.y+Math.round((B.height-total)/2)
    items.push({kind:'abstract',rect:roundRect({x:cx-abs.width/2,y,width:abs.width,height:abs.height})})
    y+=abs.height
    if(tf){y+=gap;items.push({kind:'title',rect:roundRect({x:cx-tf.width/2,y,width:tf.width,height:tf.height}),text:tf.label,size:tf.size,track:TITLE_TRACK})}
  }
  if(gearW){
    let gx=B.x+B.width-gearW
    const cy=B.y+B.height/2
    if(cam){items.push({kind:'camera',rect:roundRect({x:gx,y:cy-cam.height/2,width:cam.width,height:cam.height})});gx+=cam.width+(film?gap*0.6:0)}
    if(film)items.push({kind:'filmStock',rect:roundRect({x:gx,y:cy-film.height/2,width:film.width,height:film.height})})
  }
  return items.length?items:null
}
// Reserve the ink baseline before fitting the illustration. Small source assets still
// shrink both ornaments in tandem. A supplied title is never ellipsized.
function albumGroup(B,c,l,profile){
  if(!c.abstract)return layoutBand(B,c)
  const video=profile==='video',portrait=l.editorialPortrait,p=l.rects[0],H=l.height
  const cx=l.width/2,usable=2*Math.min(cx-B.x,B.x+B.width-cx)
  if(usable<12||B.height<20)return null
  const gap=Math.max(3,Math.round(H*(video?.015:.007)))
  const targetW=video?(portrait?p.width*.58:usable*.72):(portrait?p.width*PORTRAIT_ART_WIDTH:usable*.90)
  const targetH=video?H*(portrait?.104:.129):B.height*(portrait?.74:ABSTRACT_RATIO)
  let abs=abstractBox(c,Math.min(usable,targetW),Math.min(targetH,B.height*(c.title?.75:.94)))
  const gear=c.camera||c.film
  if(gear)abs=abstractBox(c,Math.min(abs.width,usable*.56),abs.height)
  const parts=[]
  let stop=B.y+B.height
  if(c.title){
    const text=c.title.toUpperCase()
    const normal=video?Math.round(H*80/3240):Math.round(Math.min(B.height*.092,abs.height*.18,p.width*.032))
    const low=c.limitAbstract
    let size=Math.max(5,Math.min(normal,B.height*.17))
    const cap=Math.min(15998,low?Math.floor(abs.width):usable*(gear?.56:.94))
    let track=/[\u3400-\u9fff]/.test(text)?0:video?.24:TITLE_TRACK
    const start=track
    const measure=()=>Math.ceil(measureLabel(text,'FFSerif',size,track)+Math.max(8,size*.32))
    const preferred=video?Math.min(cap,Math.max(abs.width,.44*usable)):Math.min(cap,abs.width)
    const minimum=Math.min(track,.18)
    while(track>minimum&&measure()>preferred)track=Math.max(minimum,track-.04)
    if(measure()>cap)size*=Math.max(.005,(cap-8)/measure())
    while(size>1&&measure()>cap)size*=.98
    const width=measure(),height=Math.ceil(size*1.55)
    if(size<1||width>cap)throw Error('题名在当前纸面无法完整排入，请增大输出尺寸')
    const baseline=Math.floor(Math.min(stop-size*.44,H*(video?.952:.944)))
    const top=baseline-Math.ceil(size*1.08)
    const fit=(size<normal-.01||track<start-.001)?{size,tracking:track,initial:normal}:null
    parts.push({kind:'title',text,size,track,baseline,fit,rect:roundRect({x:cx-width/2,y:top,width,height})})
    stop=top-gap
  }
  const room=stop-B.y
  if(room<1)return null
  const free=l.width*l.height*AREA_RATIO-(parts[0]?parts[0].rect.width*parts[0].rect.height:0)
  abs=abstractBox(c,abs.width,Math.min(abs.height,room,Math.sqrt(Math.max(1,free*.95)/c.abstract.aspect)))
  const rect=roundRect({x:cx-abs.width/2,y:B.y+(room-abs.height)*(video?.5:.49),...abs})
  parts.unshift({kind:'abstract',rect})
  if(gear){
    const x=rect.x+rect.width+gap,side=layoutBand({...B,x,width:B.x+B.width-x,height:room},{...c,abstract:null})
    if(side?.every(q=>q.rect.x>=x))parts.push(...side)
  }
  return parts
}
// 短标题按可用宽度收敛字号；仍放不下则放弃可选标题
function fitTitle(text,size,maxW){
  if(!text||maxW<8)return null
  let s=size
  while(s>6&&measureLabel(text,'FFSerif',s,0.22)+8>maxW)s*=0.92
  const width=measureLabel(text,'FFSerif',s,0.22)+8
  return width<=maxW?{size:s,width,height:Math.ceil(s*2)}:null
}
const roundRect=r=>({x:Math.round(r.x),y:Math.round(r.y),width:Math.max(1,Math.round(r.width)),height:Math.max(1,Math.round(r.height))})

function layoutRow(F,c,scale,l,profile,centerX){
  const H=Math.min(F.height,BAND_RATIO[profile]*l.height)*scale
  if(H<8)return null
  const gap=Math.max(4,H*0.16)
  const cam=c.camera?box(c.camera.aspect,1e9,H*0.86):null
  const film=c.film?box(c.film.aspect,1e9,H*0.70):null
  const gearW=(cam?cam.width:0)+(film?(cam?gap*0.6:0)+film.width:0)
  if(gearW>F.width)return null
  const abs=c.abstract?abstractBox(c,F.width*(gearW?0.46:0.92),H):null
  if(!abs&&!gearW)return null
  const titleFit=c.title&&abs?fitTitleWidth(c.title,abs.width*0.92,Math.max(6,Math.min(H*0.17,abs.height*0.32))):null
  const titleTextW=titleFit?titleFit.width:0
  const titleW=titleFit?titleTextW+gap:0
  const gearX=F.x+F.width-gearW
  const cy=F.y+F.height/2
  const items=[]
  if(abs){
    let absX=centerX-abs.width/2
    absX=Math.max(F.x+titleW,Math.min(absX,gearX-gap-abs.width))
    if(absX+abs.width>gearX-gap)return null
    if(titleFit){
      const tx=absX-titleW
      if(tx<F.x)return null
      items.push({kind:'title',rect:roundRect({x:tx,y:cy-titleFit.height/2,width:titleTextW,height:titleFit.height}),text:titleFit.label,size:titleFit.size,track:TITLE_TRACK})
    }
    items.push({kind:'abstract',rect:roundRect({x:absX,y:cy-abs.height/2,width:abs.width,height:abs.height})})
  }
  let gx=gearX
  if(cam){items.push({kind:'camera',rect:roundRect({x:gx,y:cy-cam.height/2,width:cam.width,height:cam.height})});gx+=cam.width+(film?gap*0.6:0)}
  if(film)items.push({kind:'filmStock',rect:roundRect({x:gx,y:cy-film.height/2,width:film.width,height:film.height})})
  return items
}
function stackItems(F,parts,gap){
  const total=parts.reduce((s,p)=>s+p.rect.height,0)+gap*(parts.length-1)
  if(total>F.height)return null
  const cx=F.x+F.width/2
  let y=F.y+(F.height-total)/2
  return parts.map(p=>{const item={...p,rect:roundRect({x:cx-p.rect.width/2,y,width:p.rect.width,height:p.rect.height})};y+=p.rect.height+gap;return item})
}
function layoutColumn(F,c,scale,l){
  const maxW=Math.min(F.width,SIDE_RATIO*l.width)*scale
  if(maxW<8)return null
  const gap=Math.max(4,maxW*0.14)
  const parts=[]
  if(c.abstract){
    const abs=abstractBox(c,maxW,Math.min(F.height*0.42,l.height*0.34))
    parts.push({kind:'abstract',rect:{width:abs.width,height:abs.height}})
    const tf=c.title?fitTitleWidth(c.title,abs.width*0.92,Math.max(6,Math.min(maxW*0.13,abs.height*0.3))):null
    if(tf)parts.push({kind:'title',rect:{width:tf.width,height:tf.height},text:tf.label,size:tf.size,track:TITLE_TRACK})
  }
  const camW=parts[0]?.rect.width??maxW
  if(c.camera){const cam=box(c.camera.aspect,Math.min(maxW,camW),maxW*0.62);parts.push({kind:'camera',rect:{width:cam.width,height:cam.height}})}
  if(c.film){const film=box(c.film.aspect,Math.min(maxW,camW*0.8),maxW*0.5);parts.push({kind:'filmStock',rect:{width:film.width,height:film.height}})}
  if(!parts.length)return null
  return stackItems(F,parts,gap)
}
function layoutSplit(left,right,c,scale,l){
  const maxL=Math.min(left.width,SIDE_RATIO*l.width)*scale,maxR=Math.min(right.width,SIDE_RATIO*l.width)*scale
  if(maxL<8||maxR<8)return null
  const leftParts=[],rightParts=[]
  if(c.abstract){
    const abs=abstractBox(c,maxL,Math.min(left.height*0.42,l.height*0.34))
    leftParts.push({kind:'abstract',rect:{width:abs.width,height:abs.height}})
    const tf=c.title?fitTitleWidth(c.title,abs.width*0.92,Math.max(6,Math.min(maxL*0.13,abs.height*0.3))):null
    if(tf)leftParts.push({kind:'title',rect:{width:tf.width,height:tf.height},text:tf.label,size:tf.size,track:TITLE_TRACK})
  }
  if(c.camera){const cam=box(c.camera.aspect,maxR,Math.min(right.height*0.4,maxR*0.62));rightParts.push({kind:'camera',rect:{width:cam.width,height:cam.height}})}
  if(c.film){const film=box(c.film.aspect,Math.min(maxR,(rightParts[0]?.rect.width??maxR)*0.8),Math.min(right.height*0.3,maxR*0.5));rightParts.push({kind:'filmStock',rect:{width:film.width,height:film.height}})}
  if(!leftParts.length||!rightParts.length)return null
  const leftItems=stackItems(left,leftParts,Math.max(4,maxL*0.14)),rightItems=stackItems(right,rightParts,Math.max(4,maxR*0.14))
  if(!leftItems||!rightItems)return null
  return [...leftItems,...rightItems]
}

function fitAbstract(compute,c){
  const items=compute(c)
  const r=items?.find(i=>i.kind==='abstract')?.rect
  const a=c.abstract
  if(!r||r.width<=a.width&&r.height<=a.height)return {items}
  return {items:compute({...c,limitAbstract:true}),limited:{width:r.width,height:r.height}}
}

export function planEditorial({l,o,images,editorial,reserved=[],profile,preset,letterbox=false}){
  const result={enabled:false,paper:paperRect(l),plan:null,items:[],metrics:null,reasons:[],skipped:[],warnings:[]}
  if(!editorial){result.reasons.push('未提供画册映射');return result}
  if(letterbox){result.reasons.push('全览派生版不叠加画册层');return result}
  if(o.theme!=='chalk'){result.reasons.push('非柔白纸面主题（'+o.theme+'），不叠加画册层');return result}
  if(o.bg!=='solid'){result.reasons.push('显式模糊外底，不叠加画册层');return result}
  if(o.tallOverview){result.reasons.push('全览派生版不叠加画册层');return result}
  if(l.raw||o.rawBorder){result.reasons.push('零加框输出不叠加画册层');return result}
  if(preset==='flash_montage'){result.reasons.push('快闪输出不叠加画册层');return result}
  if(preset==='native_frame'&&o.transparentOuter){result.reasons.push('透明外缘输出不叠加画册层');return result}
  if(preset==='cinema_235_matte'){result.reasons.push('遮幅输出不叠加画册层');return result}
  result.enabled=true
  const canvasArea=l.width*l.height
  for(const [index,per] of editorial.perImage.entries()){
    const rect=l.rects[index]
    if(!rect){result.skipped.push({imageIndex:index,reason:'该档没有对应照片矩形'});continue}
    const c={camera:o.editorialGear?per.assets.camera:null,film:o.editorialGear?per.assets.filmStock:null,abstract:per.assets.abstract,title:per.title}
    if(!c.camera&&!c.film&&!c.abstract){
      result.skipped.push({imageIndex:index,reason:'该图既无可用器材素材也无抽象素材'})
      continue
    }
    let placed=null,planName=null,limited=null
    if(l.editorialBand){
      const B=bandRect(l,reserved)
      const fit=B?fitAbstract(candidate=>{
        const items=albumGroup(B,candidate,l,profile)
        if(!items)return null
        const area=items.reduce((s,i)=>s+i.rect.width*i.rect.height,0)
        const centerX=l.width/2
        return area>AREA_RATIO*canvasArea?scaleItems(items,Math.sqrt(AREA_RATIO*canvasArea/area)*0.98,centerX):items
      },c):null
      if(fit?.items){
        placed=fit.items;limited=fit.limited;planName='band'
      }
    }
    const B=bands(l,rect,reserved)
    const ratio=rect.width/rect.height
    const order=ratio>=1?['bottom','split','right','left']:['split','right','left','bottom']
    if(profile==='master'&&order[0]!=='bottom')order.unshift('bottom')
    const centerX=rect.x+rect.width/2
    outer:
    for(const name of placed||l.editorialPortrait?[]:order){
      for(const scale of [1,0.92,0.84,0.76,0.68,0.6,0.52,0.44,0.36,0.3]){
        for(const variant of [c,{...c,title:null}]){
          const {items,limited:limit}=fitAbstract(candidate=>{
            if(name==='bottom'&&B.out.bottom)return layoutRow(B.out.bottom,candidate,scale,l,profile,centerX)
            if(name==='right'&&B.out.right)return layoutColumn(B.out.right,candidate,scale,l)
            if(name==='left'&&B.out.left)return layoutColumn(B.out.left,candidate,scale,l)
            if(name==='split'&&B.out.left&&B.out.right)return layoutSplit(B.out.left,B.out.right,candidate,scale,l)
            return null
          },variant)
          if(!items)continue
          const area=items.reduce((s,i)=>s+i.rect.width*i.rect.height,0)
          if(area>AREA_RATIO*canvasArea)continue
          if(items.some(i=>i.kind!=='title'&&(i.rect.height<Math.max(16,0.012*B.short)||i.rect.width<Math.max(16,0.008*B.short))))continue
          placed=items;limited=limit;planName=name;break outer
        }
      }
    }
    if(!placed){
      result.skipped.push({imageIndex:index,reason:'纸面没有可用留白或装饰超出面积上限，保留照片几何'})
      continue
    }
    if(limited)result.warnings.push({imageIndex:index,code:'abstract-source-size',
      reason:'抽象素材有效尺寸不足，已按源尺寸收紧排版',requested:limited,source:c.abstract.alphaBounds})
    const title=placed.find(i=>i.kind==='title')
    if(title?.fit)result.warnings.push({imageIndex:index,code:'title-fit',reason:'按行宽调节字距或字号，保留完整题名',...title.fit})
    if(l.editorialBand&&c.title&&c.abstract&&!title)throw Error('可用留白不足以显示题名')
    if(l.editorialPortrait&&(c.camera&&!placed.some(i=>i.kind==='camera')||c.film&&!placed.some(i=>i.kind==='filmStock'))){
      result.skipped.push({imageIndex:index,reason:'竖幅留白不足以摆放已启用的器材小图，保留居中抽象图和标题'})
    }
    for(const item of placed){
      const asset=item.kind==='abstract'?c.abstract:item.kind==='camera'?c.camera:item.kind==='filmStock'?c.film:null
      const assetId=item.kind==='camera'?per.gear.camera.id:item.kind==='filmStock'?per.gear.filmStock.id:item.kind==='abstract'?per.entry?.abstract?.relImage??null:null
      result.items.push({...item,imageIndex:index,assetId,asset,textCenter:l.editorialBand?l.width/2:undefined})
    }
    if(!result.plan)result.plan=planName
  }
  const all=result.items
  const area=all.reduce((s,i)=>s+i.rect.width*i.rect.height,0)
  const spanY=all.length?Math.max(...all.map(i=>i.rect.y+i.rect.height))-Math.min(...all.map(i=>i.rect.y)):0
  const spanX=items=>items.length?Math.max(...items.map(i=>i.rect.x+i.rect.width))-Math.min(...items.map(i=>i.rect.x)):0
  const left=all.filter(i=>i.rect.x+i.rect.width/2<l.width/2),right=all.filter(i=>i.rect.x+i.rect.width/2>=l.width/2)
  const sidePlan=['split','left','right','column'].includes(result.plan)
  const bandLike=result.plan==='bottom'||result.plan==='band'
  result.metrics={
    contentAreaRatio:+(area/canvasArea).toFixed(5),
    bandHeightRatio:bandLike?+(spanY/l.height).toFixed(5):0,
    sideWidthRatio:sidePlan?+(Math.max(spanX(left),spanX(right))/l.width).toFixed(5):0,
    edgeMarginRatio:EDGE_RATIO,photoClearanceRatio:CLEAR_RATIO
  }
  return result
}

export function editorialRecognition(editorial){
  if(!editorial)return null
  return editorial.perImage.map(p=>({key:p.key,camera:p.gear.camera,filmStock:p.gear.filmStock}))
}

export function editorialReport(plan){
  if(!plan)return null
  return {enabled:plan.enabled,paper:plan.paper,plan:plan.plan,metrics:plan.metrics,reasons:plan.reasons,skipped:plan.skipped,warnings:plan.warnings,
    items:plan.items.map(i=>({kind:i.kind,imageIndex:i.imageIndex,assetId:i.assetId??null,text:i.text??null,rect:i.rect,
      ...(i.kind==='title'?{size:i.size,tracking:i.track,baseline:i.baseline}:{}),
      ...(i.kind==='abstract'?{assetPath:i.asset.file,alphaBounds:i.asset.alphaBounds,
        scale:{x:i.rect.width/i.asset.width,y:i.rect.height/i.asset.height}}:{})}))}
}

async function trimTitleInk(input){
  const {data,info}=await sharp(input).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,height,channels}=info
  let left=width,right=-1
  for(let y=0;y<height;y++){
    for(let x=0;x<width;x++){
      if(data[(y*width+x)*channels+channels-1]<=8)continue
      left=Math.min(left,x)
      right=Math.max(right,x)
    }
  }
  if(right<left)return null
  const inkWidth=right-left+1
  const png=await sharp(data,{raw:{width,height,channels}})
    .extract({left,top:0,width:inkWidth,height}).png().toBuffer()
  return {png,width:inkWidth}
}

export async function renderEditorialLayers(plan,{icc,theme='chalk',svg=false}={}){
  const layers=[]
  const t=themes[theme]
  for(const item of plan.items){
    let input
    let left=item.rect.x
    if(item.kind==='title'){
      const part=textLayer(item.text,'FFSerif',item.size,t.meta,item.track??0.22,item.rect.width,svg,
        item.baseline===undefined?null:{y:item.baseline-item.rect.y,height:item.rect.height})
      if(!part||part.text!==item.text)throw Error('题名排印不完整')
      input=part.input
      if(item.textCenter!==undefined){
        const ink=await trimTitleInk(input)
        if(!ink)continue
        input=ink.png
        left=Math.round(item.textCenter-ink.width/2)
      }
    }else{
      const asset=item.asset
      if(!asset)continue
      input=await sharp(asset.png).resize(item.rect.width,item.rect.height,{fit:'fill',kernel:'lanczos3'}).png().toBuffer()
    }
    if(icc)input=await sharp(input).withIccProfile(icc,{attach:false}).png().toBuffer()
    layers.push({input,left,top:item.rect.y,imageIndex:item.imageIndex,kind:item.kind})
  }
  return layers
}
