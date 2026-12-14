import { createCanvas, SvgExportFlag } from '@napi-rs/canvas'
import sharp from 'sharp'
import {themes,fontSpec} from './theme.mjs'
import {logoPath,logoImage} from './logos.mjs'
import {presets} from './presets/index.mjs'
export const box=(x,y,width,height,color)=>({left:x,top:y,input:{create:{width,height,channels:4,background:color}}})
export function technical(e){return [e.focalLength,e.aperture,e.shutter,e.iso&&'ISO '+e.iso].filter(Boolean).join('   ')}
export function captionFor(a,o){
  const e=a.exif, vars={camera:e.model,lens:e.lens,location:a.locationHint,exif:technical(e),filmStock:a.filmStock,date:e.dateTimeOriginal?.slice(0,10)}
  return (o.caption||'').replace(/\{(\w+)\}/g,(_,k)=>vars[k]||'').trim()
}
const measure=createCanvas(1,1).getContext('2d')
export function textLayer(label,font,size,color,tracking,max,svg,baseline=null){
  max=Math.min(16000,max)
  if(!label || max<4)return
  size=Math.max(1,size)
  function setup(c){
    c.font=fontSpec(size+'px '+font+', FFSans');c.letterSpacing=tracking*size+'px';c.fillStyle=color
    c.textBaseline=baseline?'alphabetic':'middle'
  }
  setup(measure)
  let s=label
  while(s.length && measure.measureText(s+(s===label?'':'…')).width>max-4)s=Array.from(s).slice(0,-1).join('')
  if(!s)return
  if(s!==label)s+='…'
  const w=Math.min(max,Math.ceil(measure.measureText(s).width)+4),h=baseline?.height??Math.ceil(size*2)
  const canvas=svg?createCanvas(w,h,SvgExportFlag.ConvertTextToPaths):createCanvas(w,h)
  const c=canvas.getContext('2d');setup(c);c.fillText(s,2,baseline?.y??h/2)
  return {input:svg?canvas.getContent():canvas.toBuffer('image/png'),width:w,height:h,text:s}
}
export async function overlay(a,preset,l,o){
  const list=[],labels=[],rects=[],t=themes[o.theme],svg=l.overlayMode==='svg'
  const show=o.showMeta==='true'||(o.showMeta==='auto'&&(presets[preset].meta||o.withExif))
  if(l.raw||preset==='flash_montage'||!show)return {list,labels,rects}
  const s=l.reference,first=l.rects[0],last=l.rects.at(-1)
  const cy=Math.min(l.height-1,l.editorialBand?l.height-Math.round(.035*l.reference):l.footerY)
  let left=Math.max(2,first.x),right=Math.min(l.width-2,last.x+last.width)
  const max=right-left,film=a.film
  const caption=captionFor(a,o)
  const title=l.editorialBand&&caption.toUpperCase()===o.workTitle?.toUpperCase()?'':caption
  const leftText=title?'「 '+title+' 」':film?(o.filmCameraLabel||a.exif.model||'FILM ARCHIVE'):(o.withExif?(a.exif.model||''):'')
  const rightText=film?a.filmStock:(o.withExif?technical(a.exif):'')
  function place(part,x){
    if(!part)return
    const left=Math.max(0,Math.round(x)),top=Math.max(0,Math.min(l.height-part.height,Math.round(cy-part.height/2)))
    list.push({input:part.input,left,top})
    rects.push({x:left,y:top,width:part.width,height:part.height})
    labels.push(part.text)
  }
  const tech=textLayer(rightText,'FFMono',.011*s,t.meta,.08,Math.floor(max*.49),svg)
  if(tech){right-=tech.width;place(tech,right)}
  const file=o.withExif?logoPath(a,o):undefined
  let logoRect
  if(file){
    const img=await logoImage(file,Math.max(1,Math.round(Math.min(max*.17,s*.115))),Math.max(1,Math.round(s*.016)),o)
    if(img){
      const gap=Math.max(1,Math.round(s*.009))
      if(tech){const ry=Math.max(0,Math.round(cy-s*.008)),rh=Math.max(1,Math.round(s*.016));right-=gap;list.push(box(right,ry,1,rh,t.rule));rects.push({x:right,y:ry,width:1,height:rh});right-=gap}
      right-=img.info.width
      logoRect={x:Math.round(right),y:Math.max(0,Math.round(cy-img.info.height/2)),width:img.info.width,height:img.info.height}
      list.push({input:img.data,left:logoRect.x,top:logoRect.y})
      rects.push({...logoRect})
    }
  }
  const titleLayer=textLayer(leftText,title?'FFSerif':film?'FFMono':'FFInter',s*(title?.0145:.013),t.title,title?.20:.06,Math.floor(right-left-s*.012),svg)
  place(titleLayer,left)
  return {list,labels,logoRect,rects}
}
export async function backdrop(a,preset,l,o,visible,workingProfile){
  const t=themes[o.theme],blur=o.bg==='blur'||(!l.raw&&preset==='vertical_dark_blur'&&!o.editorialPaper)||o.tallOverview
  const transparent=preset==='native_frame'&&o.transparentOuter
  const chalk=o.theme==='chalk'
  // 自带边框胶片在实底深色模式下默认纯黑 #000000 补齐两侧，避免与原厂黑边产生深灰接缝
  if(l.raw&&!blur&&!transparent){
    const rgb=chalk?Buffer.from(t.paper.slice(1),'hex'):Buffer.from([0,0,0])
    let base=sharp(Buffer.from([rgb[0],rgb[1],rgb[2],255]),{raw:{width:1,height:1,channels:4}})
    if(workingProfile){
      const tagged=await base.withIccProfile(workingProfile).png().toBuffer()
      base=sharp(tagged,{ignoreIcc:true})
    }
    return base.resize(l.width,l.height,{fit:'fill',kernel:'nearest'})
  }
  const factor=Math.min(1,960/Math.max(l.width,l.height))
  const w=Math.max(1,Math.round(factor*l.width)),h=Math.max(1,Math.round(factor*l.height))
  let pixels
  if(blur)pixels=await sharp(a.path,{limitInputPixels:false}).rotate().resize(w,h,{fit:'cover'}).removeAlpha().toColourspace('srgb')
    .modulate({saturation:chalk?.45:.68,brightness:chalk?1:.42}).blur(Math.max(.3,Math.max(18,l.height*.024)*factor)).raw().toBuffer()
  const rgb=Buffer.from(t.paper.slice(1),'hex'),data=Buffer.alloc(w*h*4)
  const shadows= !l.raw && preset!=='flash_montage',sigma=l.reference*(chalk?.016:.022),dy=l.reference*.007
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const j=(y*w+x)*4,X=(x+.5)/w*l.width,Y=(y+.5)/h*l.height
    const vignette=1-.24*Math.min(1,((x/w-.5)**2+(y/h-.5)**2)*2)
    let shadow=0
    if(shadows)for(const r of l.rects.slice(0,visible)){
      const dx=Math.max(0,r.x-X,X-r.x-r.width),yy=Math.max(0,r.y+dy-Y,Y-r.y-r.height-dy)
      shadow=Math.max(shadow,(chalk?.16:.58)*Math.exp(-(dx*dx+yy*yy)/(2*sigma*sigma)))
    }
    const inside=X>=l.outer&&X<l.width-l.outer&&Y>=l.outer&&Y<l.height-l.outer
    for(let c=0;c<3;c++){
      const v=blur?(pixels[(y*w+x)*3+c]*(chalk?.18:.48)+(chalk?rgb[c]:[8,11,16][c])*(chalk?.82:.52))*vignette:rgb[c]
      data[j+c]=transparent&&!inside?0:Math.round(v*(1-shadow))
    }
    data[j+3]=transparent&&!inside?Math.round(90*Math.exp(-(Math.max(l.outer-X,X-l.width+l.outer,l.outer-Y,Y-l.height+l.outer,0)**2)/(2*sigma*sigma))):255
  }
  let base=sharp(data,{raw:{width:w,height:h,channels:4}})
  if(workingProfile){
    const tagged=await base.withIccProfile(workingProfile).png().toBuffer()
    base=sharp(tagged,{ignoreIcc:true})
  }
  return base.resize(l.width,l.height,{fit:'fill',kernel:'cubic'})
}
const noise=Buffer.alloc(128*128*4)
let seed=79213
for(let i=0;i<noise.length;i+=4){seed=(Math.imul(seed,1664525)+1013904223)>>>0;noise.fill(seed&0x80000000?255:0,i,i+3);noise[i+3]=seed>>>28&7}
export const grain={input:noise,raw:{width:128,height:128,channels:4},tile:true}
