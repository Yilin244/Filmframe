import { defaults, presets } from './presets/index.mjs'
import { STYLE_SPECS, EXIF_BAND } from './styles.mjs'
export const even = n => Math.max(2, Math.round(n / 2) * 2)
const px = n => Math.max(1, Math.round(n))
export function dimensions(s) {
  const m = /^(\d+)[x×](\d+)$/i.exec(s)
  if (!m || +m[1]<1 || +m[2]<1) throw Error('无效尺寸 '+s)
  return m.slice(1).map(Number)
}
import {aspect} from './document/aspect.mjs'
export {aspect}
// Equal-height gates share one integer geometry for all reveal steps and both output paths.
function gateSpread(images,profile,o,metaRatio){
  const spec=STYLE_SPECS.cinema_gate
  const ratios=images.map(i=>i.width/i.height)
  const shortRatio=Math.min(1,...ratios)
  const bottomRatio=(o.caption?spec.padBottom:spec.padBottomNoCaption)+metaRatio
  function strip(height){
    const widths=ratios.map(r=>px(r*height)),short=Math.min(height,...widths)
    const side=px(short*spec.padSide),top=px(short*spec.padTop),bottom=px(short*bottomRatio)
    // Independent JPEG 4:4:4 blocks keep even the last pixel of an earlier gate stable.
    const gap=Math.max(8,Math.round(short*.022))
    return {widths,side,top,short,gap,width:widths.reduce((a,b)=>a+b,0)+2*side+(widths.length-1)*gap,
      height:height+top+bottom}
  }
  const anchor=images.reduce((best,i)=>i.width*i.height>best.width*best.height?i:best)
  let photoH=anchor.height,width,height
  const warnings=[]
  if(profile==='master'){
    const natural=strip(photoH)
    const minH=Math.ceil(natural.height/(1-2*spec.outerY))
    const unit=Math.ceil(Math.max(minH/9,(natural.width+2*spec.outerX*minH)/16))
    const cap=Math.min(65500,o.masterMaxEdge==='auto'?65500:Number(o.masterMaxEdge))
    const scale=Math.min(1,cap/(unit*16))
    width=px(unit*16*scale);height=px(unit*9*scale)
    photoH=px(photoH*scale)
    if(scale<1)warnings.push('母版长边触及上限，照片等比缩放')
  }else{
    ;[width,height]=dimensions(o.videoBase).map(n=>even(n*o.videoScale))
    const availW=width-2*px(Math.min(width,height)*spec.outerX),availH=height-2*px(height*spec.outerY)
    const across=ratios.reduce((a,b)=>a+b,0)+shortRatio*(2*spec.padSide+(ratios.length-1)*.022)
    photoH=Math.floor(Math.min(availW/across,availH/(1+shortRatio*(spec.padTop+bottomRatio))))
    while(photoH>0){
      const s=strip(photoH)
      if(s.width<=availW&&s.height<=availH)break
      photoH--
    }
  }
  const s=strip(photoH)
  if(photoH<1||s.width>width||s.height>height)throw Error('输出画布太小，无法容纳全部片门')
  const cardRect={x:Math.round((width-s.width)/2),y:Math.round((height-s.height)/2),width:s.width,height:s.height}
  const y=cardRect.y+s.top
  let x=cardRect.x+s.side
  const rects=s.widths.map(w=>{
    const r={x,y,width:w,height:photoH}
    x+=w+s.gap
    return r
  })
  const scale=photoH/anchor.height
  return {width,height,rects,cardRect,stylized:true,reference:profile==='master'?s.short:Math.min(width,height),
    footerY:Math.round((y+photoH+cardRect.y+s.height)/2),metaBand:Math.round(s.short*metaRatio),
    scaleApplied:scale,photoScale:scale,outer:cardRect.y,aspectClass:'standard',warnings,raw:false,
    overlayMode:Math.max(width,height)>16000?'svg':'skia'}
}
export function layout(images, preset, profile, options={}, letterbox=false) {
  const o={...defaults,...options}, p=presets[preset], [a]=images
  const spread=preset==='spread_pair', flash=preset==='flash_montage', native=preset==='native_frame'
  const metaRatio=o.withExif&&o.showMeta!=='false'?EXIF_BAND:0
  if(spread&&o.style==='cinema_gate')return gateSpread(images,profile,o,metaRatio)
  const cls=aspect(a.width/a.height,o), master=profile==='master', s=Math.min(...images.map(i=>Math.min(i.width,i.height)))
  const raw=!!o.rawBorder||(preset==='film_6x7_archive' && a.rawBorder)
  const spec=!spread&&!flash&&!raw&&!(native&&o.transparentOuter)&&o.style&&o.style!=='minimal'?STYLE_SPECS[o.style]:null
  const hasCaption=!!(o.caption&&String(o.caption).trim())
  const pad=raw||flash ? 0 : spec ? px(s*spec.padSide) : px(s*(p.pad??.04))
  const padTop=raw||flash ? 0 : spec ? px(s*spec.padTop) : pad
  const bottom=raw||flash ? 0 : spec ? px(s*((hasCaption?spec.padBottom:spec.padBottomNoCaption)+metaRatio)) : px(s*(p.bottom??.07))
  // 单图母版默认紧贴装裱框边缘，不留视频画布外黑边；显式暗糊外底或 16:9 母版画布仍保留外边距
  const masterOuter=spec&&((o.bg==='blur'&&(spec.useBlurBg||o.style==='cinema_gate'))||(cls==='standard'&&o.masterCanvas==='16:9'))
  const outer=native&&o.transparentOuter ? px(s*.04) : spec&&(!master||masterOuter) ? px(s*spec.outerY) : 0
  const gap=Math.round(s*.016), naturalW=images.reduce((n,i)=>n+i.width,0)+(images.length-1)*gap+2*(pad+outer)
  const naturalH=Math.max(...images.map(i=>i.height))+padTop+bottom+2*outer
  const ratio=a.width/a.height
  const [bw,bh]=dimensions(o.videoBase), baseW=even(bw*o.videoScale), baseH=even(bh*o.videoScale)
  let w=baseW,h=baseH, scale=1, warnings=[]
  if(master){
    w=naturalW; h=naturalH
    if(spread || (cls==='standard' && o.masterCanvas==='16:9')){
      const unit=Math.ceil(Math.max(w/16,h/9)); w=unit*16; h=unit*9
    }
    const cap=Math.min(65500,o.masterMaxEdge==='auto'?65500:Number(o.masterMaxEdge))
    scale=Math.min(1,cap/Math.max(w,h)); w=px(w*scale); h=px(h*scale)
    if(scale<1) warnings.push('母版长边触及上限，照片等比缩放')
  }else if(!letterbox && !spread && !flash){
    if(cls==='ultra_wide'){
      h=even(Math.min(baseH,Math.max(bh,a.height*o.maxVideoUpscale))); w=even(h*ratio)
      if(h<baseH) warnings.push('宽幅短边受升采限制')
    }else if(cls==='ultra_tall'){
      w=even(Math.min(baseW,Math.max(bw,a.width*o.maxVideoUpscale))); h=even(w/ratio)
      if(w<baseW) warnings.push('竖幅短边受升采限制')
    }else if(native){
      if(naturalW/naturalH>=baseW/baseH) h=even(w*naturalH/naturalW)
      else w=even(h*naturalW/naturalH)
    }
    const k=Math.min(1,Math.floor(Math.min(o.videoMaxLongEdge,65500)/2)*2/Math.max(w,h))
    if(k<1){w=even(w*k);h=even(h*k);warnings.push('视频长边受上限保护')}
  }
  let rects=[], footerY, cardRect=null
  if(spec && !master && !(native && cls==='standard' && !letterbox)){
    // 风格化三层卡片：保证卡纸 + 照片 + 底栏在任意比例（竖图/横图/宽幅/全览）中严格居中且不裁切
    const short=Math.min(w,h)
    const ox=px(short*(letterbox?Math.min(spec.outerX,.045):spec.outerX))
    const oy=px(short*(letterbox?Math.min(spec.outerY,.05):spec.outerY))
    const availW=Math.max(2,w-2*ox), availH=Math.max(2,h-2*oy)
    const kTop=spec.padTop, kSide=spec.padSide, kBot=(hasCaption?spec.padBottom:spec.padBottomNoCaption)+metaRatio
    let rw, rh
    if(ratio>=1){
      rh=px(Math.min(availW/(ratio+2*kSide), availH/(1+kTop+kBot)))
      rw=px(rh*ratio)
    }else{
      rw=px(Math.min(availW/(1+2*kSide), availH/(1/ratio+kTop+kBot)))
      rh=px(rw/ratio)
    }
    const sp=Math.min(rw,rh)
    const cpSide=px(sp*kSide), cpTop=px(sp*kTop), cpBot=px(sp*kBot)
    const cardW=Math.min(w,rw+2*cpSide), cardH=Math.min(h,rh+cpTop+cpBot)
    const cardX=Math.round((w-cardW)/2), cardY=Math.round((h-cardH)/2)
    cardRect={x:cardX,y:cardY,width:cardW,height:cardH}
    rects=[{x:cardX+cpSide,y:cardY+cpTop,width:rw,height:rh}]
    scale=rh/a.height
    footerY=cardY+cpTop+rh+cpBot*.5
  }else if(master || (native && cls==='standard' && !letterbox)){
    if(!master)scale=Math.min(w/naturalW,h/naturalH)
    const contentW=naturalW-2*(pad+outer)
    let x=(w-contentW*scale)/2
    const top=(h-naturalH*scale)/2+(padTop+outer)*scale
    for(const i of images){
      rects.push({x:Math.round(x),y:Math.round(top),width:px(i.width*scale),height:px(i.height*scale)})
      x+=(i.width+gap)*scale
    }
    if(spec){
      const cardW=px((naturalW-2*outer)*scale), cardH=px((naturalH-2*outer)*scale)
      cardRect={x:Math.round((w-cardW)/2),y:Math.round((h-cardH)/2),width:cardW,height:cardH}
    }
    footerY=top+(naturalH-padTop-bottom-2*outer+bottom*.5)*scale
  }else{
    const short=Math.min(w,h), gutter=spread?Math.round(h*.016):0
    const maxW=letterbox?w*.95 : raw||flash?w:w-(spread?.12*h:.08*short)
    const maxH=letterbox?h*.95:raw||flash?h:h*(spread?.88:(p.height??.90))
    const sum=images.reduce((n,i)=>n+i.width/i.height,0)
    const rh=px(Math.min(maxH,(maxW-gutter*(images.length-1))/sum))
    const widths=images.map(i=>px(rh*i.width/i.height))
    let x=(w-widths.reduce((n,v)=>n+v,0)-gutter*(images.length-1))/2
    const y=Math.max(0,Math.round((h-rh)*(spread||flash||raw||preset==='vertical_dark_blur'?.5:.37)))
    rects=images.map((i,k)=>{const r={x:Math.round(x),y,width:widths[k],height:rh};x+=widths[k]+gutter;return r})
    if(flash && o.flashFit==='cover')rects=[{x:0,y:0,width:w,height:h}]
    scale=rects[0].height/a.height
    footerY=y+rh+(h-y-rh)*.48
  }
  const reference=master?s*scale:Math.min(w,h)
  const metaBand=spec?Math.round(Math.min(rects[0].width,rects[0].height)*metaRatio):0
  return {width:w,height:h,rects,cardRect,metaBand,stylized:!!spec,footerY:Math.round(footerY),reference,scaleApplied:scale,photoScale:scale,
    outer:px(outer*scale)*(outer>0),aspectClass:spread?'standard':cls,warnings,raw,
    overlayMode:Math.max(w,h)>16000?'svg':'skia'}
}
