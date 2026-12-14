import sharp from 'sharp'
import fs from 'node:fs/promises'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {createReadStream} from 'node:fs'

import {pipeline} from 'node:stream/promises'
import {createWriteStream} from 'node:fs'
import {layout,even} from './layout.mjs'
import {themes} from './theme.mjs'
import {backdrop,box,grain,overlay} from './overlay.mjs'
import {stylizedBackdrop,stylizedCardUnderlay,stylizedForeground} from './styles.mjs'
import {outputExif} from './exif.mjs'
import {planEditorial,renderEditorialLayers,editorialReport,editorialOrBaseLayout} from './editorial.mjs'
sharp.cache(false)
sharp.concurrency(2)
export async function atomic(file,bytes){
  const tmp=file+'.'+randomUUID()+'.tmp'
  try{await fs.writeFile(tmp,bytes);await fs.rename(tmp,file)}finally{await fs.rm(tmp,{force:true})}
}
export async function jpegWithExif(from,to,exif){
  const dst=createWriteStream(to)
  await pipeline(async function*(){
    yield Buffer.from([255,216]);yield exif
    yield* createReadStream(from,{start:2})
  },dst)
}
async function textLayers(images,preset,l,o){
  const a=images[0]
  const metadata=l.metaBand?await overlay(a,preset,{
    ...l,footerY:l.cardRect.y+l.cardRect.height-l.metaBand/2,
    reference:Math.min(...l.rects.map(r=>Math.min(r.width,r.height)))
  },{...o,caption:'',showMeta:'true',theme:o.style==='floating_mat'?'chalk':'obsidian'}):{list:[],labels:[],rects:[]}
  const footer=l.stylized?stylizedForeground(images,l,o):await overlay(a,preset,l,o)
  return {footer,metadata}
}
export async function editorialPreview(images,preset,profile,o,editorial,letterbox=false){
  const l=editorialOrBaseLayout(images,preset,profile,o,editorial,letterbox)
  const {footer,metadata}=await textLayers(images,preset,l,o)
  const reserved=[...(footer.rects||[]),...(metadata.rects||[])]
  return {...editorialReport(planEditorial({l,o,images,editorial,reserved,profile,preset,letterbox})),reserved}
}
export async function renderProfile(images,preset,profile,o,dir,stem,temp,letterbox=false,editorial=null,signal){
  const start=performance.now(),a=images[0],l=editorialOrBaseLayout(images,preset,profile,o,editorial,letterbox)

  const work=await fs.mkdtemp(path.join(temp,'layers-'))
  const png=preset==='native_frame'&&o.transparentOuter
  const base=path.join(dir,stem+'__'+profile+(letterbox?'_letterbox':''))
  const ext=png?'.png':'.jpg',output=base+ext,frames=[]
  try{
    const meta=await sharp(a.path,{limitInputPixels:false}).metadata()
    let icc='srgb'
    const hasRgbIcc=profile==='master'&&o.preserveIcc&&meta.icc?.length>=128&&meta.icc.toString('ascii',16,20)==='RGB '
    if(hasRgbIcc){
      icc=path.join(work,'source.icc')
      await fs.writeFile(icc,meta.icc)
    }
    const preserveRGB=hasRgbIcc
    const photos=[]
    for(const [index,image] of images.entries()){
      signal?.throwIfAborted()
      const rect=l.rects[index],file=path.join(work,'photo'+index+'.tif')
      const sourceMeta=preserveRGB&&index>0?await sharp(image.path,{limitInputPixels:false}).metadata():meta
      const sameProfile=preserveRGB && sourceMeta.icc?.equals(meta.icc)
      let photo=sharp(image.path,{limitInputPixels:false,ignoreIcc:!!sameProfile}).rotate()
      if(rect.width!==image.width || rect.height!==image.height || preset==='flash_montage'&&o.flashFit==='cover')
        photo=photo.resize(rect.width,rect.height,{fit:preset==='flash_montage'&&o.flashFit==='cover'?'cover':'fill',kernel:'lanczos3'})
      // Untagged intermediate pixels carry the working RGB profile selected for the canvas.
      if(!sameProfile)photo=photo.withIccProfile(preserveRGB?icc:'srgb',{attach:false})
      await photo.toColourspace('srgb').tiff({compression:'lzw',tile:true,bitdepth:8}).toFile(file)
      photos.push({input:file,left:rect.x,top:rect.y,limitInputPixels:false})
    }
    signal?.throwIfAborted()
    const exif=outputExif(meta.exif,l.width,l.height,a.exif,l.warnings)
    const quality=o.quality??(profile==='video'?96:95)
    const {footer,metadata}=await textLayers(images,preset,l,o)
    const underlay=l.stylized?stylizedCardUnderlay(l,o):[]
    const backdropLayer=l.stylized?await stylizedBackdrop(a,l,o,preserveRGB?icc:undefined):null
    const decor=editorial?planEditorial({l,o,images,editorial,reserved:[...(footer.rects||[]),...(metadata.rects||[])],profile,preset,letterbox}):null
    const decorActive=!!decor&&decor.enabled&&decor.items.length>0
    if(decorActive||l.editorialPortrait)o={...o,editorialPaper:true}
    const decorLayers=decorActive?await renderEditorialLayers(decor,{icc:preserveRGB?icc:undefined,theme:o.theme,svg:l.overlayMode==='svg'}):[]
    async function encode(dest,visible){
      signal?.throwIfAborted()
      const layers=[]
      if(l.stylized){
        const fullCard=l.cardRect&&l.cardRect.x<=0&&l.cardRect.y<=0&&l.cardRect.width>=l.width&&l.cardRect.height>=l.height
        if(!fullCard&&Math.min(l.width,l.height)>=128)layers.push(grain)
        layers.push(...underlay)
        for(let i=0;i<visible;i++)layers.push(photos[i])
      }else{
        if((o.bg==='blur'||preset==='vertical_dark_blur'||o.tallOverview)&&!o.editorialPaper&&!png&&Math.min(l.width,l.height)>=128)layers.push(grain)
        for(let i=0;i<visible;i++){
          const r=l.rects[i],line=Math.max(1,Math.round(l.reference*.00045))
          if(!l.raw&&!images[i].rawBorder&&preset!=='flash_montage'){
            const x=Math.max(0,r.x-line),y=Math.max(0,r.y-line)
            const right=Math.min(l.width,r.x+r.width+line),bottom=Math.min(l.height,r.y+r.height+line)
            const stroke=(left,top,w,h)=>{if(w>0&&h>0)layers.push(box(left,top,w,h,themes[o.theme].line))}
            stroke(x,y,right-x,r.y-y);stroke(x,r.y+r.height,right-x,bottom-r.y-r.height)
            stroke(x,r.y,r.x-x,r.height);stroke(r.x+r.width,r.y,right-r.x-r.width,r.height)
          }
          layers.push(photos[i])
        }
      }
      for(const d of decorLayers)if(d.imageIndex<visible)layers.push({input:d.input,left:d.left,top:d.top})
      const bg=backdropLayer?.clone()??await backdrop(a,preset,l,o,visible,preserveRGB?icc:undefined)
      const marks=l.stylized&&visible<images.length?stylizedForeground(images,l,o,visible):footer
      const composite=bg.composite([...layers,...marks.list,...metadata.list])
      const target=preserveRGB?composite.keepIccProfile():composite.withIccProfile(icc)
      const staging=path.join(work,'ready'+ext)
      if(png)await target.png().toFile(staging)
      else{
        const coded=path.join(work,'encoded.jpg')
        await target.removeAlpha().jpeg({quality,chromaSubsampling:'4:4:4'}).toFile(coded)
        await jpegWithExif(coded,staging,exif)
      }
      signal?.throwIfAborted()
      await fs.rename(staging,dest)
    }
    await encode(output,images.length)
    if(o.progressive&&images.length>1){
      for(let i=1;i<=images.length;i++){
        const dest=base+'_step'+i+ext
        if(i===images.length)await fs.copyFile(output,dest)
        else await encode(dest,i)
        frames.push(dest)
      }
    }
    return {path:output,width:l.width,height:l.height,photoScale:l.photoScale,scaleApplied:l.scaleApplied,photoRects:l.rects,cardRect:l.cardRect,
      ...(editorial?{editorial:{...editorialReport(decor),reserved:[...(footer.rects||[]),...(metadata.rects||[])]}}:{}),
      style:l.stylized?o.style:'minimal',quality:png?undefined:quality,
      overlayMode:l.overlayMode,labels:[...footer.labels,...metadata.labels],logoRect:metadata.logoRect??footer.logoRect,sequenceFrames:frames,warnings:l.warnings,
      bytes:(await fs.stat(output)).size,elapsedMs:Math.round(performance.now()-start)}
  }finally{await fs.rm(work,{force:true,recursive:true,maxRetries:5,retryDelay:120})}
}
export async function matte(dir,sizes,ratio=2.35){
  await fs.mkdir(dir,{recursive:true})
  const items=[]
  for(const [width,height] of sizes){
    const win=Math.min(height,even(width/ratio)),band=Math.floor((height-win)/2)
    const file=path.join(dir,'cinema_'+String(ratio).replace('.','')+'_'+width+'x'+height+'.png')
    const layers=[]
    if(band>0)layers.push(box(0,0,width,band,'black'))
    if(height-band-win>0)layers.push(box(0,band+win,width,height-band-win,'black'))
    const png=await sharp({create:{width,height,channels:4,background:'#00000000'}}).composite(layers).png().toBuffer()
    await atomic(file,png);items.push({path:file,width,height,windowHeight:win,bytes:png.length})
  }
  return items
}
