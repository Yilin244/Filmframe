// 独立抽象画画册渲染器（abstract-1.0）：照片 1:1 直通 + 3 种画册版式 + 3 种纸面底色 + 外部透明 PNG/WebP 自动覆写
import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import * as themeMod from './theme.mjs'
const fontSpec=themeMod.fontSpec||(spec=>spec)
import {ABSTRACT_PAPERS,ABSTRACT_STYLES,resolveAbstractRecipe} from './document/abstract-presets.mjs'
import {ABSTRACT_IMPL,generateAbstractArtwork} from './abstract-gen.mjs'
import {detectSubject} from './art.mjs'
import {paletteOf} from './palette.mjs'
import {captionFor} from './overlay.mjs'
import {outputExif} from './exif.mjs'
import {jpegWithExif} from './renderer.mjs'
import {formatFrameNo} from './document/frames.mjs'
import {createHash} from 'node:crypto'

export {ABSTRACT_IMPL}

const clamp=(v,lo,hi)=>v<lo?lo:v>hi?hi:v
const fitSize=(w,h,maxW,maxH)=>{const s=Math.min(maxW/w,maxH/h);return {width:w*s,height:h*s}}
const hexToRgb=hex=>{const s=hex.replace('#','');return [parseInt(s.slice(0,2),16),parseInt(s.slice(2,4),16),parseInt(s.slice(4,6),16)]}

function hash2(a,b,seed=0){
  let h=Math.imul((a+seed*7919)|0,374761393)+Math.imul((b+seed*6271)|0,668265263)|0
  h=Math.imul(h^(h>>>13),1274126177)
  return((h^(h>>>16))>>>0)/4294967296
}

function vnoise(x,y,period,seed){
  const xi=Math.floor(x),yi=Math.floor(y),xf=x-xi,yf=y-yi
  const u=xf*xf*(3-2*xf),v=yf*yf*(3-2*yf)
  const x0=((xi%period)+period)%period,x1=(x0+1)%period
  const y0=((yi%period)+period)%period,y1=(y0+1)%period
  const s=seed*7919
  return((hash2(x0+s,y0)*(1-u)+hash2(x1+s,y0)*u)*(1-v)+(hash2(x0+s,y1)*(1-u)+hash2(x1+s,y1)*u)*v)
}

export function abstractLayout(image,options={}){
  const recipe=resolveAbstractRecipe(options)
  const Wp=Math.max(16,Math.round(image.width))
  const Hp=Math.max(16,Math.round(image.height))
  let fullWidth,fullHeight,photo,artworkRect,textRect,frameRect=null

  if(recipe.layout==='monograph'){
    const sidePad=Math.round(Wp*0.076/0.848)
    fullWidth=Wp+2*sidePad
    const frameInset=Math.max(4,Math.round(fullWidth*0.024))
    const innerPad=sidePad-frameInset
    const topPad=frameInset+Math.round(innerPad*0.92)
    const midGap1=Math.round(Math.max(Hp*0.048,Wp*0.032))
    const artW=Math.round(Wp*0.68)
    const artH=Math.round(Math.min(Math.max(Hp*0.36,Wp*0.25),Hp*0.44))
    const midGap2=Math.round(Math.max(Hp*0.032,Wp*0.022))
    const colophonH=Math.round(Math.max(54,Math.min(Wp,Hp)*0.088))
    const bottomPad=frameInset+Math.round(innerPad*0.62)
    fullHeight=topPad+Hp+midGap1+artH+midGap2+colophonH+bottomPad
    photo={x:sidePad,y:topPad,width:Wp,height:Hp}
    artworkRect={x:sidePad+Math.round((Wp-artW)/2),y:topPad+Hp+midGap1,width:artW,height:artH}
    textRect={x:sidePad,y:artworkRect.y+artH+midGap2,width:Wp,height:colophonH}
    frameRect={x:frameInset,y:frameInset,width:fullWidth-2*frameInset,height:fullHeight-2*frameInset}
  }else if(recipe.layout==='gallery'){
    const sidePad=Math.round(Wp*0.055/0.89)
    fullWidth=Wp+2*sidePad
    const topPad=Math.round(Math.max(Hp*0.045,Wp*0.032))
    const gap1=Math.round(Math.max(Hp*0.034,Wp*0.024))
    const artW=Math.round(Wp*(options.editorialGear?0.56:0.68))
    const artH=Math.round(Math.min(Math.max(Hp*0.34,Wp*0.23),Hp*0.42))
    const gap2=Math.round(Math.max(Hp*0.022,Wp*0.016))
    const titleBandH=Math.round(Math.max(56,Math.min(Wp,Hp)*0.115))
    const bottomPad=Math.round(Math.max(Hp*0.042,Wp*0.030))
    fullHeight=topPad+Hp+gap1+artH+gap2+titleBandH+bottomPad
    photo={x:sidePad,y:topPad,width:Wp,height:Hp}
    artworkRect={x:Math.round((fullWidth-artW)/2),y:topPad+Hp+gap1,width:artW,height:artH}
    textRect={x:sidePad,y:artworkRect.y+artH+gap2,width:Wp,height:titleBandH}
  }else{
    // asymmetric（默认现代非对称画册跨栏）
    const sidePad=Math.round(Wp*0.055/0.89)
    fullWidth=Wp+2*sidePad
    const bandH=Math.round(Math.min(Math.max(Hp*0.49,Wp*0.34),Hp*0.58))
    const coreH=Hp+bandH
    fullHeight=Math.round(coreH/0.889)
    const topPad=Math.round(fullHeight*0.045)
    const gapY=Math.round(fullHeight*0.026)
    const bandY=topPad+Hp+gapY
    const artW=Math.round(Wp*0.58)
    const colGap=Math.round(Wp*0.06)
    photo={x:sidePad,y:topPad,width:Wp,height:Hp}
    artworkRect={x:sidePad,y:bandY,width:artW,height:bandH}
    textRect={x:sidePad+artW+colGap,y:bandY,width:Wp-artW-colGap,height:bandH}
  }

  const cap=options.masterMaxEdge===undefined||options.masterMaxEdge==='auto'?65500:Math.min(65500,Number(options.masterMaxEdge))
  const scale=Math.min(1,cap/Math.max(fullWidth,fullHeight))
  const pos=n=>Math.round(n*scale)
  const sz=n=>Math.max(1,pos(n))
  const scaleRect=r=>r?{x:pos(r.x),y:pos(r.y),width:sz(r.width),height:sz(r.height)}:null

  const width=sz(fullWidth),height=sz(fullHeight)
  const sPhoto=scaleRect(photo),sArt=scaleRect(artworkRect),sText=scaleRect(textRect),sFrame=scaleRect(frameRect)

  if(sPhoto.width<1||sArt.width<8||sText.width<8||sPhoto.y+sPhoto.height>=Math.min(sArt.y,sText.y)||Math.max(sArt.y+sArt.height,sText.y+sText.height)>height){
    throw Error('抽象画档长边上限过小，无法容纳照片、画作与版式区')
  }
  const warnings=scale<1?['抽象画档长边触及上限 '+cap+'，照片等比缩放，1:1 保真不再成立']:[]
  return {
    width,height,scale,
    layout:recipe.layout,style:recipe.style,density:recipe.density,fidelity:recipe.fidelity,paletteMode:recipe.palette,paper:recipe.paper,showPalette:recipe.showPalette,
    photo:sPhoto,rects:[sPhoto],cardRect:null,artworkRect:sArt,textRect:sText,frameRect:sFrame,warnings
  }
}

// 极轻印刷画册哑光纸底与微颗粒
function buildAbstractPaperBase(paperSpec,width,height,edge=960){
  const s=Math.min(1,edge/Math.max(width,height))
  const w=Math.max(16,Math.round(width*s)),h=Math.max(16,Math.round(height*s))
  const base=hexToRgb(paperSpec.baseHex)
  const amp=paperSpec.id==='warm_cotton'?2.8:paperSpec.id==='gallery_grey'?2.0:1.6
  const seed=paperSpec.id==='warm_cotton'?411:paperSpec.id==='gallery_grey'?613:211
  const data=Buffer.alloc(w*h*3)
  for(let y=0;y<h;y++){
    const ny=(y+.5)/h
    for(let x=0;x<w;x++){
      const nx=(x+.5)/w
      const cloud=(vnoise(nx*7,ny*7,32,seed)-0.5)*amp*2.2+(vnoise(nx*26,ny*26,64,seed+7)-0.5)*amp*1.1
      const i=(y*w+x)*3
      for(let ch=0;ch<3;ch++){
        const bias=paperSpec.id==='warm_cotton'?(ch===0?1.05:ch===2?0.85:1):1
        const v=base[ch]+cloud*bias
        data[i+ch]=v<0?0:v>255?255:Math.round(v)
      }
    }
  }
  return {data,raw:{width:w,height:h,channels:3}}
}

function buildAbstractGrainTile(paperSpec,size=128){
  const buf=Buffer.alloc(size*size*3)
  const strength=paperSpec.id==='warm_cotton'?0.016:0.011
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const n=vnoise(x*0.5,y*0.5,size,809)*0.6+hash2(x,y,907)*0.4
    const k=1-strength*n
    const i=(y*size+x)*3
    buf[i]=Math.round(255*k);buf[i+1]=Math.round(255*k);buf[i+2]=Math.round(255*k*(paperSpec.id==='warm_cotton'?0.996:1))
  }
  return buf
}

// 中英文自适应换行（不断字、不拉垮字距、不溢出）
function wrapLines(ctx,text,maxW,maxLines=3){
  if(!text)return {lines:[],fit:true}
  const cleaned=String(text).trim().replace(/\s+/g,' ')
  if(!cleaned)return {lines:[],fit:true}
  if(ctx.measureText(cleaned).width<=maxW)return {lines:[cleaned],fit:true}
  const hasSpaces=/\s/.test(cleaned)
  const tokens=hasSpaces?cleaned.split(' '):Array.from(cleaned)
  const sep=hasSpaces?' ':''
  const lines=[]
  let cur='',fit=true
  for(const tok of tokens){
    const cand=cur?cur+sep+tok:tok
    if(ctx.measureText(cand).width<=maxW){cur=cand;continue}
    if(!cur){
      let sub=''
      for(const ch of Array.from(tok)){
        if(ctx.measureText(sub+ch).width>maxW&&sub){
          if(lines.length<maxLines)lines.push(sub)
          else{fit=false;break}
          sub=ch
        }else sub+=ch
      }
      cur=sub
    }else{
      if(lines.length<maxLines){lines.push(cur);cur=tok}
      else{fit=false;break}
    }
    if(lines.length>=maxLines){fit=false;break}
  }
  if(cur){
    if(lines.length<maxLines)lines.push(cur)
    else fit=false
  }
  return {lines,fit}
}

function drawPaletteStrip(ctx,palette,x,y,swW,swH,gap,ruleColor){
  for(let i=0;i<palette.length;i++){
    const sx=x+i*(swW+gap)
    ctx.fillStyle=palette[i].hex
    ctx.fillRect(sx,y,swW,swH)
    ctx.strokeStyle=ruleColor
    ctx.lineWidth=Math.max(0.75,swH*0.08)
    ctx.strokeRect(sx,y,swW,swH)
  }
}

async function drawGearRow(ctx,gearAssets,boxX,boxY,boxW,boxH,alignRight=true){
  const items=[]
  if(gearAssets?.camera)items.push(gearAssets.camera)
  if(gearAssets?.filmStock)items.push(gearAssets.filmStock)
  if(!items.length||boxW<8||boxH<8)return
  const imgs=await Promise.all(items.map(async a=>({aspect:a.aspect,img:await loadImage(a.png)})))
  const gap=Math.max(4,Math.round(boxH*0.22))
  let totalW=0
  const scaled=imgs.map(it=>{
    const f=fitSize(it.aspect,1,boxW,boxH)
    totalW+=f.width
    return {img:it.img,...f}
  })
  totalW+=gap*(scaled.length-1)
  const k=totalW>boxW?boxW/totalW:1
  const finalW=totalW*k
  let gx=alignRight?boxX+boxW-finalW:boxX
  for(const it of scaled){
    const w=it.width*k,h=it.height*k
    ctx.drawImage(it.img,gx,boxY+(boxH-h)*0.5,w,h)
    gx+=w+gap*k
  }
}

async function renderTextOverlay(l,info,paperSpec,styleMeta,recipe,o,gearAssets){
  const {textRect:R}=l
  const canvas=createCanvas(R.width,R.height),ctx=canvas.getContext('2d')
  ctx.textBaseline='alphabetic'
  const W=R.width,H=R.height
  const hasCjk=/[\u3400-\u9fff]/.test(info.title||'')

  if(recipe.layout==='monograph'){
    // 最底栏横贯三段排版：左题名 · 中 NO. 01A · STYLE · 右色标与可选器材
    const padV=Math.max(2,Math.round(H*0.14))
    ctx.strokeStyle=paperSpec.ruleHex
    ctx.lineWidth=Math.max(1,Math.round(H*0.015))
    ctx.beginPath();ctx.moveTo(0,1);ctx.lineTo(W,1);ctx.stroke()

    const midText=`NO. ${info.frameNo}  ·  ${styleMeta.enLabel}`
    let midSize=clamp(Math.round(H*0.22),7,28)
    const setMidFont=()=>{
      ctx.font=fontSpec(`${midSize}px FFMono, FFSans`)
      ctx.letterSpacing=(midSize*0.09)+'px'
    }
    setMidFont()
    while(midSize>6&&ctx.measureText(midText).width>W*0.30){midSize*=0.92;setMidFont()}
    ctx.fillStyle=paperSpec.mutedHex
    ctx.textBaseline='middle'
    const midW=ctx.measureText(midText).width
    const midY=H*0.54

    // 左作品题名（严格限制在左侧 ~34% 区）
    const leftMaxW=Math.max(24,W*0.34)
    if(info.title){
      let tSize=clamp(Math.round(H*0.30),8,44)
      let lines=[info.title]
      while(tSize>=7){
        ctx.font=fontSpec(`${tSize}px FFSerif, FFSans`)
        ctx.letterSpacing=(tSize*(hasCjk?0.02:0.04))+'px'
        const res=wrapLines(ctx,info.title,leftMaxW,2)
        lines=res.lines
        if(res.fit&&(lines.length===1||tSize*2.4<=H*0.86))break
        tSize*=0.90
      }
      ctx.fillStyle=paperSpec.inkHex
      if(lines.length===1){
        ctx.fillText(lines[0],0,midY)
      }else if(lines.length>=2){
        const step=tSize*1.22
        ctx.fillText(lines[0],0,midY-step*0.45)
        ctx.fillText(lines[1],0,midY+step*0.45)
      }
    }

    // 中部居中图录编号
    setMidFont()
    ctx.fillStyle=paperSpec.mutedHex
    const midX=Math.max(leftMaxW+8,(W-midW)*0.5)
    ctx.fillText(midText,midX,midY)

    // 右侧极简四色色标 + 可选器材
    const rightStart=Math.max(midX+midW+12,W*0.70)
    const rightAvail=Math.max(16,W-rightStart)
    const hasGear=!!(o.editorialGear&&(gearAssets?.camera||gearAssets?.filmStock))
    const gearBoxW=hasGear?Math.min(rightAvail*0.44,H*1.6):0
    const palAvail=recipe.showPalette?Math.max(12,rightAvail-(gearBoxW?gearBoxW+8:0)):0
    if(recipe.showPalette&&info.palette?.length){
      const swH=clamp(Math.round(H*0.18),4,20)
      const swGap=Math.max(2,Math.round(swH*0.55))
      const swW=Math.min(swH*2.2,Math.max(3,(palAvail-3*swGap)/4))
      const palTotalW=4*swW+3*swGap
      const palX=W-gearBoxW-(gearBoxW?10:0)-palTotalW
      drawPaletteStrip(ctx,info.palette,palX,midY-swH*0.5,swW,swH,swGap,paperSpec.ruleHex)
    }
    if(hasGear){
      await drawGearRow(ctx,gearAssets,W-gearBoxW,padV,gearBoxW,H-2*padV,true)
    }
    return canvas.toBuffer('image/png')
  }

  if(recipe.layout==='gallery'){
    // 经典居中画册版：居中宽字距衬线题名 + 可选四色色标 + 若启用器材靠右避让
    const hasGear=!!(o.editorialGear&&(gearAssets?.camera||gearAssets?.filmStock))
    const gearReserve=hasGear?Math.min(W*0.18,H*1.8):0
    const titleZoneW=Math.max(40,W-(hasGear?gearReserve*2:0))
    const cx=W*0.5
    let cursorY=H*0.12

    if(info.title){
      const disp=hasCjk?info.title:info.title.toUpperCase()
      const track=hasCjk?0.06:0.20
      let tSize=clamp(Math.round(H*0.26),8,48)
      const setup=()=>{
        ctx.font=fontSpec(`${tSize}px FFSerif, FFSans`)
        ctx.letterSpacing=(tSize*track)+'px'
      }
      setup()
      while(tSize>8&&ctx.measureText(disp).width>titleZoneW*0.92){tSize*=0.92;setup()}
      const {lines}=wrapLines(ctx,disp,titleZoneW*0.94,2)
      ctx.fillStyle=paperSpec.inkHex
      ctx.textBaseline='top'
      for(const ln of lines){
        const lw=ctx.measureText(ln).width
        ctx.fillText(ln,cx-lw*0.5,cursorY)
        cursorY+=tSize*1.28
      }
    }else{
      const sub=`${styleMeta.enLabel}${info.date?'  ·  '+info.date:''}`
      const mSize=clamp(Math.round(H*0.16),7,22)
      ctx.font=fontSpec(`${mSize}px FFMono, FFSans`)
      ctx.letterSpacing=(mSize*0.12)+'px'
      ctx.fillStyle=paperSpec.mutedHex
      ctx.textBaseline='top'
      const lw=ctx.measureText(sub).width
      ctx.fillText(sub,cx-lw*0.5,cursorY)
      cursorY+=mSize*1.5
    }

    if(recipe.showPalette&&info.palette?.length){
      const swH=clamp(Math.round(H*0.09),3,14)
      const swGap=Math.max(3,Math.round(swH*0.75))
      const swW=Math.min(swH*2.8,Math.max(4,(titleZoneW*0.28-3*swGap)/4))
      const totalW=4*swW+3*swGap
      const py=Math.min(H-swH-2,cursorY+H*0.12)
      drawPaletteStrip(ctx,info.palette,cx-totalW*0.5,py,swW,swH,swGap,paperSpec.ruleHex)
    }

    if(hasGear){
      await drawGearRow(ctx,gearAssets,W-gearReserve,H*0.14,gearReserve,H*0.72,true)
    }
    return canvas.toBuffer('image/png')
  }

  // asymmetric（默认非对称现代画册右侧信息区，精致左对齐）
  const padL=Math.round(W*0.04)
  const availW=Math.max(24,W-padL)
  let y=Math.round(H*0.06)

  // 顶部极细短横线
  const ruleW=Math.round(availW*0.16),ruleH=Math.max(1,Math.round(H*0.004))
  ctx.fillStyle=paperSpec.inkHex
  ctx.globalAlpha=0.55
  ctx.fillRect(padL,y,ruleW,ruleH)
  ctx.globalAlpha=1
  y+=Math.max(8,Math.round(H*0.075))

  // 题名（自适应换行，绝不强行宽字距也不截断）
  if(info.title){
    let tSize=clamp(Math.round(availW*0.088),10,64)
    const maxTitleH=H*0.44
    let lines=[]
    while(tSize>=8){
      ctx.font=fontSpec(`${tSize}px FFSerif, FFSans`)
      ctx.letterSpacing=(tSize*(hasCjk?0.02:0.035))+'px'
      const res=wrapLines(ctx,info.title,availW*0.96,3)
      lines=res.lines
      if(res.fit&&lines.length*tSize*1.28<=maxTitleH)break
      tSize*=0.90
    }
    ctx.fillStyle=paperSpec.inkHex
    ctx.textBaseline='top'
    for(const ln of lines){
      ctx.fillText(ln,padL,y)
      y+=tSize*1.28
    }
    y+=Math.max(6,Math.round(H*0.045))
  }

  // 流派 / 副标 / 日期与胶片微注
  const sub1=`NO. ${info.frameNo}  ·  ${styleMeta.enLabel}`
  const sub2=[info.date,info.stock].filter(Boolean).join('  ·  ')
  const metaSize=clamp(Math.round(availW*0.038),7,24)
  ctx.font=fontSpec(`${metaSize}px FFMono, FFSans`)
  ctx.letterSpacing=(metaSize*0.08)+'px'
  ctx.fillStyle=paperSpec.mutedHex
  ctx.textBaseline='top'
  ctx.fillText(sub1,padL,y,availW*0.96)
  y+=metaSize*1.55
  if(sub2){
    ctx.fillText(sub2,padL,y,availW*0.96)
    y+=metaSize*1.55
  }

  // 底部左对齐极简四色色标条 + 可选器材小图
  const hasGear=!!(o.editorialGear&&(gearAssets?.camera||gearAssets?.filmStock))
  const bottomLimit=H-Math.round(H*0.06)
  const swH=clamp(Math.round(availW*0.030),4,20)
  const swGap=Math.max(3,Math.round(availW*0.018))
  const swW=clamp(Math.round(availW*0.105),6,44)
  const gearH=hasGear?clamp(Math.round(H*0.18),16,84):0
  const palY=bottomLimit-swH-(hasGear?gearH+Math.round(H*0.04):0)

  if(recipe.showPalette&&info.palette?.length&&palY>y+4){
    drawPaletteStrip(ctx,info.palette,padL,palY,swW,swH,swGap,paperSpec.ruleHex)
  }
  if(hasGear){
    const gy=bottomLimit-gearH
    if(gy>y+4)await drawGearRow(ctx,gearAssets,padL,gy,availW*0.72,gearH,false)
  }
  return canvas.toBuffer('image/png')
}

export async function renderAbstract(images,o,dir,stem,temp,editorial=null,signal,proof=false){
  const start=performance.now()
  const a=images[0]
  const recipe=resolveAbstractRecipe(o)
  const paperSpec=ABSTRACT_PAPERS.find(p=>p.id===recipe.paper)||ABSTRACT_PAPERS[0]
  const styleMeta=ABSTRACT_STYLES.find(s=>s.id===recipe.style)||ABSTRACT_STYLES[0]
  const l=abstractLayout(a,o),warnings=[...l.warnings]
  await fs.mkdir(dir,{recursive:true})
  const work=await fs.mkdtemp(path.join(temp,'abstract-'))
  const output=path.join(dir,stem+'__abstract.jpg')

  try{
    const meta=await sharp(a.path,{limitInputPixels:false}).metadata()
    const keep=!!o.preserveIcc&&meta.icc?.length>=128&&meta.icc.toString('ascii',16,20)==='RGB '
    let icc='srgb'
    if(keep){icc=path.join(work,'source.icc');await fs.writeFile(icc,meta.icc)}
    const toWorking=async(buf,info)=>keep?sharp(buf,{raw:info}).withIccProfile(icc,{attach:false}).raw({depth:'uchar'}).toBuffer():buf

    // 照片：1:1 像素直通（仅触及上限才缩放）
    let photo=sharp(a.path,{limitInputPixels:false,ignoreIcc:keep}).rotate()
    if(l.photo.width!==a.width||l.photo.height!==a.height)photo=photo.resize(l.photo.width,l.photo.height,{fit:'fill',kernel:'lanczos3'})
    const photoRaw=await photo.removeAlpha().toColourspace('srgb').raw({depth:'uchar'}).toBuffer()
    const crop=(await detectSubject(a.path)).subject
    signal?.throwIfAborted()

    const per=editorial?.perImage?.[0]
    const extAsset=per?.assets?.abstract||null
    const slot=l.artworkRect
    let artPng,placedArtworkRect,source,seed,palette4

    if(extAsset){
      source='external'
      const fitted=fitSize(extAsset.width,extAsset.height,slot.width,slot.height)
      const aw=Math.max(1,Math.round(fitted.width)),ah=Math.max(1,Math.round(fitted.height))
      placedArtworkRect={x:slot.x+Math.floor((slot.width-aw)/2),y:slot.y+Math.floor((slot.height-ah)/2),width:aw,height:ah}
      artPng=await sharp(extAsset.png).resize(aw,ah,{fit:'fill',kernel:'lanczos3'}).png().toBuffer()
      if(keep)artPng=await sharp(artPng).withIccProfile(icc,{attach:false}).png().toBuffer()
      palette4=await paletteOf(a.path,crop)
      seed=createHash('sha256').update(extAsset.sha256||extAsset.file).digest().readUInt32BE(0)
    }else{
      source='generated'
      placedArtworkRect=slot
      const gen=await generateAbstractArtwork(a.path,crop,slot.width,slot.height,o,proof)
      artPng=keep?await sharp(gen.png).withIccProfile(icc,{attach:false}).png().toBuffer():gen.png
      seed=gen.seed
      palette4=gen.palette4
    }
    signal?.throwIfAborted()

    const title=(o.workTitle??per?.title??captionFor(a,o)??'').trim()
    const info={
      title,
      date:a.exif?.dateTimeOriginal?.slice(0,10)||'',
      stock:a.filmStock||(o.withExif?a.exif?.model||'':''),
      frameNo:o.frameNumbers?.[0]||formatFrameNo(o.frameStart??1),
      palette:palette4
    }
    const textPngRaw=await renderTextOverlay(l,info,paperSpec,styleMeta,recipe,o,per?.assets)
    const textPng=keep?await sharp(textPngRaw).withIccProfile(icc,{attach:false}).png().toBuffer():textPngRaw

    // 纸面底色与哑光微颗粒
    const paper=buildAbstractPaperBase(paperSpec,l.width,l.height,proof?320:960)
    let bg=sharp(paper.data,{raw:paper.raw})
    bg=sharp(await bg.withIccProfile(icc).png().toBuffer(),{ignoreIcc:keep})
    const grainSize=Math.min(proof?128:256,2**Math.floor(Math.log2(Math.max(16,Math.min(l.width,l.height)))))
    const grain=await toWorking(buildAbstractGrainTile(paperSpec,grainSize),{width:grainSize,height:grainSize,channels:3})

    // 数码照片极细低对比收边线（胶片扫描件检测到黑边或 rawBorder 时省去）
    const solid=async(width,height,color)=>{
      const buf=Buffer.alloc(width*height*3)
      for(let i=0;i<buf.length;i+=3){buf[i]=color[0];buf[i+1]=color[1];buf[i+2]=color[2]}
      return toWorking(buf,{width,height,channels:3})
    }
    const raw=(width,height)=>({width,height,channels:3})
    const frameLayers=[]
    if(!crop&&!a.rawBorder){
      const lineCol=paperSpec.id==='gallery_grey'?[190,190,186]:paperSpec.id==='warm_cotton'?[212,204,191]:[208,206,200]
      const w=Math.max(1,Math.round(l.photo.width*0.00055)),gap=Math.max(1,Math.round(l.photo.width*0.0018))
      const extra=w+gap
      if(extra<=Math.min(l.photo.x,l.photo.y)){
        const x=l.photo.x-extra,y=l.photo.y-extra,bw=l.photo.width+2*extra,bh=l.photo.height+2*extra
        const horiz=await solid(bw,w,lineCol),vert=await solid(w,bh,lineCol)
        frameLayers.push(
          {input:horiz,raw:raw(bw,w),left:x,top:y},
          {input:horiz,raw:raw(bw,w),left:x,top:y+bh-w},
          {input:vert,raw:raw(w,bh),left:x,top:y},
          {input:vert,raw:raw(w,bh),left:x+bw-w,top:y}
        )
      }
    }

    // 博物图录版心外框（0.75px 等比微细出版物边框）
    const monographFrame=[]
    if(l.frameRect){
      const fr=l.frameRect,fw=Math.max(1,Math.round(Math.min(l.width,l.height)*0.0006))
      const col=paperSpec.id==='gallery_grey'?[178,180,183]:paperSpec.id==='warm_cotton'?[196,188,176]:[194,193,189]
      const horiz=await solid(fr.width,fw,col),vert=await solid(fw,fr.height,col)
      monographFrame.push(
        {input:horiz,raw:raw(fr.width,fw),left:fr.x,top:fr.y},
        {input:horiz,raw:raw(fr.width,fw),left:fr.x,top:fr.y+fr.height-fw},
        {input:vert,raw:raw(fw,fr.height),left:fr.x,top:fr.y},
        {input:vert,raw:raw(fw,fr.height),left:fr.x+fr.width-fw,top:fr.y}
      )
    }

    const layers=[
      {input:grain,raw:raw(grainSize,grainSize),tile:true,blend:'multiply'},
      ...monographFrame,
      {input:photoRaw,raw:raw(l.photo.width,l.photo.height),left:l.photo.x,top:l.photo.y},
      ...frameLayers,
      {input:artPng,left:placedArtworkRect.x,top:placedArtworkRect.y},
      {input:textPng,left:l.textRect.x,top:l.textRect.y}
    ]
    const composite=bg.resize(l.width,l.height,{fit:'fill',kernel:'cubic'}).composite(layers)
    const target=keep?composite.keepIccProfile():composite.withIccProfile('srgb')
    const exif=outputExif(meta.exif,l.width,l.height,a.exif,warnings)
    const quality=o.quality??95
    const coded=path.join(work,'encoded.jpg'),staging=path.join(work,'ready.jpg')
    await target.removeAlpha().jpeg({quality,chromaSubsampling:'4:4:4'}).toFile(coded)
    await jpegWithExif(coded,staging,exif)
    signal?.throwIfAborted()
    await fs.rename(staging,output)

    return {
      path:output,
      width:l.width,
      height:l.height,
      photoScale:l.scale,
      scaleApplied:l.scale,
      photoRects:[l.photo],
      cardRect:null,
      style:'abstract',
      quality,
      overlayMode:'canvas',
      labels:[info.title,styleMeta.enLabel].filter(Boolean),
      logoRect:null,
      sequenceFrames:[],
      warnings,
      bytes:(await fs.stat(output)).size,
      elapsedMs:Math.round(performance.now()-start),
      abstract:{
        impl:ABSTRACT_IMPL,
        source,
        style:recipe.style,
        layout:recipe.layout,
        density:recipe.density,
        fidelity:recipe.fidelity,
        paletteMode:recipe.palette,
        paper:recipe.paper,
        showPalette:recipe.showPalette,
        artworkRect:placedArtworkRect,
        textRect:l.textRect,
        palette:palette4,
        seed,
        title,
        ...(source==='external'?{assetPath:extAsset.file,alphaBounds:extAsset.alphaBounds}:{})
      }
    }
  }finally{await fs.rm(work,{force:true,recursive:true,maxRetries:5,retryDelay:120})}
}
