// 艺术档：照片像素 1:1 直通 + art-5.0 程序化厚涂油画（保边底稿归纳 / 卷曲流场 / 1–5 档写意 / 0–4 档山脉河流云雾破界延展）
import {createHash} from 'node:crypto'
import * as themeMod from './theme.mjs'
const fontSpec=themeMod.fontSpec||(spec=>spec)
import {paletteOf} from './palette.mjs'
import {buildOrganicField} from './art-silhouette.mjs'
import {resolveArtRecipe} from './document/art-presets.mjs'
import sharp from 'sharp'
import fs from 'node:fs/promises'
import path from 'node:path'
import {createCanvas} from '@napi-rs/canvas'
import {captionFor} from './overlay.mjs'
import {outputExif} from './exif.mjs'
import {jpegWithExif} from './renderer.mjs'

export const ART_IMPL='art-5.0'
const PAPER=[245,234,212],PAPER_AGE=[10,14,20]
const INK='#3E2B1D',MUTED='#69523D'
const PAINT_MAX_EDGE=7680,SEED=20261212

function fitSize(width,height,maxWidth,maxHeight){
  const scale=Math.min(maxWidth/width,maxHeight/height)
  return {width:width*scale,height:height*scale}
}

export function artLayout(image,options={}){
  const recipe=resolveArtRecipe(options)
  const extend=recipe.extend
  const content=Math.max(128,image.width)
  const side=content*.167,top=content*.077,bottom=content*.080
  const portrait=image.height>image.width
  const wide=image.width>2*image.height
  const paired=portrait||wide
  const layout=paired?'side-by-side':'stacked'
  const studyColumn=content*(portrait?.58:wide?.66:.74)
  const paintLimit=content*(portrait?.68:wide?.54:.555)
  const study=fitSize(image.width,image.height,Math.min(studyColumn,PAINT_MAX_EDGE),Math.min(paintLimit,PAINT_MAX_EDGE))
  const textWidth=content*(portrait?.37:wide?.30:1),textHeight=textWidth*(portrait?.815:wide?.65:.185)
  const nextRow=top+image.height+content*.052
  const rowHeight=Math.max(study.height,textHeight)
  const paintTop=paired?nextRow+(rowHeight-study.height)/2:nextRow
  const textGap=!paired&&extend>=4?.105:!paired&&extend>=3?.080:.054
  const textTop=paired?nextRow+(rowHeight-textHeight)/2:paintTop+study.height+content*textGap
  const fullWidth=content+2*side,fullHeight=Math.max(paintTop+study.height,textTop+textHeight)+bottom
  const cap=options.masterMaxEdge===undefined||options.masterMaxEdge==='auto'?65500:Math.min(65500,Number(options.masterMaxEdge))
  const scale=Math.min(1,cap/Math.max(fullWidth,fullHeight))
  const position=n=>Math.round(n*scale)
  const size=n=>Math.max(1,position(n))
  const width=size(fullWidth),height=size(fullHeight),photoWidth=size(image.width)
  const photo={x:Math.floor((width-photoWidth)/2),y:position(top),width:photoWidth,height:size(image.height)}
  const center=n=>Math.floor((width-n)/2)
  const painting={x:paired?position(side+(studyColumn-study.width)/2):center(size(study.width)),
    y:position(paintTop),width:size(study.width),height:size(study.height)}
  const text={x:paired?width-position(side)-size(textWidth):center(size(textWidth)),
    y:position(textTop),width:size(textWidth),height:size(textHeight)}
  const panelOverlap=paired?painting.x+painting.width>text.x:painting.y+painting.height>text.y
  if(photo.y+photo.height>Math.min(painting.y,text.y)||panelOverlap||Math.max(painting.y+painting.height,text.y+text.height)>height){
    throw Error('艺术档长边上限过小，无法容纳照片、画作与页脚')
  }
  const warnings=scale<1?['艺术档长边触及上限 '+cap+'，照片等比缩放，1:1 保真不再成立']:[]
  return {width,height,scale,layout,photo,painting,text,warnings}
}

// 胶片扫描件的黑边与片边字样不进画作：跳过外侧邻帧条，把片边字样视作黑边内的缺口，至少两边成立才裁
async function subjectRect(file){
  const {data,info:{width:w,height:h}}=await sharp(file,{limitInputPixels:false}).rotate().resize(320,320,{fit:'inside'}).greyscale().raw().toBuffer({resolveWithObject:true})
  const border=v=>{const s=[...v].sort((a,b)=>a-b),n=s.length;return s[Math.floor(n*.75)]-s[Math.floor(n*.25)]<26&&s[n>>1]<48}
  const row=y=>border(data.subarray(y*w,y*w+w))
  const col=x=>{const v=Buffer.alloc(h);for(let y=0;y<h;y++)v[y]=data[y*w+x];return border(v)}
  const inset=(test,size)=>{
    const limit=Math.round(size*.15),gap=Math.max(2,Math.round(size*.03)),band=new Uint8Array(limit)
    for(let i=0;i<limit;i++)band[i]=test(i)?1:0
    for(let i=0;i<limit;i++){
      if(band[i])continue
      let j=i
      while(j<limit&&!band[j])j++
      if(i>0&&j<limit&&j-i<gap)band.fill(1,i,j)
    }
    // 片边字样可隔开两段黑边，取最靠里的连续黑带。
    const minRun=Math.max(2,Math.round(size*.0075))
    let firstEnd=0,lastSolidEnd=0
    for(let i=0;i<limit;){
      if(!band[i]){i++;continue}
      const start=i
      while(i<limit&&band[i])i++
      if(!firstEnd)firstEnd=i
      if(i-start>=minRun)lastSolidEnd=i
    }
    return lastSolidEnd||firstEnd
  }
  const top=inset(y=>row(y),h),bottom=inset(y=>row(h-1-y),h)
  const left=inset(x=>col(x),w),right=inset(x=>col(w-1-x),w)
  const sides=[[top,Math.round(h*.015)],[bottom,Math.round(h*.015)],[left,Math.round(w*.015)],[right,Math.round(w*.015)]].filter(([n,min])=>n>=min)
  if(sides.length<2)return null
  return {left:left/w,top:top/h,width:1-(left+right)/w,height:1-(top+bottom)/h}
}
// 缩略图定位的边界精度约 ±1 个缩略像素，按原图分辨率把残留黑边再收干净
function trimBorder(raw,w,h,crop,step){
  const border=v=>{const s=[...v].sort((a,b)=>a-b),n=s.length;return s[Math.floor(n*.75)]-s[Math.floor(n*.25)]<26&&s[n>>1]<48}
  const line=(x,y,horizontal)=>{
    const n=horizontal?w:h,v=new Array(n)
    for(let i=0;i<n;i++){const o=(horizontal?y*w+x+i:(y+i)*w+x)*3;v[i]=raw[o]*.2126+raw[o+1]*.7152+raw[o+2]*.0722}
    return border(v)
  }
  const run=(from,dir,horizontal)=>{let n=0;while(n<step&&line(horizontal?0:from+dir*n,horizontal?from+dir*n:0,horizontal))n++;return n}
  const L=run(crop.left,1,false),R=run(crop.left+crop.width-1,-1,false)
  const T=run(crop.top,1,true),B=run(crop.top+crop.height-1,-1,true)
  return {left:crop.left+L,top:crop.top+T,width:crop.width-L-R,height:crop.height-T-B}
}
async function resolveCrop(file,width,height,photo,photoRaw){
  const a={width,height},l={photo}
    const frac=await subjectRect(file)
    let crop=frac?{left:Math.round(frac.left*a.width),top:Math.round(frac.top*a.height),width:Math.round(frac.width*a.width),height:Math.round(frac.height*a.height)}:null
    if(crop){
      if(!photoRaw){
        const meta=await sharp(file,{limitInputPixels:false}).metadata()
        const keep=meta.icc?.length>=128&&meta.icc.toString('ascii',16,20)==='RGB '
        photoRaw=await sharp(file,{limitInputPixels:false,ignoreIcc:!!keep}).rotate().removeAlpha().toColourspace('srgb').raw({depth:'uchar'}).toBuffer()
      }
      const kx=l.photo.width/a.width,ky=l.photo.height/a.height
      const trimmed=trimBorder(photoRaw,l.photo.width,l.photo.height,
        {left:Math.round(crop.left*kx),top:Math.round(crop.top*ky),width:Math.round(crop.width*kx),height:Math.round(crop.height*ky)},
        Math.ceil(Math.max(a.width,a.height)/320)*2)
      crop={left:Math.round(trimmed.left/kx),top:Math.round(trimmed.top/ky),width:Math.round(trimmed.width/kx),height:Math.round(trimmed.height/ky)}
    }

    return crop
}
export async function detectSubject(file){
  const {autoOrient:{width,height}}=await sharp(file,{limitInputPixels:false}).metadata()
  const subject=await resolveCrop(file,width,height,{width,height})
  const normalized=subject?{left:subject.left/width,top:subject.top/height,width:subject.width/width,height:subject.height/height}:{left:0,top:0,width:1,height:1}
  return {width,height,subject,normalized}
}
function hash2(a,b){
  let h=Math.imul(a|0,374761393)+Math.imul(b|0,668265263)|0
  h=Math.imul(h^h>>>13,1274126177)
  return ((h^h>>>16)>>>0)/4294967296
}
function vnoise(x,y,period,seed){
  const xi=Math.floor(x),yi=Math.floor(y),xf=x-xi,yf=y-yi
  const u=xf*xf*(3-2*xf),v=yf*yf*(3-2*yf)
  const x0=((xi%period)+period)%period,x1=(x0+1)%period,y0=((yi%period)+period)%period,y1=(y0+1)%period
  const a=hash2(x0+seed*7919,y0),b=hash2(x1+seed*7919,y0),c=hash2(x0+seed*7919,y1),d=hash2(x1+seed*7919,y1)
  return (a*(1-u)+b*u)*(1-v)+(c*(1-u)+d*u)*v
}
function rng(seed){
  let s=seed>>>0
  return()=>{s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}
}
async function blurRaw(buf,w,h,sigma,channels=3){
  if(sigma<0.3)return buf
  const image=sharp(buf,{raw:{width:w,height:h,channels}}).blur(sigma)
  if(channels===1)image.toColourspace('b-w')
  return image.raw().toBuffer()
}
const clamp01=v=>v<0?0:v>1?1:v
const smoothstep=(e0,e1,x)=>{const d=e1-e0,t=clamp01(Math.abs(d)<1e-6?(x>=e1?1:0):(x-e0)/d);return t*t*(3-2*t)}
function kuwaharaPass(buf,w,h,kr,power){
  const sw=w+1,sh=h+1,N=sw*sh
  const sR=new Float64Array(N),sG=new Float64Array(N),sB=new Float64Array(N),sQ=new Float64Array(N)
  for(let y=0;y<h;y++){
    let rAcc=0,gAcc=0,bAcc=0,qAcc=0
    const row=y*w,outRow=(y+1)*sw,prevRow=y*sw
    for(let x=0;x<w;x++){
      const p=(row+x)*3,r=buf[p],g=buf[p+1],b=buf[p+2]
      rAcc+=r;gAcc+=g;bAcc+=b;qAcc+=r*r+g*g+b*b
      const idx=outRow+x+1,top=prevRow+x+1
      sR[idx]=sR[top]+rAcc;sG[idx]=sG[top]+gAcc;sB[idx]=sB[top]+bAcc;sQ[idx]=sQ[top]+qAcc
    }
  }
  const out=Buffer.allocUnsafe(w*h*3)
  const box=(xa,ya,xb,yb)=>{
    const i00=ya*sw+xa,i10=ya*sw+(xb+1),i01=(yb+1)*sw+xa,i11=(yb+1)*sw+(xb+1)
    const cnt=(xb-xa+1)*(yb-ya+1)
    const r=sR[i11]-sR[i10]-sR[i01]+sR[i00]
    const g=sG[i11]-sG[i10]-sG[i01]+sG[i00]
    const b=sB[i11]-sB[i10]-sB[i01]+sB[i00]
    const q=sQ[i11]-sQ[i10]-sQ[i01]+sQ[i00]
    const mr=r/cnt,mg=g/cnt,mb=b/cnt
    const vr=Math.max(0,q/cnt-(mr*mr+mg*mg+mb*mb))
    const wgt=1/Math.pow(vr+24,power)
    return [mr,mg,mb,wgt]
  }
  for(let y=0;y<h;y++){
    const ym=y-kr<0?0:y-kr,yp=y+kr>=h?h-1:y+kr
    for(let x=0;x<w;x++){
      const xm=x-kr<0?0:x-kr,xp=x+kr>=w?w-1:x+kr
      const q0=box(xm,ym,x,y),q1=box(x,ym,xp,y),q2=box(xm,y,x,yp),q3=box(x,y,xp,yp)
      const ws=q0[3]+q1[3]+q2[3]+q3[3]
      const o=(y*w+x)*3
      out[o]=Math.min(255,Math.max(0,Math.round((q0[0]*q0[3]+q1[0]*q1[3]+q2[0]*q2[3]+q3[0]*q3[3])/ws)))
      out[o+1]=Math.min(255,Math.max(0,Math.round((q0[1]*q0[3]+q1[1]*q1[3]+q2[1]*q2[3]+q3[1]*q3[3])/ws)))
      out[o+2]=Math.min(255,Math.max(0,Math.round((q0[2]*q0[3]+q1[2]*q1[3]+q2[2]*q2[3]+q3[2]*q3[3])/ws)))
    }
  }
  return out
}
async function simplifyUnderpainting(src,w,h,abstraction){
  if(abstraction<=20)return {simp:src,barrierSrc:src}
  const absT=clamp01((abstraction-20)/80)
  const cap=1600,maxDim=Math.max(w,h)
  const bw=maxDim>cap?Math.max(24,Math.round(w*cap/maxDim)):w
  const bh=maxDim>cap?Math.max(24,Math.round(h*cap/maxDim)):h
  let work=maxDim>cap?await sharp(src,{raw:{width:w,height:h,channels:3}}).resize(bw,bh,{fit:'fill',kernel:'cubic'}).raw().toBuffer():src
  const kr=Math.max(2,Math.round(Math.min(bw,bh)*(.0042+.0155*Math.pow(absT,1.15))))
  const power=3.2+2.6*absT
  let simpWork=kuwaharaPass(work,bw,bh,kr,power)
  if(abstraction>=72){
    const kr2=Math.max(2,Math.round(kr*.85))
    const pass2=kuwaharaPass(simpWork,bw,bh,kr2,power+.8)
    const p2Mix=smoothstep(72,84,abstraction)
    if(p2Mix>=.99)simpWork=pass2
    else for(let i=0;i<simpWork.length;i++)simpWork[i]=Math.round(simpWork[i]*(1-p2Mix)+pass2[i]*p2Mix)
  }
  if(abstraction>=58){
    // 高档位下凝聚色块层次，令碎小渐变归纳成概括色阶平面
    const qMix=smoothstep(58,96,abstraction)*.28,step=18+10*smoothstep(72,96,abstraction)
    for(let i=0;i<simpWork.length;i++){
      const q=Math.round(simpWork[i]/step)*step
      simpWork[i]=Math.min(255,Math.max(0,Math.round(simpWork[i]*(1-qMix)+q*qMix)))
    }
  }
  const simpFull=maxDim>cap?await sharp(simpWork,{raw:{width:bw,height:bh,channels:3}}).resize(w,h,{fit:'fill',kernel:'cubic'}).raw().toBuffer():simpWork
  const simpMix=smoothstep(20,62,abstraction),barrierMix=smoothstep(24,80,abstraction)*.88
  const simp=Buffer.allocUnsafe(src.length),barrierSrc=Buffer.allocUnsafe(src.length)
  for(let i=0;i<src.length;i++){
    simp[i]=Math.round(src[i]*(1-simpMix)+simpFull[i]*simpMix)
    barrierSrc[i]=Math.round(src[i]*(1-barrierMix)+simpFull[i]*barrierMix)
  }
  return {simp,barrierSrc}
}
// 颜料调色盘：依据 chroma 与 abstraction 引入受控亮部微暖/暗部微冷色偏及逐笔印象派色彩跃动
function tone(r,g,b,j,chroma=54,abstraction=42,rnd=null){
  const satGain=.85+(chroma/100)*.63
  const splitAmt=clamp01((chroma/100)*.52+(abstraction/100)*.48)
  const lum0=(r*.2126+g*.7152+b*.0722)/255
  const warmW=smoothstep(.54,.84,lum0)*(1-.55*smoothstep(.88,.99,lum0))*splitAmt
  const coolW=smoothstep(.46,.14,lum0)*splitAmt
  let sr=r+warmW*11-coolW*8,sg=g+warmW*5-coolW*2,sb=b-warmW*9+coolW*11
  if(rnd&&abstraction>18){
    const wobble=(.015+.095*Math.pow(abstraction/100,1.3))*(.6+.6*chroma/100)*84
    const dt=(rnd()-.5)*wobble
    sr+=dt;sb-=dt*.85;sg+=(rnd()-.5)*wobble*.5
  }
  const gray=(sr*.2126+sg*.7152+sb*.0722)*j
  return [
    Math.min(255,Math.max(0,gray+(sr*j-gray)*satGain)),
    Math.min(255,Math.max(0,gray+(sg*j-gray)*satGain)),
    Math.min(255,Math.max(0,gray+(sb*j-gray)*satGain))
  ]
}

function stroke(c,x0,y0,ang,len,wid,r,g,b,r2,g2,b2,alpha,thick,dry,knife,rnd){
  const {W,H,w,h,padL,padT,col,cov,hgt,edgeD,barrier,layer,sample,bristles,organic,skyStroke,protect,cutScale=1,curveAmp=.105,thickScale=1}=c
  const cs=Math.cos(ang),sn=Math.sin(ang),hw=wid/2
  const x1=x0+cs*len,y1=y0+sn*len
  const xa=Math.max(0,Math.floor(Math.min(x0,x1)-hw)),xb=Math.min(W-1,Math.ceil(Math.max(x0,x1)+hw))
  const ya=Math.max(0,Math.floor(Math.min(y0,y1)-hw)),yb=Math.min(H-1,Math.ceil(Math.max(y0,y1)+hw))
  const nb=Math.max(3,Math.round(wid/3)),nbH=Math.max(3,Math.round(wid/7)),seed=(rnd()*1e9)|0
  const soft=knife?.07:.38,phase=rnd()*6.283,segment=Math.max(3,wid*.35)
  for(let y=ya;y<=yb;y++){
    const iy=y<padT?0:y>=padT+h?h-1:y-padT
    for(let x=xa;x<=xb;x++){
      const dx=x-x0,dy=y-y0,u=dx*cs+dy*sn
      if(u<0||u>len)continue
      const v=dy*cs-dx*sn+hw*curveAmp*Math.sin(phase+u/len*3.6),av=v<0?-v:v
      if(av>hw)continue
      const e=(1-av/hw)/soft
      if(e<=0)continue
      const ef=e>1?1:e*e*(3-2*e),s=v/hw,t=u/len,i=y*W+x
      const d=edgeD[i]
      if(d<=0.002)continue
      const bi=Math.min(nb-1,((s*.5+.5)*nb)|0)
      const load=.61+.39*hash2(bi,seed),dep=1-dry*t*t
      if(t>.76+.24*hash2(bi>>1,seed+29)+.12*(1-s*s))continue
      if(hash2(bi*31+seed,(u/segment)|0)>load*dep*1.2)continue
      // 有机模式下避免边缘像高斯雾边被橡皮擦淡，保留真实刷毛飞白与笔锋
      const edgeGate=organic?(skyStroke?Math.pow(d,.82):Math.pow(d,.54)):d
      let a=alpha*ef*Math.min(1,load*dep*1.28)*edgeGate
      if(layer>0||(organic&&(d<.72||protect))){
        const ix=x<padL?0:x>=padL+w?w-1:x-padL
        const p=(iy*w+ix)*3
        const delta=Math.abs(barrier[p]-barrier[sample])+Math.abs(barrier[p+1]-barrier[sample+1])+Math.abs(barrier[p+2]-barrier[sample+2])
        const cut=(layer===0?148:layer===1?170:layer===2?104:layer===3?74:52)*cutScale
        if(delta>cut*1.7)continue
        if(delta>cut*.55)a*=Math.max(0,(cut*1.7-delta)/(cut*1.15))
      }
      if(a<.03)continue
      const mix=knife&&layer<2?(.5+.5*Math.sin(s*2.4+phase))*.55:0
      const i3=i*3
      col[i3]+=(r+(r2-r)*mix-col[i3])*a
      col[i3+1]+=(g+(g2-g)*mix-col[i3+1])*a
      col[i3+2]+=(b+(b2-b)*mix-col[i3+2])*a
      if(d<1){
        const pigment=hash2(bi,seed+53)*(.6+.4*dep)
        bristles[i]+=(pigment-bristles[i])*Math.min(1,a*1.85)
      }
      cov[i]+=a*(1-cov[i])
      const ridge=knife?.75+.7*s*s*s:.55+.25*load
      const hb=Math.min(nbH-1,((s*.5+.5)*nbH)|0)
      const target=thick*thickScale*ridge*(.85+.3*hash2(hb,seed+17))*(1-.3*t)
      hgt[i]+=(target-hgt[i])*a
    }
  }
}

// 边缘特征顺切线甩尾收尖笔触：入笔柔和、无锯齿宽条纹，且在安全缓冲带外缘（outF>=0.93）严格归零
function tailStroke(c,x0,y0,ang,len,wid,r,g,b,r2,g2,b2,alpha,thick,dry,rnd,taper=.78,knife=false,softness=null){
  const {W,H,w,h,padL,padT,padR,padB,col,cov,hgt,thickScale=1}=c
  const cs=Math.cos(ang),sn=Math.sin(ang),hw0=wid/2
  const x1=x0+cs*len,y1=y0+sn*len
  const xa=Math.max(0,Math.floor(Math.min(x0,x1)-hw0)),xb=Math.min(W-1,Math.ceil(Math.max(x0,x1)+hw0))
  const ya=Math.max(0,Math.floor(Math.min(y0,y1)-hw0)),yb=Math.min(H-1,Math.ceil(Math.max(y0,y1)+hw0))
  const nb=Math.max(4,Math.round(wid/2.4)),nbH=Math.max(3,Math.round(wid/6)),seed=(rnd()*1e9)|0
  const phase=rnd()*6.283,segment=Math.max(2.5,Math.min(9,wid*.22)),soft=softness??(knife?.18:.44)
  let maxOut=0
  for(let y=ya;y<=yb;y++){
    const oy=y<padT?(padT-y)/Math.max(1,padT):y>=padT+h?(y-(padT+h-1))/Math.max(1,padB):0
    const outY=y<padT?padT-y:y>=padT+h?y-(padT+h-1):0
    for(let x=xa;x<=xb;x++){
      const dx=x-x0,dy=y-y0,u=dx*cs+dy*sn
      if(u<0||u>len)continue
      const t=u/len
      const lead=t<.14?smoothstep(0,.14,t):1
      const hw=hw0*(1-taper*t)*(.55+.45*lead)
      if(hw<.55)continue
      const v=dy*cs-dx*sn+hw*.11*Math.sin(phase+t*3.8),av=v<0?-v:v
      if(av>hw)continue
      const ox=x<padL?(padL-x)/Math.max(1,padL):x>=padL+w?(x-(padL+w-1))/Math.max(1,padR):0
      const outF=Math.hypot(ox,oy)
      const safe=outF<=.54?1:outF>=.93?0:1-((outF-.54)/.39)*((outF-.54)/.39)*(3-2*(outF-.54)/.39)
      if(safe<=.01)continue
      const e=(1-av/hw)/soft
      if(e<=0)continue
      const ef=e>1?1:e*e*(3-2*e),s=v/hw
      const bi=Math.min(nb-1,((s*.5+.5)*nb)|0)
      const load=.66+.34*hash2(bi,seed),dep=(1-dry*t*t*.82)*(1-.40*t)
      if(t>.74+.26*hash2(bi>>1,seed+29)+.10*(1-s*s))continue
      const cell=hash2(bi*31+seed,(u/segment)|0)
      if(t>.52&&cell>load*dep*1.32)continue
      const texMod=.72+.28*cell
      const a=alpha*ef*lead*Math.min(1,load*dep*1.18)*texMod*safe
      if(a<.02)continue
      const i=y*W+x,i3=i*3,mix=(.5+.5*Math.sin(s*2.2+phase))*.45
      col[i3]+=(r+(r2-r)*mix-col[i3])*a
      col[i3+1]+=(g+(g2-g)*mix-col[i3+1])*a
      col[i3+2]+=(b+(b2-b)*mix-col[i3+2])*a
      cov[i]+=a*(1-cov[i])
      const hb=Math.min(nbH-1,((s*.5+.5)*nbH)|0)
      const target=thick*thickScale*(knife?.70+.55*s*s:.55+.25*load)*(.85+.3*hash2(hb,seed+17))*(1-.60*t)
      hgt[i]+=(target-hgt[i])*a
      const outX=x<padL?padL-x:x>=padL+w?x-(padL+w-1):0
      const dOut=Math.max(outX,outY)
      if(dOut>maxOut)maxOut=dOut
    }
  }
  return maxOut
}
// Underpaint, planes, modelling, small contours, selected glints.
// Radius is tied to the short axis and scaled by brushScale with safe bounds.
const LAYERS=(u,brushScale=1)=>{
  const floors=[3.2,2.2,1.6,1.0,0.8],caps=[u*.10,u*.065,u*.04,u*.025,u*.015]
  return [
    [u/27,1.13,.94,1,.15,true],
    [u/53,1.24,.93,.90,.23,true],
    [u/107,1.32,.91,.80,.30,true],
    [u/225,1.39,.92,.69,.32,false],
    [u/500,1.40,.95,.53,.25,false]
  ].map(([r,spacing,alpha,thick,dry,knife],index)=>({
    r:Math.min(Math.max(floors[index],caps[index]),Math.max(floors[index],r*brushScale)),
    spacing,alpha,thick,dry,knife,index
  }))
}

// Integrate the structure tensor on a small neighbourhood. Include colour
// edges even when two opposing slopes have similar luminance.
function field(ref,x,y,w,h,r){
  let xx=0,xy=0,yy=0
  const d=Math.max(1,Math.round(r*.62)),k=Math.max(1,Math.round(r*.43))
  for(let dy=-d;dy<=d;dy+=d)for(let dx=-d;dx<=d;dx+=d){
    const i=(Math.max(k,Math.min(h-1-k,y+dy))*w+Math.max(k,Math.min(w-1-k,x+dx)))*3
    for(let j=i;j<i+3;j++){
      const gx=ref[j+3*k]-ref[j-3*k],gy=ref[j+3*k*w]-ref[j-3*k*w]
      xx+=gx*gx;xy+=gx*gy;yy+=gy*gy
    }
  }
  const trace=xx+yy
  return {angle:.5*Math.atan2(-2*xy,yy-xx),strength:Math.sqrt(trace/27),coherence:Math.hypot(xx-yy,2*xy)/(1+trace)}
}

function envelope(src,w,h,seed){
  const edge=new Float32Array(w*h)
  const random=rng(seed+7),tilt=(random()-.5)*.08
  const profile=(n,stride,offset,step,vertical)=>{
    const line=new Float32Array(n)
    const phase=random()*9
    for(let t=0;t<n;t++){
      // Follow light and shade just inside this particular margin.
      let sum=0,diff=0,last
      for(let j=0;j<9;j++){
        const i=(offset+t*stride+Math.floor((vertical?w:h)*(.032+j*.013))*step)*3
        const val=src[i]*.3+src[i+1]*.5+src[i+2]*.2
        sum+=val
        if(j)diff+=Math.abs(last-val)
        last=val
      }
      const u=t/n
      line[t]=.056+tilt*(u-.5)*Math.sign(step)+(vnoise(phase+u*4.7,1,32,seed)-.5)*.084+
        (vnoise(phase+u*13,2,32,seed)-.5)*.034+(sum/2295-.5)*.018-Math.min(.027,diff*.000145)
    }
    const sm=new Float32Array(n)
    const r=Math.max(1,Math.round(n*.009))
    let total=0
    for(let i=-r;i<n;i++){
      if(i+r<n)total+=line[i+r]
      if(i>r)total-=line[i-r-1]
      if(i>=0)sm[i]=Math.max(.027,Math.min(.108,total/(Math.min(n-1,i+r)-Math.max(0,i-r)+1)))
    }
    return sm
  }
  const top=profile(w,1,0,w,false),bottom=profile(w,1,(h-1)*w,-w,false)
  const left=profile(h,w,0,1,true),right=profile(h,w,w-1,-1,true)
  const corners=Array.from({length:4},()=>.145+random()*.17)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=x/w,v=y/h
    const dx=Math.min(u-left[y],1-u-right[y]),dy=Math.min(v-top[x],1-v-bottom[x])
    const radius=corners[(u>.5?1:0)+(v>.5?2:0)]
    let d=Math.min(dx,dy)
    if(d>.065&&dx+dy>radius*1.1){edge[y*w+x]=1;continue}
    if(dx<radius&&dy<radius)d=radius-Math.hypot(radius-dx,radius-dy)
    if(d>-.025&&d<.09){
      const horizontal=dy<dx
      d+=(vnoise(u*(horizontal?23:77),v*(horizontal?77:21),128,seed+5)-.5)*.039+
        (vnoise(u*123,v*123,256,seed+9)-.5)*.012
    }
    edge[y*w+x]=Math.max(0,Math.min(1,d/.067,Math.min(u,v,1-u,1-v)*34))
  }
  return edge
}
async function paintOil(src,w,h,guide=[],edgeMode='organic',pad={left:0,right:0,top:0,bottom:0},signal,recipe=resolveArtRecipe({}),kScale=1){
  const seed=createHash('sha256').update(src).digest().readUInt32LE(0)
  const rnd=rng(seed),unit=Math.min(w,h),organic=edgeMode!=='vignette'
  const {style,extend,brushScale,abstraction,impasto,chroma}=recipe
  const activeExtend=organic?extend:0
  const padL=activeExtend>0?pad.left:0,padR=activeExtend>0?pad.right:0,padT=activeExtend>0?pad.top:0,padB=activeExtend>0?pad.bottom:0
  const W=w+padL+padR,H=h+padT+padB
  const col=new Float32Array(W*H*3),cov=new Float32Array(W*H),hgt=new Float32Array(W*H)
  const bristles=new Float32Array(W*H)
  let edgeD,org=null
  if(organic){
    org=await buildOrganicField(src,w,h,guide,seed,activeExtend)
    edgeD=new Float32Array(W*H)
    for(let Y=0;Y<H;Y++){
      const inY=Y>=padT&&Y<padT+h
      const v=Math.max(0,Math.min(1,(Y-padT+.5)/h))
      const oy=Y<padT?(padT-Y)/Math.max(1,padT):Y>=padT+h?(Y-(padT+h-1))/Math.max(1,padB):0
      for(let X=0;X<W;X++){
        const inX=X>=padL&&X<padL+w
        const u=Math.max(0,Math.min(1,(X-padL+.5)/w))
        const p=org.presenceAt(u,v)
        const rib=org.ribbonAt(u,v)
        if(inX&&inY){
          // 真正冲出画框的特征（河流/左右山脉余脉/云气）在边界内侧保留全权重衔接，其余外缘留出柔和纸边消融带
          const rim=Math.min(u,v,1-u,1-v)
          let allowTouch=activeExtend>0&&rib>=.48&&(v>.54||v<.06)
          if(!allowTouch&&activeExtend>0&&org.mountainExits?.length){
            for(const m of org.mountainExits){
              if((m.side==='left'&&u<.14)||(m.side==='right'&&u>.86))if(v>=m.skyTop-.03&&v<=m.baseV+.05){allowTouch=true;break}
            }
          }
          if(!allowTouch&&activeExtend>=2&&org.foliageExits?.length&&v>.68){
            for(const f of org.foliageExits)if(Math.hypot(u-f.u,v-f.v)<.16){allowTouch=true;break}
          }
          const softRim=allowTouch?Math.max(.85,Math.min(1,Math.max(0,(rim-.002)/.028))):Math.min(1,Math.max(0,(rim-.012)/.048))
          edgeD[Y*W+X]=p*softRim
        }else{
          const ox=X<padL?(padL-X)/Math.max(1,padL):X>=padL+w?(X-(padL+w-1))/Math.max(1,padR):0
          const outD=Math.hypot(ox,oy)
          let extEdge=activeExtend>0&&rib>.46&&v>.54&&outD<.28?p*(1-outD/.28)*.82:0
          if(activeExtend>0&&outD<.22&&org.mountainExits?.length){
            for(const m of org.mountainExits){
              if((m.side==='left'&&X<padL)||(m.side==='right'&&X>=padL+w))
                if(v>=m.skyTop-.02&&v<=m.baseV+.04)extEdge=Math.max(extEdge,p*(1-outD/.22)*.82)
            }
          }
          edgeD[Y*W+X]=extEdge
        }
      }
    }
  }else{
    edgeD=envelope(src,w,h,seed)
  }
  const {simp,barrierSrc}=await simplifyUnderpainting(src,w,h,abstraction)
  const barrier=await blurRaw(barrierSrc,w,h,Math.max(.55,unit/1550))
  const cutScale=.70+1.15*(abstraction/100)
  const curveAmp=.105+.14*clamp01((abstraction-20)/80)
  const thickScale=.55+.75*(impasto/100)
  const absFlow=clamp01((abstraction-15)/85)
  const curlAt=(u,v)=>{
    const eps=.015
    const psi=(uu,vv)=>vnoise(uu*3.6+1.1,vv*3.6+2.3,32,seed+193)+.45*vnoise(uu*7.5+4.1,vv*7.5+5.7,64,seed+211)
    const cx=(psi(u,v+eps)-psi(u,v-eps))/(2*eps)
    const cy=-(psi(u+eps,v)-psi(u-eps,v))/(2*eps)
    return [cx,cy]
  }
  const ctx={W,H,w,h,padL,padT,padR,padB,col,cov,hgt,edgeD,barrier,bristles,organic,skyStroke:false,cutScale,curveAmp,thickScale}
  for(const L of LAYERS(unit,brushScale)){
    const n=L.index,r=L.r,step=Math.max(1.15,r*L.spacing)
    if(n===3&&abstraction>=82)continue
    const refBase=n===4?barrier:simp
    const blurSigma=r*[.46,.31,.25,.20][n]*(abstraction>=60?Math.max(.55,1-(abstraction-55)/100):1)
    const ref=n===4?barrier:await blurRaw(refBase,w,h,blurSigma)
    ctx.layer=n
    for(let gy=0;gy<h;gy+=step){
      signal?.throwIfAborted()
      for(let gx=0;gx<w;gx+=step){
        const x0=(gx+rnd()*step)|0,y0=(gy+rnd()*step)|0
        if(x0>=w||y0>=h)continue
        const u0=x0/w,v0=y0/h
        let x=x0,y=y0
        if(absFlow>.02){
          const [cx,cy]=curlAt(u0,v0)
          const wShift=unit*.014*absFlow*(n===0?1.2:n===1?.9:.5)
          x=Math.min(w-1,Math.max(0,Math.round(x0+cx*wShift*.08)))
          y=Math.min(h-1,Math.max(0,Math.round(y0+cy*wShift*.08)))
        }
        const X=x+padL,Y=y+padT,I=Y*W+X,i=y*w+x,j=i*3,J=I*3
        const d=edgeD[I]
        if(d<(n>=3?(organic?.20:.26):(organic?.038:.025)))continue
        const u=x/w,v=y/h
        const sw=org?org.skyWashAt(u,v):0
        const pr=org?org.protrudeAt(u,v):0
        const rb=org?org.ribbonAt(u,v):0
        // 淡薄天空底色与外圈退让区按概率稀疏落笔，形成真正透气的手绘飞白
        if(organic&&d<.58){
          const skipProb=(1-d/.58)*(sw>.3?.28:.34)*(n===0?.40:1)
          if(rnd()<skipProb)continue
        }
        if(organic&&sw>.42&&n>=3&&d<.42)continue
        let kind=''
        for(const {box:[l,t,b,d0],kind:k} of guide)if(u>=l&&u<=b&&v>=t&&v<=d0)kind=k
        const focus=kind==='focus'
        if(n===3&&abstraction>=60&&!focus){
          if(rnd()<Math.min(.84,.36+(abstraction-60)/48))continue
        }
        const err=Math.abs(col[J]-ref[j])+Math.abs(col[J+1]-ref[j+1])+Math.abs(col[J+2]-ref[j+2])
        if(n>=2&&cov[I]>.86&&err<(focus?7:rb>.45?[0,0,16,20,26][n]:[0,0,33,40,52][n]))continue
        const f=unit>r*2+2?field(ref,x,y,w,h,r):{strength:0,coherence:0,angle:0}
        const strength=f.strength,linear=f.coherence>.48
        if(n===2&&abstraction>=82&&!focus&&(strength<26||rnd()<.58))continue
        if(n===1&&abstraction>=84&&cov[I]>.66&&rnd()<.16)continue
        const sky=kind==='sky'||(sw>.35)||(!kind&&v<.32&&strength<14)
        const water=kind==='water'||(!kind&&v>.56&&linear&&Math.abs(f.angle)<.13)
        const snow=kind==='snow'||(ref[j]+ref[j+1]+ref[j+2]>578&&strength<20)
        const tree=kind==='trees'||(!kind&&linear&&Math.abs(f.angle)>1.17&&strength>23)
        if(n>=2&&!focus&&cov[I]>.75&&strength<[0,0,8,14,23][n])continue
        if(n===4&&!focus&&strength<32&&err<94)continue
        const soft=sky||snow
        const flow=(vnoise(u*6,v*6,32,seed+3)-.5)*1.35
        let angle=linear&&strength>9?f.angle:flow
        if(water&&strength<35||sky&&strength<20||snow&&strength<11)angle=flow*.21
        if(tree&&strength<26)angle=Math.PI/2+flow*.25
        if(absFlow>.02){
          const [cx,cy]=curlAt(u,v)
          const curlAng=Math.atan2(cy,cx)
          const diff=Math.atan2(Math.sin(curlAng-angle),Math.cos(curlAng-angle))
          const lock=linear&&strength>20?.12:.36
          angle+=diff*lock*absFlow
        }
        angle+=(rnd()-.5)*(linear&&strength>14?.18:soft?.24:.63)*(1+.22*absFlow)
        const narrow=n>=2&&(linear||focus)
        const edgeShrink=organic&&n===0&&pr>.4&&d<.92?.72:1
        const stretch=1+.35*Math.pow(absFlow,1.1)
        const styleLen=style===1&&n>=3?.86:1
        const length=r*(2.4+2.6*rnd())*(n===0?1.35:sky?1.62:tree?.79:water?1.18:linear?1:.7)*edgeShrink*(sw>.35?1.18:1)*stretch*styleLen
        const width=r*(1.38+.75*rnd())*(n===0?1.49:narrow?.78:soft?1.21:1)*edgeShrink
        const x2=Math.min(w-1,Math.max(0,Math.round(x-Math.sin(angle)*r*.58)))
        const y2=Math.min(h-1,Math.max(0,Math.round(y+Math.cos(angle)*r*.58)))
        const b=3*(y2*w+x2),value=1+(rnd()-.5)*(soft?.047:.10)*(1+.35*absFlow)
        const origin=rnd()>.5?.38:.62
        ctx.sample=j
        ctx.protect=rb>.45
        // 用连续系数 sMix 过渡薄涂淡天与厚涂山体，杜绝任意阈值跳变台阶
        const sMix=organic?Math.max(0,Math.min(1,(sw-.15)/.55)):0
        ctx.skyStroke=sMix>.45
        // 关键防串色：山脊线附近与细窄河道主带取锐利 barrier 颜色而非大半径 blurRaw，避免深蓝天空渗进雪山
        const nearRidge=organic&&org&&org.skyConfidence>.25&&sw<.08&&n<=2&&Math.abs(v-org.skylineAt(u))<.048
        const srcRef=(nearRidge||(organic&&rb>.55&&n<=2))?barrier:ref
        // 退淡天空区混入柔白气韵提亮，彻底消除深蓝天空在暖纸上正片叠底产生的脏蓝边
        const lift=sMix*(.22+(1-d)*.50)
        let [c1r,c1g,c1b]=tone(srcRef[j],srcRef[j+1],srcRef[j+2],value,chroma,abstraction,rnd)
        let [c2r,c2g,c2b]=tone(srcRef[b],srcRef[b+1],srcRef[b+2],value,chroma,abstraction,rnd)
        if(lift>.02){
          c1r+=(244-c1r)*lift;c1g+=(241-c1g)*lift;c1b+=(234-c1b)*lift
          c2r+=(244-c2r)*lift;c2g+=(241-c2g)*lift;c2b+=(234-c2b)*lift
        }
        const alphaScale=1-sMix*(.36-.30*d)
        const thickScaleLocal=(1-sMix)*(sky?.52:1)+sMix*.28
        const dryExtra=abstraction>=80&&n>=1&&n<=2?.14*((abstraction-80)/20):0
        const dryVal=Math.min(.94,L.dry+(1-d)*.38+sMix*.24+dryExtra-(style===1&&n>=3?.06:0))
        stroke(ctx,X-origin*length*Math.cos(angle),Y-origin*length*Math.sin(angle),angle,length,width,
          c1r,c1g,c1b,c2r,c2g,c2b,
          L.alpha*alphaScale,L.thick*thickScaleLocal,dryVal,L.knife&&sMix<.45,rnd)
      }
    }
  }
  ctx.skyStroke=false
  // 细节修补层（L5）：低/中抽象度保留切向短笔锋；高抽象度（>=58）完全关闭以保证大块面画意；style=1 强化细腻修补
  if(abstraction<58){
    const fineScale=Math.min(1.5,Math.max(.65,brushScale))
    const r=Math.max(1.2,unit/600*fineScale),step=Math.max(1,Math.floor(r*(style===1?.72:.84)))
    const errCut=style===1?64:92,strengthFloor=style===1?9:14
    ctx.layer=5
    for(let y=step*2;y<h-step*2;y+=step)for(let x=step*2;x<w-step*2;x+=step){
      const X=x+padL,Y=y+padT,I=Y*W+X,i=y*w+x,j=i*3,J=I*3
      if(edgeD[I]<.49)continue
      const err=Math.abs(col[J]-barrier[j])+Math.abs(col[J+1]-barrier[j+1])+Math.abs(col[J+2]-barrier[j+2])
      if(err<errCut)continue
      const {angle,strength}=field(barrier,x,y,w,h,r)
      if(strength<strengthFloor&&err<(organic&&org&&org.ribbonAt(x/w,y/h)>.45?errCut:130))continue
      const brush=tone(barrier[j],barrier[j+1],barrier[j+2],.96+rnd()*.08,chroma,abstraction,rnd)
      ctx.sample=j
      stroke(ctx,X-r*Math.cos(angle),Y-r*Math.sin(angle),angle,r*3.2,r*2.35,...brush,...brush,.96,.59,.19,false,rnd)
    }
  }
  // 限制退让边缘与淡薄天空区的累积不透明度，确保山尖厚涂明显跳出淡天底色
  for(let Y=0;Y<H;Y++){
    const v=Math.max(0,Math.min(1,(Y-padT+.5)/h))
    for(let X=0;X<W;X++){
      const I=Y*W+X,d=edgeD[I]
      if(d>0&&d<1){
        const sw=org?org.skyWashAt(Math.max(0,Math.min(1,(X-padL+.5)/w)),v):0
        const sMix=organic?Math.max(0,Math.min(1,(sw-.15)/.55)):0
        const skyCap=Math.min(.74,d*(.58+.68*bristles[I])+d*d*.30)
        const terCap=Math.min(1,Math.pow(d,.76)*(.62+.96*bristles[I])+d*d*.36)
        const opacity=organic?(terCap*(1-sMix)+skyCap*sMix):Math.min(1,d*(.57+.97*bristles[I])+d*d*.42)
        cov[I]*=opacity;hgt[I]*=opacity
      }else if(d<=0){
        cov[I]=0;hgt[I]=0
      }
    }
  }
  const extensions=[]
  if(organic&&org&&activeExtend>0){
    const sampleCol=(x0,y0)=>{
      const cx0=Math.min(W-1,Math.max(0,Math.round(x0))),cy0=Math.min(H-1,Math.max(0,Math.round(y0)))
      const k=cy0*W+cx0
      return cov[k]>.20?[col[k*3],col[k*3+1],col[k*3+2]]:null
    }
    const mixPaper=(c0,t,paperRGB=[244,236,220])=>[
      c0[0]+(paperRGB[0]-c0[0])*t,
      c0[1]+(paperRGB[1]-c0[1])*t,
      c0[2]+(paperRGB[2]-c0[2])*t
    ]
    const brushExt=Math.min(1.45,Math.max(.72,brushScale))
    // 1. 左右山脉余脉续画（mountain_ridge）：内侧 5% 采样各高度层真实颜料 + 1–2 层分形衰减山脊 + 密集小尺寸油画笔触铺坡
    for(const m of org.mountainExits||[]){
      const availX=m.side==='left'?padL:padR
      if(availX<6)continue
      const reachFrac=(activeExtend===1?.64:activeExtend===2?.80:activeExtend===3?.90:.94)*(.80+.20*m.strength)
      const reachX=availX*reachFrac
      if(reachX<5)continue
      const edgeX=m.side==='left'?padL:padL+w-1
      const overlapIn=Math.max(6,Math.round(w*.075))
      const startX=edgeX-m.nx*overlapIn
      const topY=padT+m.skyTop*h,botY=padT+m.baseV*h
      const ridgeH=Math.max(12,botY-topY)
      // 按山体纵深采样 6 层真实画作颜色，让雪线、暗岩、松林、草坡精准顺势衔接外延
      const strata=[]
      const fallbackLit=tone(...m.litColor,1,chroma,abstraction)
      const fallbackShd=tone(...m.shadowColor,1,chroma,abstraction)
      const fallbackFoot=tone(...m.footColor,1,chroma,abstraction)
      for(let k=0;k<6;k++){
        const sy=topY+ridgeH*(.08+.84*(k/5))
        strata.push(sampleCol(startX,sy)||(k<2?fallbackLit:k<4?fallbackShd:fallbackFoot))
      }
      const sampleStratum=vf=>{
        const f=Math.max(0,Math.min(1,vf))*5,i0=Math.min(4,f|0),ft=f-i0
        const a=strata[i0],b=strata[i0+1]
        return [a[0]+(b[0]-a[0])*ft,a[1]+(b[1]-a[1])*ft,a[2]+(b[2]-a[2])*ft]
      }
      const farTint=mixPaper(fallbackShd,.58,[220,225,232])
      const mPhase=(rnd()-.5)*6.28,farPhase=(rnd()-.5)*6.28
      const totalSpan=overlapIn+reachX
      const cellStep=Math.max(3.5,unit*.024*Math.min(1.35,brushExt))
      let maxReach=0
      // 远层冷淡远山剪影（extend >= 2）：稳妥沿主山后肩滑落，绝不向上突刺，柔和溶入大气雾气
      if(activeExtend>=2){
        const farSteps=Math.max(10,Math.round(totalSpan/(cellStep*1.3)))
        for(let s=0;s<farSteps;s++){
          const sFrac=s/Math.max(1,farSteps-1)
          const px=startX+m.nx*(sFrac*totalSpan*1.03)
          const tOut=Math.max(0,(px-edgeX)*m.nx/reachX)
          if(tOut>1)continue
          const farLift=Math.max(0,Math.sin(tOut*Math.PI*1.6+.25))*ridgeH*.08*(1-tOut)
          const farTop=topY+ridgeH*.04+ridgeH*.32*Math.pow(tOut,.90)-farLift*.35
          const farBot=botY-ridgeH*.10*tOut
          const localH=Math.max(4,farBot-farTop)
          const rows=Math.max(2,Math.round(localH/(cellStep*1.6)))
          const fadeIn=smoothstep(0,.22,sFrac)
          for(let ry=0;ry<rows;ry++){
            const vf=(ry+.5)/rows
            const py=farTop+vf*localH
            const wid=Math.max(3.5,cellStep*2.0),len=Math.max(6,wid*2.3)
            const ang=Math.atan2(localH*.28,m.nx*reachX*.65)+(rnd()-.5)*.24
            const cA=mixPaper(farTint,.30+.60*tOut,[238,236,228])
            const rOut=tailStroke(ctx,px-m.nx*len*.25,py,ang,len,wid,cA[0],cA[1],cA[2],240,236,224,(.30-.22*tOut)*fadeIn*m.strength,.16,.52+.34*tOut,rnd,.55,false,.56)
            if(rOut>maxReach)maxReach=rOut
          }
        }
      }
      // 主前景山脊：先接稳内侧边界斜率，再以密集、真实尺寸油画笔触铺出雪峰/岩壁/松林余脉
      const ridgeTopAt=tOut=>{
        const dxOut=tOut*reachX
        const slopeMul=m.slope<0?.14:.28
        const slopeFollow=Math.max(-.03*ridgeH,m.slope*(1-tOut)*(1-tOut)*dxOut*slopeMul)
        const undulate=(vnoise(tOut*3.2+mPhase,m.skyTop*5,32,seed+241)-.5)*ridgeH*.16*(1-.45*tOut)+Math.max(0,Math.sin(tOut*Math.PI*2.0+mPhase))*ridgeH*.06*(1-tOut)
        return Math.max(topY-.01*ridgeH,topY+slopeFollow+ridgeH*.68*Math.pow(tOut,.96)+undulate)
      }
      const ridgeBotAt=tOut=>botY-ridgeH*.18*Math.pow(tOut,1.10)+(vnoise(tOut*2.5,m.baseV*4,32,seed+251)-.5)*ridgeH*.05
      const cols=Math.max(12,Math.round(totalSpan/cellStep))
      for(let s=0;s<cols;s++){
        const sFrac=s/Math.max(1,cols-1)
        const px=startX+m.nx*(sFrac*totalSpan)+(rnd()-.5)*cellStep*.4
        const tOut=Math.max(0,(px-edgeX)*m.nx/reachX)
        if(tOut>1)continue
        const fadeIn=smoothstep(0,.20,sFrac)
        const rTop=ridgeTopAt(tOut),rBot=ridgeBotAt(tOut)
        const localH=Math.max(4,rBot-rTop)
        const slopeAng=Math.atan2(ridgeH*.48,m.nx*reachX)
        const rows=Math.max(2,Math.round(localH/cellStep))
        for(let ry=0;ry<rows;ry++){
          const vf=(ry+.2+rnd()*.6)/rows
          const py=rTop+vf*localH
          const baseC=sampleStratum(vf)
          const rockVar=(vnoise(tOut*8+vf*3,vf*7+mPhase,32,seed+263)-.5)*.34
          const cLit=mixPaper([baseC[0]*(1+rockVar*.4),baseC[1]*(1+rockVar*.4),baseC[2]*(1+rockVar*.35)],.10+.72*Math.pow(tOut,1.05))
          const cShd=mixPaper(vf<.42?fallbackShd:fallbackFoot,.14+.72*Math.pow(tOut,1.05))
          const isCrest=vf<.28,isFoot=vf>.74
          const wid=Math.max(2.6,cellStep*(isCrest?1.32:isFoot?1.60:1.50))
          const len=Math.max(5,wid*(isCrest?2.4:isFoot?2.8:2.3))*(.85+.35*rnd())
          const ang=(isFoot?(m.nx>0?0:Math.PI):slopeAng)+(rnd()-.5)*(isCrest?.28:.46)
          const dryVal=Math.min(.92,.24+.58*tOut+(isCrest?.06:0))
          const footSoft=isFoot?1-smoothstep(.74,1,vf)*.35:1
          const alphaVal=(.78-.56*Math.pow(tOut,.92))*fadeIn*(.78+.22*m.strength)*footSoft
          if(tOut>.45&&rnd()<tOut*.40)continue
          const cCrestMix=isCrest?mixPaper(cLit,.22):cShd
          const rM=tailStroke(ctx,px-Math.cos(ang)*len*.25,py-Math.sin(ang)*len*.25,ang,len,wid,
            cLit[0],cLit[1],cLit[2],cCrestMix[0],cCrestMix[1],cCrestMix[2],
            alphaVal,isCrest?.56*(1-.5*tOut):.38*(1-.55*tOut),dryVal,rnd,.56,isCrest,.46)
          if(rM>maxReach)maxReach=rM
        }
      }
      if(maxReach>1)extensions.push({kind:'mountain_ridge',side:m.side,reachPx:Math.round(maxReach/kScale),originUv:[Number((m.side==='left'?0:1).toFixed(4)),Number(((m.skyTop+m.baseV)/2).toFixed(4))]})
    }
    // 2. 蜿蜒河流与公路升级续画（river / road）：底缘河流大幅多弯道 S 摆动，左右侧水域转为柔顺水平湖面余韵
    for(const ex of org.featureExits||[]){
      const sx=Math.min(w-1,Math.max(0,Math.round(ex.u*w))),sy=Math.min(h-1,Math.max(0,Math.round(ex.v*h)))
      const X0=sx+padL,Y0=sy+padT
      const inX=X0-ex.nx*Math.max(4,unit*.022),inY=Y0-ex.ny*Math.max(4,unit*.022)
      const mainC=sampleCol(inX,inY)||sampleCol(X0,Y0)
      if(!mainC)continue
      const exitWid=Math.max(unit*.022,Math.min(unit*.105,ex.widthFrac*(ex.side==='bottom'?w:h)*.84))*Math.min(1.25,Math.max(.85,brushExt))
      const perpX=-Math.sin(ex.angle),perpY=Math.cos(ex.angle)
      const bankA=sampleCol(inX+perpX*exitWid*.9,inY+perpY*exitWid*.9)||mainC
      const bankB=sampleCol(inX-perpX*exitWid*.9,inY-perpY*exitWid*.9)||mainC
      const hiC=[Math.min(255,mainC[0]*1.18+18),Math.min(255,mainC[1]*1.18+18),Math.min(255,mainC[2]*1.20+20)]
      const availX=ex.nx>0?padR:ex.nx<0?padL:Math.min(padL,padR)
      const availY=ex.ny>0?padB:ex.ny<0?padT:Math.min(padT,padB)
      const reachCap=activeExtend>=4?.94:activeExtend===3?.90:.86
      const distToEdge=ex.side==='bottom'?(padT+h-inY):ex.side==='left'?(inX-padL):ex.side==='right'?(padL+w-inX):(inY-padT)
      const outBudget=Math.max(availX*Math.abs(ex.nx),availY*Math.abs(ex.ny))*reachCap*(.86+.14*ex.strength)
      const isSideLake=ex.kind==='river'&&ex.side!=='bottom'
      const maxReach=distToEdge+outBudget*(ex.kind==='river'&&!isSideLake?1.24:1.0)
      if(outBudget<5)continue
      const steps=ex.kind==='river'?(isSideLake?14:activeExtend>=4?34:activeExtend===3?26:activeExtend===2?18:12):14
      const segLen=maxReach/steps
      const curvePhase=(rnd()-.5)*.9,bendSign=rnd()>.5?1:-1
      const curveFreq=ex.kind==='river'?(activeExtend>=3?2.8:1.8):1.1
      const curveAmp=ex.kind==='river'?(isSideLake?.16:activeExtend>=4?.82:activeExtend===3?.72:.52):ex.kind==='road'?.10:.18
      let px=inX,py=inY,curAng=isSideLake?(ex.nx>0?0:Math.PI):ex.angle,reached=0,branchPt=null
      if(isSideLake){
        // 左右宽阔平湖：改用错落水平水纹余韵轻淡溶入纸底，杜绝尖锥刺状突兀延展
        const bandH=Math.max(12,ex.widthFrac*h*.70),nRows=5
        for(let k=0;k<nRows;k++){
          const uk=k/(nRows-1)-.5,bell=Math.exp(-uk*uk*3.2)
          const ry=Y0+uk*bandH,rx=X0-ex.nx*Math.max(6,w*.045)
          const len=(outBudget+Math.abs(X0-rx))*(.50+.42*bell)*(.82+.25*rnd())
          const wid=Math.max(4,unit*.026*(.75+.45*rnd())*brushExt)
          const cR=mixPaper(mainC,.15+.25*(1-bell))
          const rLake=tailStroke(ctx,rx,ry,(ex.nx>0?0:Math.PI)+(rnd()-.5)*.10,len,wid,
            cR[0],cR[1],cR[2],hiC[0],hiC[1],hiC[2],(.55*bell)*ex.strength,.22,.42+.35*rnd(),rnd,.50,false,.50)
          if(rLake>reached)reached=rLake
        }
      }else if(ex.kind==='river'){
        // 底缘蜿蜒河流：使用长步距（len > wid）沿解析 S 弯切线重叠铺设，彻底消除短片横切毛刺
        const outA=Math.atan2(ex.ny,ex.nx)
        const latX=-Math.sin(outA),latY=Math.cos(outA)
        const sign=Math.cos(ex.angle)*latX+Math.sin(ex.angle)*latY>=0?1:-1
        const nHalfWaves=activeExtend>=4?2.6:activeExtend===3?2.1:1.4
        const ampLat=outBudget*(activeExtend>=4?.72:activeExtend===3?.58:.32)*sign
        const totalSteps=activeExtend>=4?16:activeExtend===3?13:activeExtend===2?9:7
        const pts=[]
        for(let s=0;s<=totalSteps;s++){
          const f=s/totalSteps
          const fwd=f*(distToEdge+outBudget*.93)
          const tOut=clamp01((fwd-distToEdge)/Math.max(1,outBudget))
          const sway=tOut<=0?0:ampLat*Math.sin(tOut*Math.PI*nHalfWaves)*Math.pow(tOut,.58)
          pts.push({x:inX+ex.nx*fwd+latX*sway,y:inY+ex.ny*fwd+latY*sway,tOut})
        }
        for(let s=0;s<totalSteps;s++){
          const p0=pts[s],p1=pts[s+1],tOut=p0.tOut
          const segDx=p1.x-p0.x,segDy=p1.y-p0.y
          const segD=Math.max(4,Math.hypot(segDx,segDy))
          const tang=Math.atan2(segDy,segDx)
          const curWid=exitWid*(.88-.72*Math.pow(tOut,.85))
          const strokeLen=Math.max(curWid*1.12,segD*2.30)
          if(activeExtend>=3&&!branchPt&&tOut>=.22&&tOut<=.46)branchPt={x:p0.x,y:p0.y,ang:tang,wid:curWid}
          if(tOut<.52){
            const bankW=curWid*(1.35-.45*tOut),bOff=curWid*.44*(s%2===0?1:-1),bc=s%2===0?bankA:bankB
            const rB=tailStroke(ctx,p0.x-Math.sin(tang)*bOff,p0.y+Math.cos(tang)*bOff,tang,Math.max(bankW*1.2,segD*2.1),bankW,
              bc[0],bc[1],bc[2],mainC[0],mainC[1],mainC[2],(.46-.36*tOut)*ex.strength,.28,.38+.34*tOut,rnd,.42,false,.46)
            if(rB>reached)reached=rB
          }
          const jv=.96+.08*rnd(),cRiver=mixPaper(mainC,.16*Math.pow(tOut,1.15))
          const rM=tailStroke(ctx,p0.x-Math.cos(tang)*segD*.35,p0.y-Math.sin(tang)*segD*.35,tang,strokeLen,Math.max(3.6,curWid),
            cRiver[0]*jv,cRiver[1]*jv,cRiver[2]*jv,hiC[0]*jv,hiC[1]*jv,hiC[2]*jv,
            (.90-.44*Math.pow(tOut,1.05))*(.86+.14*ex.strength),.56*(1-.45*tOut),.14+.46*tOut,rnd,.38,false,.36)
          if(rM>reached)reached=rM
          const hOff=(rnd()-.5)*curWid*.28
          const rH=tailStroke(ctx,p0.x-Math.sin(tang)*hOff,p0.y+Math.cos(tang)*hOff,tang+(rnd()-.5)*.05,strokeLen*.85,Math.max(2.0,curWid*.34),
            hiC[0],hiC[1],hiC[2],mainC[0],mainC[1],mainC[2],(.62-.34*tOut)*ex.strength,.36*(1-.5*tOut),.28+.44*tOut,rnd,.45,false,.36)
          if(rH>reached)reached=rH
        }
        if(branchPt){
          let bx=branchPt.x,by=branchPt.y,bAng=branchPt.ang-sign*.44
          const bSteps=activeExtend>=4?6:5,bSeg=Math.max(6,outBudget*.11)
          for(let s=0;s<bSteps;s++){
            const t=s/Math.max(1,bSteps-1),bw=Math.max(2.4,branchPt.wid*.38*(1-.58*t))
            const rSub=tailStroke(ctx,bx,by,bAng,Math.max(bw*1.6,bSeg*1.8),bw,
              mainC[0],mainC[1],mainC[2],hiC[0],hiC[1],hiC[2],(.56-.40*t)*ex.strength,.28*(1-.5*t),.26+.50*t,rnd,.48,false,.40)
            if(rSub>reached)reached=rSub
            bAng+=sign*.10*(1-t)
            bx+=Math.cos(bAng)*bSeg;by+=Math.sin(bAng)*bSeg
          }
        }
      }else{
      const outA=Math.atan2(ex.ny,ex.nx)
      for(let s=0;s<steps;s++){
        const t=s/Math.max(1,steps-1)
        const distNow=(px-inX)*ex.nx+(py-inY)*ex.ny
        const tOut=clamp01((distNow-distToEdge)/Math.max(1,outBudget))
        const wave=bendSign*curveAmp*(.4+.6*t)
        let nextAng=tOut<=0?ex.angle:outA+wave
        const dotOut=Math.cos(nextAng)*ex.nx+Math.sin(nextAng)*ex.ny
        if(dotOut<.30)nextAng=Math.atan2(Math.sin(nextAng)*.60+Math.sin(outA)*.40,Math.cos(nextAng)*.60+Math.cos(outA)*.40)
        curAng=nextAng
        const curWid=exitWid*(1-.62*Math.pow(tOut,.88))
        const stepDraw=segLen*(1.75+.25*rnd())
        const jv=.95+.10*rnd(),cRiver=mixPaper(mainC,.16*tOut)
        const rMain=tailStroke(ctx,px,py,curAng+(rnd()-.5)*.06,stepDraw*1.25,Math.max(3.0,curWid),
          cRiver[0]*jv,cRiver[1]*jv,cRiver[2]*jv,hiC[0]*jv,hiC[1]*jv,hiC[2]*jv,
          (.88-.42*tOut)*(.84+.16*ex.strength),.52*(1-.45*tOut),.20+.52*tOut,rnd,.54,false,.44)
        if(rMain>reached)reached=rMain
        px+=Math.cos(curAng)*segLen;py+=Math.sin(curAng)*segLen
      }
      }
      if(reached>1)extensions.push({kind:ex.kind==='road'?'road':'river',side:ex.side,reachPx:Math.round(reached/kScale),originUv:[Number(ex.u.toFixed(4)),Number(ex.v.toFixed(4))]})
    }
    // 3. 云海与霞光漫逸（cloud_drift，extend >= 2，仅沿实画左右云带横向柔和漫逸，无矩形硬边）
    for(const cl of org.cloudExits||[]){
      const avail=cl.side==='left'?padL:padR
      if(avail<6)continue
      const edgeX=cl.side==='left'?padL:padL+w-1
      const inX=edgeX-cl.nx*Math.max(6,Math.round(w*.055))
      const inY=padT+Math.min(h-1,Math.max(0,Math.round(cl.v*h)))
      const cBase=mixPaper(tone(...cl.color,1.02,chroma,abstraction),.38,[246,240,229])
      const reach=avail*(activeExtend>=4?.84:activeExtend===3?.72:.60)*(.78+.22*cl.strength)+Math.abs(edgeX-inX)
      const bandWid=Math.max(10,cl.widthFrac*h*.52)
      const nWisps=activeExtend>=3?9:6
      let maxReach=0
      for(let k=0;k<nWisps;k++){
        const uK=nWisps>1?k/(nWisps-1)-.5:0
        const bell=Math.exp(-uK*uK*4.5)
        const wy=inY+uK*bandWid,wx=inX-cl.nx*(rnd()*unit*.025)
        const baseAng=(cl.nx>0?0:Math.PI)+(rnd()-.5)*.16
        const len=reach*(.45+.52*bell)*(.80+.28*rnd()),wid=Math.max(3,unit*.032*(.6+.5*rnd())*brushExt)
        const rC=tailStroke(ctx,wx,wy,baseAng,len,wid,cBase[0],cBase[1],cBase[2],246,240,229,(.32*bell)*cl.strength,.14,.58+.26*rnd(),rnd,.52,false,.56)
        if(rC>maxReach)maxReach=rC
      }
      if(maxReach>1)extensions.push({kind:'cloud_drift',side:cl.side,reachPx:Math.round(maxReach/kScale),originUv:[Number(cl.u.toFixed(4)),Number(cl.v.toFixed(4))]})
    }
    // 4. 前景树冠/草滩散笔（foliage_wash，extend >= 2）
    for(const fo of org.foliageExits||[]){
      const avail=fo.side==='left'?padL:fo.side==='right'?padR:padB
      if(avail<6)continue
      const sx=Math.min(w-1,Math.max(0,Math.round(fo.u*w))),sy=Math.min(h-1,Math.max(0,Math.round(fo.v*h)))
      const inX=sx+padL-fo.nx*Math.max(4,unit*.025),inY=sy+padT-fo.ny*Math.max(4,unit*.025)
      const fBase=sampleCol(inX,inY)||tone(...fo.color,1,chroma,abstraction)
      const fPaper=mixPaper(fBase,.32)
      const span=Math.max(8,fo.widthFrac*(fo.side==='bottom'?w:h)*.82)
      const reach=avail*(activeExtend>=4?.82:activeExtend===3?.72:.58)
      const nDabs=activeExtend>=3?20:12
      let maxReach=0
      for(let k=0;k<nDabs;k++){
        const along=(rnd()-.5)*span,dist=Math.pow(rnd(),1.4)*reach*.56
        const ox=fo.side==='bottom'?along:fo.nx*dist,oy=fo.side==='bottom'?fo.ny*dist:along
        const ang=fo.angle+(rnd()-.5)*.85
        const len=Math.max(4,unit*.032*(.5+.7*rnd())*(1-.35*(dist/Math.max(1,reach))))
        const wid=Math.max(2,unit*.014*(.65+.65*rnd())*brushExt)
        const j=.90+.20*rnd()
        const rF=tailStroke(ctx,inX+ox,inY+oy,ang,len,wid,fBase[0]*j,fBase[1]*j,fBase[2]*j,fPaper[0],fPaper[1],fPaper[2],
          (.68-.34*(dist/Math.max(1,reach)))*fo.strength,.40,.46+.36*rnd(),rnd,.76,false,.44)
        if(rF>maxReach)maxReach=rF
      }
      if(maxReach>1)extensions.push({kind:'foliage_wash',side:fo.side,reachPx:Math.round(maxReach/kScale),originUv:[Number(fo.u.toFixed(4)),Number(fo.v.toFixed(4))]})
    }
  }
  return {col,cov,hgt,seed,W,H,pad:{left:padL,right:padR,top:padT,bottom:padB},extensions}
}
async function multiplyLayer(cov,hgt,paint,w,h,organic=true,impasto=60){
  const reliefGain=.45+1.20*(impasto/100)
  const shMin=Math.max(.56,1-.30*reliefGain),shMax=Math.min(1.44,1+.28*reliefGain)
  const sm=new Float32Array(w*h)
  for(let y=0;y<h;y++){
    for(let x=0;x<w;x++){
      let s=0,n=0
      for(let dy=-1;dy<=1;dy++){
        const yy=y+dy
        if(yy<0||yy>=h)continue
        for(let dx=-1;dx<=1;dx++){
          const xx=x+dx
          if(xx<0||xx>=w)continue
          s+=hgt[yy*w+xx];n++
        }
      }
      sm[y*w+x]=s/n
    }
  }
  const coverage=Buffer.alloc(w*h)
  for(let i=0;i<coverage.length;i++)coverage[i]=Math.round(cov[i]*255)
  const rimB=await blurRaw(coverage,w,h,1.6,1)
  const mul=Buffer.alloc(w*h*3)
  for(let i=0;i<w*h;i++){
    const c=cov[i]
    if(c<.003){mul[3*i]=mul[3*i+1]=mul[3*i+2]=255;continue}
    const x=i%w,y=(i-x)/w
    const gx=sm[x<w-1?i+1:i]-sm[x>0?i-1:i],gy=sm[y<h-1?i+w:i]-sm[y>0?i-w:i]
    const lum=(paint[3*i]*.2126+paint[3*i+1]*.7152+paint[3*i+2]*.0722)/255
    const shMinLocal=shMin+(.87-shMin)*smoothstep(.65,.96,lum)
    let sh=1+1.25*reliefGain*(gx+gy)*.71
    sh=(sh<shMinLocal?shMinLocal:sh>shMax?shMax:sh)*(1-Math.max(0,c-rimB[i]/255)*.55)
    for(let ch=0;ch<3;ch++){
      const v=255*(1-c)+c*paint[3*i+ch]*sh
      mul[3*i+ch]=v<0?0:v>255?255:v
    }
  }
  const pre=Buffer.alloc(w*h*3)
  for(let i=0;i<w*h;i++){const c=cov[i];for(let ch=0;ch<3;ch++)pre[3*i+ch]=paint[3*i+ch]*c}
  const sigma=Math.max(1,organic?Math.min(w,h)*.0042:w*.008)
  const haloWeight=organic?.11:.20
  const preB=await blurRaw(pre,w,h,sigma),covH=await blurRaw(coverage,w,h,sigma,1)
  for(let i=0;i<w*h;i++){
    const a=covH[i]/255
    for(let ch=0;ch<3;ch++){
      const halo=255*(1-haloWeight*a)+haloWeight*preB[3*i+ch]
      mul[3*i+ch]=Math.min(255,Math.round(mul[3*i+ch]*halo/255))
    }
  }
  return mul
}
// 亚麻油画布底层：暖亚麻底色 + 经纬亚麻粗细条纹（slub bands）+ 手刷底料笔痕 + 边缘做旧包浆
function paperBase(cardWidth,cardHeight,edge=1280){
  const scale=Math.min(1,edge/Math.max(cardWidth,cardHeight))
  const width=Math.max(1,Math.round(cardWidth*scale)),height=Math.max(1,Math.round(cardHeight*scale))
  const data=Buffer.alloc(width*height*3)
  for(let y=0;y<height;y++){
    const ny=(y+.5)/height
    const weftSlub=(vnoise(1.7,ny*42,64,SEED+27)-.5)*5.2+(vnoise(3.1,ny*120,128,SEED+29)-.5)*2.6
    for(let x=0;x<width;x++){
      const nx=(x+.5)/width
      const distance=Math.min(nx,ny,1-nx,1-ny)
      const rim=Math.max(0,1-distance/.14)
      const age=rim*rim*(3-2*rim)*(.52+.60*vnoise(nx*14,ny*14,64,SEED+4))
      // 柔和的画布纵向与横向亚麻纱线条纹（自然粗细起伏，非呆板机械格子）
      const warpSlub=(vnoise(nx*48,ny*1.8,64,SEED+21)-.5)*6.2+(vnoise(nx*138,ny*4.5,128,SEED+23)-.5)*2.8
      const gessoSweep=(vnoise(nx*9.5,ny*3.2,32,SEED+33)-.5)*6.8+(vnoise(nx*24,ny*7.5,64,SEED+35)-.5)*3.4
      const cloud=(vnoise(nx*11,ny*11,64,SEED)-.5)*9.5+(vnoise(nx*32,ny*32,128,SEED+1)-.5)*4.5
      const wash=(vnoise(nx*3.6,ny*3.1,32,SEED+13)-.35)*5.2
      const stripe=warpSlub+weftSlub*.85+gessoSweep*.65
      const i=(y*width+x)*3
      for(let ch=0;ch<3;ch++){
        // 条纹与底料微暗处略偏暖亚麻褐，亮处偏象牙白，强化画布立体感
        const toneBias=ch===0?.92:ch===1?1.0:1.12
        const v=PAPER[ch]+cloud*.52+stripe*toneBias*.68-age*PAPER_AGE[ch]*.86-ch*wash*.58
        data[i+ch]=v<0?0:v>255?255:Math.round(v)
      }
    }
  }
  return {data,raw:{width,height,channels:3}}
}
// 真实亚麻经纬交织微肌理（按成品宽度自适应织距，兼顾预览与 1:1 大图观感）
function grainTile(size,cardWidth=2400){
  const target=Math.max(4,Math.round(cardWidth/380))
  let pitch=4
  while(pitch*2<=Math.min(32,size/4)&&pitch*2<=target)pitch*=2
  const cells=Math.max(2,Math.round(size/pitch))
  const buf=Buffer.alloc(size*size*3)
  for(let y=0;y<size;y++){
    const cy=Math.floor(y/pitch),ty=(y%pitch)/pitch
    const wy=Math.sin(ty*Math.PI)
    const slubY=vnoise(1.3,cy/2.5,cells,SEED+43)
    for(let x=0;x<size;x++){
      const cx=Math.floor(x/pitch),tx=(x%pitch)/pitch
      const wx=Math.sin(tx*Math.PI)
      const slubX=vnoise(cx/2.5,2.7,cells,SEED+41)
      // 经纬一压一挑交织起伏 + 纱线节结 + 细麻齿颗粒
      const odd=(cx+cy)&1
      const weave=odd?(wx*.72+wy*.28):(wy*.72+wx*.28)
      const slub=Math.abs(slubX-.5)*.6+Math.abs(slubY-.5)*.5
      const fine=vnoise(x/2,y/2,Math.max(1,size/2),SEED+7)*.55+hash2(x+SEED,y)*.45
      const k=1-(.046*(1-weave)+.028*slub+.014*fine)
      const i=(y*size+x)*3
      buf[i]=Math.round(255*k)
      buf[i+1]=Math.round(255*k*.995)
      buf[i+2]=Math.round(255*k*.984)
    }
  }
  return buf
}
function titleLines(ctx,title,width){
  if(!title)return []
  if(ctx.measureText(title).width<=width)return [title]
  const words=title.split(/\s+/)
  const parts=words.length>1?words:Array.from(title)
  const separator=words.length>1?' ':''
  let lines=[title],longest=ctx.measureText(title).width
  for(let split=1;split<parts.length;split++){
    const left=parts.slice(0,split).join(separator),right=parts.slice(split).join(separator)
    if(words.length>=4&&(split===1||split===parts.length-1))continue
    const lineWidth=Math.max(ctx.measureText(left).width,ctx.measureText(right).width)
    const penalty=/\b(a|the|of|and|in|at|from|to|between|under|one)$/i.test(left)?.22:0
    const score=lineWidth*(1+penalty+(/^of /i.test(right)?.14:0)-(/[,.;]$/.test(left)?.13:0))
    if(score<longest){lines=[left,right];longest=score}
  }
  return lines
}

function textBlock(rect,info,layout,labels){
  const {width,height}=rect
  const canvas=createCanvas(width,height),ctx=canvas.getContext('2d')
  ctx.textBaseline='alphabetic'
  const paired=layout==='side-by-side',captionWidth=width*(paired?1:.564)
  const font=(size,italic)=>{ctx.font=fontSpec((italic?'italic ':'')+size+'px FFSerif, FFSans')}
  const lines=[],swatches=[]
  let y=0
  function compose(kind,text,size,italic,gap){
    if(!text)return
    const max=captionWidth*.984
    font(size,italic)
    const rows=kind==='note'&&/[\r\n]/.test(text)
      ?text.split(/\r\n?|\n/).flatMap(line=>line?titleLines(ctx,line,max):[''])
      :titleLines(ctx,text,max)
    const longest=Math.max(...rows.map(line=>ctx.measureText(line).width))
    size*=Math.min(1,max/Math.max(1,longest))
    font(size,italic)
    for(const [i,line] of rows.entries()){
      const m=ctx.measureText(line)
      if(!line){y+=size;continue}
      if(lines.length)y+=i===0?gap:Math.max(.26*size,2)
      const baseline=y+m.actualBoundingBoxAscent
      const bottom=baseline+m.actualBoundingBoxDescent
      lines.push({kind,text:line,size,italic,x:m.actualBoundingBoxLeft+1,top:y,bottom,baseline})
      y=bottom
    }
  }
  compose('title',info.title,captionWidth*(paired?.109:.097),false,0)
  compose('note',info.notes,captionWidth*(paired?.052:.045),true,captionWidth*.043)
  compose('details',[info.location,info.date].filter(Boolean).join('   ·   '),captionWidth*.034,false,captionWidth*.033)
  const paletteWidth=paired?width:width*(labels?.41:.362)
  const square=paletteWidth*(paired?.148:labels?.195:.192)
  const paletteH=labels?paletteWidth*(paired?.377:.419):square
  const groupGap=paired&&y?width*.082:0
  const total=paired?y+groupGap+paletteH:Math.max(paletteH,y)
  const scale=Math.min(1,(height-2)/Math.max(1,total))
  const offY=(height-total*scale)/2
  const scaleX=paired?0:1
  const textStart=offY+(paired?0:(total-y)*scale/2)
  for(const row of lines){
    ctx.save()
    ctx.translate(0,textStart);ctx.scale(scale,scale)
    font(row.size,row.italic)
    ctx.fillStyle=row.kind==='title'?INK:MUTED
    ctx.fillText(row.text,row.x,row.baseline)
    ctx.restore()
    for(const k of ['top','bottom','baseline'])row[k]=row[k]*scale+textStart
    row.size*=scale
    row.x*=scale
  }
  const paletteY=offY+(paired?y+groupGap:(total-paletteH)/2)*scale
  const paletteX=(width-paletteWidth*scale)*scaleX
  ctx.save();ctx.translate(paletteX,paletteY);ctx.scale(scale,scale)
  const write=(str,x,y,size,max,mono=false)=>{
    ctx.font=fontSpec(size+'px '+(mono?'FFMono':'FFSerif')+', FFSans')
    ctx.fillStyle=MUTED;ctx.fillText(str,x,y,max)
  }
  if(labels)write('COLOR NOTES',0,paletteWidth*.06,paletteWidth*.035,paletteWidth,true)
  const top=labels?paletteWidth*.112:0
  for(const [i,c] of info.palette.entries()){
    const x=i*(paletteWidth-square)/3
    ctx.fillStyle=c.hex
    ctx.fillRect(x,top,square,square)
    swatches.push({x:rect.x+paletteX+x*scale,y:rect.y+paletteY+top*scale,side:square*scale})
    if(labels){
      write(c.name,x,top+square+paletteWidth*.057,paletteWidth*.037,square)
      write(c.hex,x,top+square+paletteWidth*.111,paletteWidth*.031,square,true)
    }
  }
  ctx.restore()
  return {png:canvas.toBuffer('image/png'),typesetting:{lines,swatches,labels}}
}
export async function renderArt(images,o,dir,stem,temp,signal,proof=false){
  const start=performance.now(),a=images[0],l=artLayout(a,o),warnings=[...l.warnings]
  await fs.mkdir(dir,{recursive:true})
  const work=await fs.mkdtemp(path.join(temp,'art-'))
  const output=path.join(dir,stem+'__art.jpg')
  try{
    const meta=await sharp(a.path,{limitInputPixels:false}).metadata()
    const keep=!!o.preserveIcc&&meta.icc?.length>=128&&meta.icc.toString('ascii',16,20)==='RGB '
    let icc='srgb'
    if(keep){icc=path.join(work,'source.icc');await fs.writeFile(icc,meta.icc)}
    const toWorking=async(buf,info)=>keep?sharp(buf,{raw:info}).withIccProfile(icc,{attach:false}).raw({depth:'uchar'}).toBuffer():buf
    // 照片：像素原样直通，只有触及上限才缩放
    let photo=sharp(a.path,{limitInputPixels:false,ignoreIcc:keep}).rotate()
    if(l.photo.width!==a.width||l.photo.height!==a.height)photo=photo.resize(l.photo.width,l.photo.height,{fit:'fill',kernel:'lanczos3'})
    const photoRaw=await photo.removeAlpha().toColourspace('srgb').raw({depth:'uchar'}).toBuffer()
    const crop=proof?(await detectSubject(a.path)).subject:await resolveCrop(a.path,a.width,a.height,l.photo,photoRaw)
    signal?.throwIfAborted()
    // 裁出胶片实际景物后等比放入预留区，在最终像素网格上直接落笔。
    const slot=l.painting
    const fitted=crop?fitSize(crop.width,crop.height,slot.width,slot.height):slot
    const w=Math.max(1,Math.round(fitted.width)),h=Math.max(1,Math.round(fitted.height))
    const painting={x:slot.x+Math.floor((slot.width-w)/2),y:slot.y+Math.floor((slot.height-h)/2),width:w,height:h}
    let paintSrc=sharp(a.path,{limitInputPixels:false})
    if(crop){
      // autoOrient 在 extract 之前执行，且不改变取景区的 ICC 转换链。
      paintSrc=paintSrc.autoOrient().extract(crop)
    }else paintSrc=paintSrc.autoOrient()
    // Interactive proofs use the same brushes on a 256px max-edge working grid.
    const recipe=resolveArtRecipe(o)
    const k=proof?Math.min(1,256/Math.max(w,h)):1
    const pw=Math.max(1,Math.round(w*k)),ph=Math.max(1,Math.round(h*k))
    const src=await paintSrc.resize(pw,ph,{fit:'fill'}).removeAlpha().toColourspace('srgb').raw({depth:'uchar'}).toBuffer()
    const edgeMode=o.artEdge==='vignette'?'vignette':'organic'
    const gapT=painting.y-(l.photo.y+l.photo.height),gapL=painting.x
    const gapR=l.layout==='side-by-side'?l.text.x-(painting.x+painting.width):l.width-(painting.x+painting.width)
    const gapB=l.layout==='stacked'?l.text.y-(painting.y+painting.height):l.height-(painting.y+painting.height)
    const padCfg=[
      [0,0,0],[.08,.08,.45],[.16,.14,.65],[.24,.20,.78],[.32,.26,.86]
    ][recipe.extend]
    const [fx,fy,safeCap]=padCfg
    const maxPadX=fx>0?Math.max(6,Math.round(w*fx)):0,maxPadY=fy>0?Math.max(6,Math.round(h*fy)):0
    const bleedPad=edgeMode==='organic'&&recipe.extend>0?{
      left:Math.max(0,Math.min(maxPadX,Math.floor(gapL*safeCap))),
      right:Math.max(0,Math.min(maxPadX,Math.floor(gapR*safeCap))),
      top:Math.max(0,Math.min(maxPadY,Math.floor(gapT*Math.min(safeCap,.84)))),
      bottom:Math.max(0,Math.min(maxPadY,Math.floor(gapB*safeCap)))
    }:{left:0,right:0,top:0,bottom:0}
    signal?.throwIfAborted()
    const inset=Object.fromEntries(Object.entries(bleedPad).map(([name,value])=>[name,Math.round(value*k)]))
    const {col,cov,hgt,seed,W,H,extensions}=await paintOil(src,pw,ph,o.artGuide,edgeMode,inset,signal,recipe,k)
    const pad=bleedPad
    signal?.throwIfAborted()
    let paint=Buffer.alloc(W*H*3)
    for(let i=0;i<paint.length;i++)paint[i]=col[i]<0?0:col[i]>255?255:Math.round(col[i])
    paint=await toWorking(paint,{width:W,height:H,channels:3})
    let mul=await multiplyLayer(cov,hgt,paint,W,H,edgeMode==='organic',recipe.impasto)
    // 纸底：低频色斑放大成底色，再叠细颗粒
    signal?.throwIfAborted()
    const outW=w+pad.left+pad.right,outH=h+pad.top+pad.bottom
    if(k<1)mul=await sharp(mul,{raw:{width:W,height:H,channels:3}}).resize(outW,outH,{fit:'fill'}).raw().toBuffer()
    const paper=paperBase(l.width,l.height,proof?320:1280)
    let bg=sharp(paper.data,{raw:paper.raw})
    bg=sharp(await bg.withIccProfile(icc).png().toBuffer(),{ignoreIcc:keep})
    const grainSize=Math.min(proof?128:512,2**Math.floor(Math.log2(Math.min(l.width,l.height))))
    const grain=await toWorking(grainTile(grainSize,l.width),{width:grainSize,height:grainSize,channels:3})
    const info={title:o.workTitle??captionFor(a,o),location:o.artLocation||'',date:o.artDate??a.exif?.dateTimeOriginal?.slice(0,10)??'',notes:o.artNotes||'',palette:await paletteOf(a.path,crop,o.artAccent)}
    const {png:textPng,typesetting}=textBlock(l.text,info,l.layout,!!o.artColorLabels)
    const solid=async(width,height,color)=>{
      const buf=Buffer.alloc(width*height*3)
      for(let i=0;i<buf.length;i+=3){buf[i]=color[0];buf[i+1]=color[1];buf[i+2]=color[2]}
      return toWorking(buf,{width,height,channels:3})
    }
    const raw=(width,height)=>({width,height,channels:3})
    const photoWidth=l.photo.width
    const innerWeight=Math.max(1,Math.round(photoWidth*.00065)),innerGap=Math.max(1,Math.round(photoWidth*.002))
    const frame=[]
    for(const [gap,weight,color] of (crop?[]:[[innerGap,innerWeight,[168,150,128]]])){
      const extra=gap+weight
      if(extra>Math.min(l.photo.x,l.photo.y))continue
      const x=l.photo.x-extra,y=l.photo.y-extra
      const width=photoWidth+2*extra,height=l.photo.height+2*extra
      const horizontal=await solid(width,weight,color),vertical=await solid(weight,height,color)
      frame.push(
        {input:horizontal,raw:raw(width,weight),left:x,top:y},
        {input:horizontal,raw:raw(width,weight),left:x,top:y+height-weight},
        {input:vertical,raw:raw(weight,height),left:x,top:y},
        {input:vertical,raw:raw(weight,height),left:x+width-weight,top:y}
      )
    }
    const layers=[
      {input:grain,raw:raw(grainSize,grainSize),tile:true,blend:'multiply'},
      {input:mul,raw:raw(outW,outH),left:painting.x-pad.left,top:painting.y-pad.top,blend:'multiply'},
      {input:photoRaw,raw:raw(l.photo.width,l.photo.height),left:l.photo.x,top:l.photo.y},
      ...frame,
      {input:keep?await sharp(textPng).withIccProfile(icc,{attach:false}).png().toBuffer():textPng,left:l.text.x,top:l.text.y}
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
    return {path:output,width:l.width,height:l.height,photoScale:l.scale,scaleApplied:l.scale,photoRects:[l.photo],cardRect:null,
      style:'art',quality,overlayMode:'canvas',labels:[info.title,info.location,info.date,info.notes].filter(Boolean),
      logoRect:null,sequenceFrames:[],warnings,bytes:(await fs.stat(output)).size,elapsedMs:Math.round(performance.now()-start),
      art:{impl:ART_IMPL,style:recipe.style,extend:recipe.extend,recipe,extensions,edge:edgeMode,bleed:pad,title:info.title,location:info.location,date:info.date,notes:info.notes,palette:info.palette,
        layout:l.layout,painting,slot,seed,guide:o.artGuide,typesetting,text:l.text,workSize:[pw,ph],subject:crop}}
  }finally{await fs.rm(work,{force:true,recursive:true,maxRetries:5,retryDelay:120})}
}
