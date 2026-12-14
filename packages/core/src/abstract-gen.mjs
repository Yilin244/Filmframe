// 独立离线抽象画引擎（abstract-1.0）：共享原图 OKLab/结构分析底座 + 4 大原创去同质化印刷/画册流派
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {createCanvas} from '@napi-rs/canvas'
import * as themeMod from './theme.mjs'
const fontSpec=themeMod.fontSpec||(spec=>spec)
import {detectSubject} from './art.mjs'
import {paletteOf} from './palette.mjs'
import {resolveAbstractRecipe} from './document/abstract-presets.mjs'

export const ABSTRACT_IMPL='abstract-1.0'

const LINEAR=Array.from({length:256},(_,n)=>n<=10?n/3294.6:((n/255+.055)/1.055)**2.4)
const clamp01=v=>v<0?0:v>1?1:v
const clamp=(v,lo,hi)=>v<lo?lo:v>hi?hi:v
const smoothstep=(e0,e1,x)=>{const d=e1-e0,t=clamp01(Math.abs(d)<1e-6?(x>=e1?1:0):(x-e0)/d);return t*t*(3-2*t)}
const toSrgbByte=c=>{
  const v=clamp01(c)
  const s=v<=0.0031308?12.92*v:1.055*Math.pow(v,1/2.4)-0.055
  return Math.max(0,Math.min(255,Math.round(s*255)))
}

function rgbToOklab(R,G,B){
  const r=LINEAR[R],g=LINEAR[G],b=LINEAR[B]
  const l=Math.cbrt(0.4122214708*r+0.5363325363*g+0.0514459929*b)
  const m=Math.cbrt(0.2119034982*r+0.6806995451*g+0.1073969566*b)
  const s=Math.cbrt(0.0883024619*r+0.2817188376*g+0.6299787005*b)
  return [
    0.2104542553*l+0.7936177850*m-0.0040720468*s,
    1.9779984951*l-2.4285922050*m+0.4505937099*s,
    0.0259040371*l+0.7827717662*m-0.8086757660*s
  ]
}

function oklabToLinearRaw(L,a,b){
  const l_=L+0.3963377774*a+0.2158037573*b
  const m_=L-0.1055613458*a-0.0638541728*b
  const s_=L-0.0894841775*a-1.2914855480*b
  const l=l_*l_*l_,m=m_*m_*m_,s=s_*s_*s_
  return [
    4.0767416621*l-3.3077115913*m+0.2309699292*s,
    -1.2684380046*l+2.6097574011*m-0.3413193965*s,
    -0.0041960863*l-0.7034186147*m+1.7076147010*s
  ]
}

function oklabToRgb(L,a,b){
  const lc=clamp01(L)
  let [r,g,bl]=oklabToLinearRaw(lc,a,b)
  if(r<0||g<0||bl<0||r>1||g>1||bl>1){
    let lo=0,hi=1
    for(let it=0;it<10;it++){
      const mid=(lo+hi)*.5
      const [tr,tg,tb]=oklabToLinearRaw(lc,a*mid,b*mid)
      if(tr>=0&&tg>=0&&tb>=0&&tr<=1&&tg<=1&&tb<=1)lo=mid
      else hi=mid
    }
    ;[r,g,bl]=oklabToLinearRaw(lc,a*lo,b*lo)
  }
  return [toSrgbByte(r),toSrgbByte(g),toSrgbByte(bl)]
}

const rgbToHex=([r,g,b])=>'#'+Buffer.from([r,g,b]).toString('hex').toUpperCase()
const hexToRgb=hex=>{const s=hex.replace('#','');return [parseInt(s.slice(0,2),16),parseInt(s.slice(2,4),16),parseInt(s.slice(4,6),16)]}
const oklabDist=(p,q)=>Math.hypot(0.82*(p[0]-q[0]),p[1]-q[1],p[2]-q[2])
const rgbRgba=(rgb,alpha=1)=>`rgba(${rgb[0]},${rgb[1]},${rgb[2]},${clamp01(alpha).toFixed(4)})`

function colorName([r,g,b],light){
  const diff=Math.max(r,g,b)-Math.min(r,g,b)
  const tone=light<.36?'Deep':light<.55?'Dark':light<.72?'Soft':'Pale'
  const hue=diff<13?'Grey':r>=g&&r>=b?b>g?'Rose':g-b>diff*.64?'Gold':light<.54?'Umber':'Ochre':
    g>=r&&g>=b?b>r?'Teal':'Olive':r>g?'Violet':g-r>diff*.62?'Cyan':'Blue'
  return tone+' '+hue
}

// 矿物颜料锚点（石青、赭石、松烟、胡粉、朱磦、石绿）
const MINERAL_ANCHORS=[
  {name:'azurite',lab:[0.44,-0.04,-0.11]},
  {name:'ochre',lab:[0.64,0.04,0.10]},
  {name:'pine_ink',lab:[0.23,-0.008,-0.018]},
  {name:'shell_white',lab:[0.90,0.003,0.014]},
  {name:'cinnabar',lab:[0.54,0.12,0.065]},
  {name:'celadon',lab:[0.62,-0.055,0.025]}
]

function harmonizeLab([L,a,b],mode){
  if(mode==='muted'){
    const L2=clamp(0.24+(L-0.16)*0.72,0.18,0.88)
    return [L2,a*0.52+0.003,b*0.52+0.007]
  }
  if(mode==='mineral'){
    const C=Math.hypot(a,b)
    if(C<0.022){
      const target=L<0.46?MINERAL_ANCHORS[2].lab:MINERAL_ANCHORS[3].lab
      return [clamp(L*0.76+target[0]*0.24,0.16,0.92),a*0.55+target[1]*0.45,b*0.55+target[2]*0.45]
    }
    let best=MINERAL_ANCHORS[0],bestD=1e9
    for(const m of MINERAL_ANCHORS){
      if(m.name==='pine_ink'||m.name==='shell_white')continue
      const d=Math.hypot((L-m.lab[0])*0.45,a-m.lab[1],b-m.lab[2])
      if(d<bestD){bestD=d;best=m}
    }
    const w=0.38
    return [clamp(L*(1-w*0.55)+best.lab[0]*(w*0.55),0.18,0.90),a*(1-w)+best.lab[1]*w,b*(1-w)+best.lab[2]*w]
  }
  // faithful: 微幅提纯，去暗灰滞重
  return [clamp(L,0.12,0.94),a*1.07,b*1.07]
}

function rng(seed){
  let s=seed>>>0
  return()=>{s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}
}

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

function kuwaharaPass(buf,w,h,kr=4,power=3.6){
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

function blur2D(src,w,h,radius){
  const r=Math.max(1,radius|0),tmp=new Float32Array(w*h),out=new Float32Array(w*h)
  for(let y=0;y<h;y++){
    const row=y*w;let s=0,c=0
    for(let x=0;x<=Math.min(w-1,r);x++){s+=src[row+x];c++}
    for(let x=0;x<w;x++){tmp[row+x]=s/c;if(x+r+1<w){s+=src[row+x+r+1];c++}if(x-r>=0){s-=src[row+x-r];c--}}
  }
  for(let x=0;x<w;x++){
    let s=0,c=0
    for(let y=0;y<=Math.min(h-1,r);y++){s+=tmp[y*w+x];c++}
    for(let y=0;y<h;y++){out[y*w+x]=s/c;if(y+r+1<h){s+=tmp[(y+r+1)*w+x];c++}if(y-r>=0){s-=tmp[(y-r)*w+x];c--}}
  }
  return out
}

function simplifyDP(pts,eps){
  if(pts.length<=2)return pts
  let maxD=0,idx=0
  const [ax,ay]=pts[0],[bx,by]=pts[pts.length-1],dx=bx-ax,dy=by-ay,len2=dx*dx+dy*dy
  for(let i=1;i<pts.length-1;i++){
    const [px,py]=pts[i]
    const d=len2<1e-9?Math.hypot(px-ax,py-ay):Math.abs(dy*px-dx*py+bx*ay-by*ax)/Math.sqrt(len2)
    if(d>maxD){maxD=d;idx=i}
  }
  if(maxD>eps){
    const left=simplifyDP(pts.slice(0,idx+1),eps)
    const right=simplifyDP(pts.slice(idx),eps)
    return [...left.slice(0,-1),...right]
  }
  return [pts[0],pts[pts.length-1]]
}

// Marching Squares 等值线追踪与线段串接（支持闭合环与开放等高线）
function marchingSquares(field,w,h,threshold){
  const segs=[]
  const interp=(v1,v2)=>Math.abs(v2-v1)<1e-6?0.5:clamp01((threshold-v1)/(v2-v1))
  const edgePt=(x,y,edge,v0,v1,v2,v3)=>{
    if(edge===0)return [x+interp(v0,v1),y]
    if(edge===1)return [x+1,y+interp(v1,v2)]
    if(edge===2)return [x+interp(v3,v2),y+1]
    return [x,y+interp(v0,v3)]
  }
  const TABLE=[
    [],[[3,2]],[[2,1]],[[3,1]],[[0,1]],[[3,0],[1,2]],[[0,2]],[[3,0]],
    [[3,0]],[[0,2]],[[0,1],[3,2]],[[0,1]],[[3,1]],[[2,1]],[[3,2]],[]
  ]
  for(let y=0;y<h-1;y++){
    for(let x=0;x<w-1;x++){
      const v0=field[y*w+x],v1=field[y*w+x+1],v2=field[(y+1)*w+x+1],v3=field[(y+1)*w+x]
      const c=(v0>=threshold?8:0)|(v1>=threshold?4:0)|(v2>=threshold?2:0)|(v3>=threshold?1:0)
      if(c===0||c===15)continue
      let pairs=TABLE[c]
      if(c===5||c===10){
        const avg=(v0+v1+v2+v3)*.25
        if((c===5&&avg<threshold)||(c===10&&avg>=threshold))pairs=c===5?[[3,2],[0,1]]:[[3,0],[2,1]]
      }
      for(const [eA,eB] of pairs)segs.push([edgePt(x,y,eA,v0,v1,v2,v3),edgePt(x,y,eB,v0,v1,v2,v3)])
    }
  }
  const keyOf=([px,py])=>Math.round(px*1000)+','+Math.round(py*1000)
  const adj=new Map()
  for(let i=0;i<segs.length;i++){
    const k0=keyOf(segs[i][0]),k1=keyOf(segs[i][1])
    if(!adj.has(k0))adj.set(k0,[])
    if(!adj.has(k1))adj.set(k1,[])
    adj.get(k0).push([i,1,k1])
    adj.get(k1).push([i,0,k0])
  }
  const used=new Uint8Array(segs.length),polylines=[]
  for(let i=0;i<segs.length;i++){
    if(used[i])continue
    used[i]=1
    const chain=[segs[i][0],segs[i][1]]
    const extend=(atEnd)=>{
      let curKey=keyOf(atEnd?chain.at(-1):chain[0])
      for(let guard=0;guard<segs.length;guard++){
        const list=adj.get(curKey)
        if(!list)break
        const next=list.find(([idx])=>!used[idx])
        if(!next)break
        used[next[0]]=1
        const pt=segs[next[0]][next[1]]
        if(atEnd)chain.push(pt)
        else chain.unshift(pt)
        curKey=next[2]
      }
    }
    extend(true);extend(false)
    if(chain.length>=3)polylines.push(chain)
  }
  return polylines
}

// 共享原图分析底座
async function analyzeSource(imagePath,crop,options){
  const recipe=resolveAbstractRecipe(options)
  if(crop===undefined)crop=(await detectSubject(imagePath)).subject
  let src=sharp(imagePath,{limitInputPixels:false}).autoOrient()
  if(crop)src=src.extract(crop)
  const {data:raw,info:{width:w,height:h}}=await src.removeAlpha().toColourspace('srgb')
    .resize(380,380,{fit:'inside',withoutEnlargement:true}).raw().toBuffer({resolveWithObject:true})

  const dimBuf=Buffer.alloc(4)
  dimBuf.writeUInt16LE(w,0);dimBuf.writeUInt16LE(h,2)
  const seed=createHash('sha256').update(raw).update(dimBuf).digest().readUInt32BE(0)

  const kr=Math.max(2,Math.min(6,Math.round(Math.min(w,h)*0.016)))
  const kuwa=kuwaharaPass(raw,w,h,kr,3.8)

  const N=w*h
  const L=new Float32Array(N),A=new Float32Array(N),B=new Float32Array(N)
  for(let i=0;i<N;i++){
    const [l,a,b]=rgbToOklab(kuwa[i*3],kuwa[i*3+1],kuwa[i*3+2])
    L[i]=l;A[i]=a;B[i]=b
  }

  // 构建归一化结构/亮度标量场 (grid max 160)
  const gScale=Math.min(1,160/Math.max(w,h))
  const gw=Math.max(32,Math.round(w*gScale)),gh=Math.max(32,Math.round(h*gScale))
  const gN=gw*gh
  const gL=new Float32Array(gN),gA=new Float32Array(gN),gB=new Float32Array(gN)
  for(let gy=0;gy<gh;gy++){
    const sy=Math.min(h-1,Math.floor((gy+.5)*h/gh))
    for(let gx=0;gx<gw;gx++){
      const sx=Math.min(w-1,Math.floor((gx+.5)*w/gw))
      const si=sy*w+sx,gi=gy*gw+gx
      gL[gi]=L[si];gA[gi]=A[si];gB[gi]=B[si]
    }
  }
  const gLs=blur2D(gL,gw,gh,1),gAs=blur2D(gA,gw,gh,1),gBs=blur2D(gB,gw,gh,1)
  const grad=new Float32Array(gN),rawField=new Float32Array(gN)
  let xxSum=0,xySum=0,yySum=0,wSum=0,cxSum=0,cySum=0
  const mL=gL.reduce((s,v)=>s+v,0)/gN,mA=gA.reduce((s,v)=>s+v,0)/gN,mB=gB.reduce((s,v)=>s+v,0)/gN
  for(let y=0;y<gh;y++){
    const ym=y>0?y-1:0,yp=y<gh-1?y+1:gh-1
    for(let x=0;x<gw;x++){
      const xm=x>0?x-1:0,xp=x<gw-1?x+1:gw-1,i=y*gw+x
      const gxL=gLs[y*gw+xp]-gLs[y*gw+xm],gyL=gLs[yp*gw+x]-gLs[ym*gw+x]
      const g=Math.hypot(gxL,gyL)+1.8*Math.hypot(gAs[y*gw+xp]-gAs[y*gw+xm],gAs[yp*gw+x]-gAs[ym*gw+x])+
        1.8*Math.hypot(gBs[y*gw+xp]-gBs[y*gw+xm],gBs[yp*gw+x]-gBs[ym*gw+x])
      grad[i]=g
      xxSum+=gxL*gxL;xySum+=gxL*gyL;yySum+=gyL*gyL
      const contrast=Math.hypot(gL[i]-mL,2.2*(gA[i]-mA),2.2*(gB[i]-mB))
      const sal=g*1.4+contrast*1.2
      const u=(x+.5)/gw,v=(y+.5)/gh
      wSum+=sal+0.02;cxSum+=u*(sal+0.02);cySum+=v*(sal+0.02)
      rawField[i]=0.78*gL[i]+0.14*clamp01(0.5+(gAs[i]*1.5+gBs[i]*1.1))+0.08*clamp01(g*3.2)
    }
  }
  const cx=clamp(cxSum/Math.max(1e-6,wSum),0.18,0.82)
  const cy=clamp(cySum/Math.max(1e-6,wSum),0.18,0.82)
  const domAngle=0.5*Math.atan2(-2*xySum,yySum-xxSum)

  const sortedF=Float32Array.from(rawField).sort()
  const fMin=sortedF[Math.floor(gN*0.02)],fMax=sortedF[Math.floor(gN*0.98)]
  const scalarRaw=new Float32Array(gN)
  if(fMax-fMin<0.02){
    for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){
      const u=x/gw,v=y/gh
      scalarRaw[y*gw+x]=clamp01(0.25+0.45*(1-v)+0.18*Math.sin(u*Math.PI*1.3+(seed%7)*0.4)+0.12*vnoise(u*4,v*4,16,seed))
    }
  }else{
    for(let i=0;i<gN;i++)scalarRaw[i]=clamp01((rawField[i]-fMin)/(fMax-fMin))
  }
  const scalarField=blur2D(scalarRaw,gw,gh,2)

  // Viterbi 连续天际线 / 主山脊轮廓提取 + Douglas-Peucker 折线简化
  const yLo=Math.max(2,Math.round(gh*0.07)),yHi=Math.min(gh-3,Math.round(gh*0.80))
  const dpCost=new Float32Array(gN),dpPrev=new Int16Array(gN)
  const edgeScore=(x,y)=>{
    const dL=Math.abs(gLs[Math.min(gh-1,y+2)*gw+x]-gLs[Math.max(0,y-2)*gw+x])
    const dA=Math.abs(gAs[Math.min(gh-1,y+2)*gw+x]-gAs[Math.max(0,y-2)*gw+x])
    const dB=Math.abs(gBs[Math.min(gh-1,y+2)*gw+x]-gBs[Math.max(0,y-2)*gw+x])
    return grad[y*gw+x]*0.6+Math.hypot(dL,2.4*dA,2.4*dB)*1.25
  }
  for(let y=yLo;y<=yHi;y++)dpCost[y*gw]=edgeScore(0,y)
  for(let x=1;x<gw;x++){
    for(let y=yLo;y<=yHi;y++){
      let best=-1e9,bestY=y
      for(let dy=-2;dy<=2;dy++){
        const py=y+dy
        if(py<yLo||py>yHi)continue
        const c=dpCost[py*gw+x-1]-0.028*Math.abs(dy)
        if(c>best){best=c;bestY=py}
      }
      dpCost[y*gw+x]=best+edgeScore(x,y)
      dpPrev[y*gw+x]=bestY
    }
  }
  let bestEnd=Math.round(gh*0.38),bestScore=-1e9
  for(let y=yLo;y<=yHi;y++)if(dpCost[y*gw+gw-1]>bestScore){bestScore=dpCost[y*gw+gw-1];bestEnd=y}
  const skyline=new Float32Array(gw)
  let cyIdx=bestEnd
  for(let x=gw-1;x>=0;x--){
    skyline[x]=(cyIdx+.5)/gh
    cyIdx=dpPrev[cyIdx*gw+x]
  }
  const ridgePts=simplifyDP(Array.from(skyline,(v,x)=>[(x+.5)/gw,v]),0.018)
  const sortedSky=Float32Array.from(skyline).sort()
  const hSplit=clamp(sortedSky[Math.floor(gw*0.5)],0.22,0.74)

  // 垂直色域分割轴检测
  let vSplit=cx,bestVScore=0
  for(let x=Math.round(gw*0.24);x<=Math.round(gw*0.76);x++){
    let diff=0
    for(let y=0;y<gh;y++){
      const iL=y*gw+Math.max(0,x-3),iR=y*gw+Math.min(gw-1,x+3)
      diff+=Math.hypot(gLs[iR]-gLs[iL],2.2*(gAs[iR]-gAs[iL]),2.2*(gBs[iR]-gBs[iL]))
    }
    if(diff>bestVScore){bestVScore=diff;vSplit=x/gw}
  }
  vSplit=clamp(vSplit*0.65+cx*0.35,0.24,0.76)

  // 6 色 OKLab 语义提取 + 调和
  const bins=new Map()
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,r=kuwa[i*3],g=kuwa[i*3+1],b=kuwa[i*3+2]
    const k=((r>>4)<<8)|((g>>4)<<4)|(b>>4)
    let c=bins.get(k)
    if(!c){c={n:0,l:0,a:0,b:0,xSum:0,ySum:0};bins.set(k,c)}
    c.n++;c.l+=L[i];c.a+=A[i];c.b+=B[i];c.xSum+=(x+.5)/w;c.ySum+=(y+.5)/h
  }
  const clusters=[...bins.values()].map(c=>({
    n:c.n,lab:[c.l/c.n,c.a/c.n,c.b/c.n],uv:[c.xSum/c.n,c.ySum/c.n]
  })).sort((p,q)=>q.n-p.n)
  const major=clusters.filter(c=>c.n>=Math.max(2,N*0.0005))
  const pool=major.length?major:clusters
  const pickBest=fn=>pool.reduce((a,b)=>fn(a)>=fn(b)?a:b)
  const skyRaw=pickBest(c=>(c.uv[1]<0.46?1.4:0.2)*(c.lab[0]>0.45?1.2:0.5)+Math.log1p(c.n)*0.08+c.lab[0]*0.8)
  const shadowRaw=pickBest(c=>(1-c.lab[0])*1.6+Math.log1p(c.n)*0.07)
  const primaryRaw=pickBest(c=>Math.log1p(c.n)*0.22+Math.min(0.14,oklabDist(c.lab,skyRaw.lab))*1.2+Math.min(0.12,oklabDist(c.lab,shadowRaw.lab))*0.9)
  const secondaryRaw=pickBest(c=>Math.log1p(c.n)*0.12+Math.min(0.18,Math.min(oklabDist(c.lab,primaryRaw.lab),oklabDist(c.lab,skyRaw.lab)))*1.8)
  const midRaw=pickBest(c=>(1-Math.abs(c.uv[1]-0.56))*0.5+Math.log1p(c.n)*0.11+Math.min(0.14,oklabDist(c.lab,primaryRaw.lab))*1.1)
  const accentRaw=pickBest(c=>Math.hypot(c.lab[1],c.lab[2])*2.6+Math.min(0.22,Math.min(oklabDist(c.lab,primaryRaw.lab),oklabDist(c.lab,skyRaw.lab),oklabDist(c.lab,shadowRaw.lab)))*1.7+Math.log1p(c.n)*0.04)

  const semantic6={
    sky:harmonizeLab(skyRaw.lab,recipe.palette),
    shadow:harmonizeLab(shadowRaw.lab,recipe.palette),
    primary:harmonizeLab(primaryRaw.lab,recipe.palette),
    secondary:harmonizeLab(secondaryRaw.lab,recipe.palette),
    mid:harmonizeLab(midRaw.lab,recipe.palette),
    accent:harmonizeLab(accentRaw.lab,recipe.palette)
  }

  const basePalette=await paletteOf(imagePath,crop)
  const names=new Set()
  const palette4=basePalette.map(sw=>{
    if(recipe.palette==='faithful')return {...sw}
    const [r0,g0,b0]=hexToRgb(sw.hex)
    const hLab=harmonizeLab(rgbToOklab(r0,g0,b0),recipe.palette)
    const rgb=oklabToRgb(...hLab)
    const stem=colorName(rgb,hLab[0]);let name=stem,idx=2
    while(names.has(name))name=stem+' '+idx++
    names.add(name)
    return {...sw,hex:rgbToHex(rgb),name,method:`oklab-${recipe.palette}`}
  })

  return {
    w,h,raw,kuwa,L,A,B,gw,gh,gL,gA,gB,scalarField,grad,skyline,ridgePts,
    hSplit,vSplit,cx,cy,domAngle,seed,semantic6,palette4,aspectRatio:w/h,
    paperInk:resolvePaperInk(recipe.paper)
  }
}

function resolvePaperInk(paperId){
  if(paperId==='warm_cotton')return {ink:[40,35,30],muted:[107,96,84],paper:[245,240,230]}
  if(paperId==='gallery_grey')return {ink:[27,29,32],muted:[89,94,101],paper:[232,232,229]}
  return {ink:[29,34,40],muted:[94,101,110],paper:[243,242,238]}
}

// 采样分析网格某空间区块内的代表色（并做流派/色调调和）
function sampleZoneRgb(analysis,x0,y0,x1,y1,paletteMode){
  const {gw,gh,gL,gA,gB}=analysis
  const xa=clamp(Math.floor(x0*gw),0,gw-1),xb=clamp(Math.ceil(x1*gw),xa+1,gw)
  const ya=clamp(Math.floor(y0*gh),0,gh-1),yb=clamp(Math.ceil(y1*gh),ya+1,gh)
  let sL=0,sA=0,sB=0,cnt=0
  for(let y=ya;y<yb;y++)for(let x=xa;x<xb;x++){
    const i=y*gw+x;sL+=gL[i];sA+=gA[i];sB+=gB[i];cnt++
  }
  if(!cnt)return oklabToRgb(...analysis.semantic6.primary)
  return oklabToRgb(...harmonizeLab([sL/cnt,sA/cnt,sB/cnt],paletteMode))
}

// ---------- 流派 1：woodblock（套色版画 / 丝网印刷 · 非椭圆！）----------
function renderWoodblock(analysis,cw,ch,recipe){
  const {gw,gh,gL,gA,gB,seed,semantic6,paperInk}=analysis
  const rnd=rng(seed^0x574F4F44)
  const layersCount=[3,3,4,4,5][recipe.density-1]
  const gN=gw*gh

  // 用语义色板做确定性初始化，再执行 4 轮 k-means（OKLab + 轻微空间连续性）
  const seeds=[semantic6.sky,semantic6.mid,semantic6.primary,semantic6.shadow,semantic6.secondary,semantic6.accent].slice(0,layersCount)
  const centers=seeds.map(c=>[...c])
  const labels=new Uint8Array(gN)
  for(let iter=0;iter<4;iter++){
    const sumL=new Float64Array(layersCount),sumA=new Float64Array(layersCount),sumB=new Float64Array(layersCount),cnt=new Int32Array(layersCount)
    for(let i=0;i<gN;i++){
      const p=[gL[i],gA[i],gB[i]]
      let best=0,bestD=1e9
      for(let k=0;k<layersCount;k++){
        const d=oklabDist(p,centers[k])
        if(d<bestD){bestD=d;best=k}
      }
      labels[i]=best;sumL[best]+=p[0];sumA[best]+=p[1];sumB[best]+=p[2];cnt[best]++
    }
    for(let k=0;k<layersCount;k++)if(cnt[k]>0)centers[k]=[sumL[k]/cnt[k],sumA[k]/cnt[k],sumB[k]/cnt[k]]
  }

  // 2 轮空间多数平滑 + 连通域去碎点，凝练版画刀刻大块面
  let cur=labels
  for(let pass=0;pass<2;pass++){
    const next=new Uint8Array(cur)
    const counts=new Int32Array(layersCount)
    for(let y=1;y<gh-1;y++)for(let x=1;x<gw-1;x++){
      counts.fill(0)
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)counts[cur[(y+dy)*gw+(x+dx)]]++
      let best=cur[y*gw+x],bestC=0
      for(let k=0;k<layersCount;k++)if(counts[k]>bestC){bestC=counts[k];best=k}
      next[y*gw+x]=best
    }
    cur=next
  }
  // 连通域过滤：清理小碎斑并归并入邻域主流色版
  const minIsland=Math.max(10,Math.round(gN*0.0045))
  const seen=new Uint8Array(gN),q=new Int32Array(gN),comp=[]
  for(let i=0;i<gN;i++){
    if(seen[i])continue
    const lbl=cur[i];seen[i]=1
    let head=0,tail=0;q[tail++]=i;comp.length=0
    const neighborCount=new Int32Array(layersCount)
    while(head<tail){
      const p=q[head++];comp.push(p)
      const px=p%gw,py=(p-px)/gw
      const dirs=[px>0?p-1:-1,px+1<gw?p+1:-1,py>0?p-gw:-1,py+1<gh?p+gw:-1]
      for(const nb of dirs){
        if(nb<0)continue
        if(cur[nb]===lbl){if(!seen[nb]){seen[nb]=1;q[tail++]=nb}}
        else neighborCount[cur[nb]]++
      }
    }
    if(comp.length<minIsland){
      let rep=lbl,bestN=0
      for(let k=0;k<layersCount;k++)if(k!==lbl&&neighborCount[k]>bestN){bestN=neighborCount[k];rep=k}
      if(rep!==lbl)for(const p of comp)cur[p]=rep
    }
  }

  // 按明度从浅到深排列色版，确保浅底先印、深刀后叠
  const order=Array.from({length:layersCount},(_,k)=>k).sort((a,b)=>centers[b][0]-centers[a][0])
  const canvas=createCanvas(cw,ch),ctx=canvas.getContext('2d')
  const padX=cw*0.075,padY=ch*0.085
  const bw=cw-2*padX,bh=ch-2*padY

  // 构造手工木刻不规则版画画心框（切角 + 刻刀微颤，绝非椭圆或胶囊！）
  const carvePts=[]
  const stepsX=14,stepsY=10
  const jitter=(u,v,amp)=>(vnoise(u*9.3,v*9.3,32,seed+19)-0.5)*amp
  const bevel=Math.min(bw,bh)*0.022
  for(let i=0;i<=stepsX;i++){const t=i/stepsX;carvePts.push([padX+bevel+t*(bw-2*bevel),padY+jitter(t,0,bh*0.018)])}
  for(let i=0;i<=stepsY;i++){const t=i/stepsY;carvePts.push([padX+bw+jitter(1,t,bw*0.018),padY+bevel+t*(bh-2*bevel)])}
  for(let i=stepsX;i>=0;i--){const t=i/stepsX;carvePts.push([padX+bevel+t*(bw-2*bevel),padY+bh+jitter(t,1,bh*0.018)])}
  for(let i=stepsY;i>=0;i--){const t=i/stepsY;carvePts.push([padX+jitter(0,t,bw*0.018),padY+bevel+t*(bh-2*bevel)])}

  const clipCarvedFrame=c=>{
    c.beginPath()
    c.moveTo(carvePts[0][0],carvePts[0][1])
    for(let i=1;i<carvePts.length;i++)c.lineTo(carvePts[i][0],carvePts[i][1])
    c.closePath()
    c.clip()
  }

  const dpEps=[2.4,1.9,1.5,1.2,0.9][recipe.density-1]
  const regShiftBase=Math.min(bw,bh)*0.0032 // ~3.2‰ 经典套印错位露白

  // 逐色版从浅至深印制（零边界填充保证每个闭合块轮廓严谨包裹版边）
  const pw=gw+2,ph=gh+2
  for(let pIdx=0;pIdx<order.length;pIdx++){
    const k=order[pIdx]
    const mask=new Float32Array(pw*ph)
    let count=0
    for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){
      if(cur[y*gw+x]===k){mask[(y+1)*pw+(x+1)]=1;count++}
    }
    const polys=pIdx===0?[]
      :marchingSquares(mask,pw,ph,0.5)
    if(!polys.length&&pIdx>0)continue

    const plate=createCanvas(cw,ch),pctx=plate.getContext('2d')
    pctx.save()
    clipCarvedFrame(pctx)

    // 确定性套印微错位 (dx, dy)
    const angle=(pIdx*2.18+(seed%13)*0.45)
    const dx=pIdx===0?0:Math.cos(angle)*regShiftBase*(0.85+0.3*(pIdx%2))
    const dy=pIdx===0?0:Math.sin(angle)*regShiftBase*(0.85+0.3*((pIdx+1)%2))

    const harmLab=harmonizeLab(centers[k],recipe.palette)
    const rgb=oklabToRgb(...harmLab)
    pctx.fillStyle=rgbRgba(rgb,pIdx===0?0.78:0.88)
    pctx.lineJoin='miter'
    pctx.miterLimit=3

    if(pIdx===0){
      pctx.fillRect(padX-6,padY-6,bw+12,bh+12)
    }
    for(const poly of polys){
      const simp=simplifyDP(poly,dpEps)
      if(simp.length<3)continue
      pctx.beginPath()
      const sx0=clamp((simp[0][0]-1)/Math.max(1,gw-1),-0.02,1.02)
      const sy0=clamp((simp[0][1]-1)/Math.max(1,gh-1),-0.02,1.02)
      pctx.moveTo(padX+dx+sx0*bw,padY+dy+sy0*bh)
      for(let i=1;i<simp.length;i++){
        const sxi=clamp((simp[i][0]-1)/Math.max(1,gw-1),-0.02,1.02)
        const syi=clamp((simp[i][1]-1)/Math.max(1,gh-1),-0.02,1.02)
        pctx.lineTo(padX+dx+sxi*bw,padY+dy+syi*bh)
      }
      pctx.closePath()
      pctx.fill()
      // 极克制木刻刀缘微切线增强锐度
      pctx.strokeStyle=rgbRgba(rgb,0.92)
      pctx.lineWidth=Math.max(0.8,Math.min(bw,bh)*0.0018)
      pctx.stroke()
    }

    // 在中暗色版内刻出木刻/麻胶版方向性刀痕（负压擦白）
    if(pIdx>=Math.max(1,order.length-2)){
      pctx.globalCompositeOperation='destination-out'
      const gougeCount=22+recipe.density*14
      const gAng=analysis.domAngle*0.45+(pIdx%2===0?0.06:-0.08)
      pctx.strokeStyle='rgba(0,0,0,0.42)'
      pctx.lineCap='butt'
      for(let g=0;g<gougeCount;g++){
        const gx=padX+rnd()*bw,gy=padY+rnd()*bh
        const len=Math.min(bw,bh)*(0.03+rnd()*0.07)
        const wid=Math.max(0.9,Math.min(bw,bh)*(0.0015+rnd()*0.0022))
        pctx.lineWidth=wid
        pctx.beginPath()
        pctx.moveTo(gx,gy)
        pctx.lineTo(gx+Math.cos(gAng)*len,gy+Math.sin(gAng)*len)
        pctx.stroke()
      }
      pctx.globalCompositeOperation='source-over'
    }
    pctx.restore()

    // Multiply + 轻微叠透感，呈现 Risograph 套色第三色
    ctx.save()
    ctx.globalCompositeOperation=pIdx===0?'source-over':'multiply'
    ctx.globalAlpha=pIdx===0?0.94:0.90
    ctx.drawImage(plate,0,0)
    ctx.restore()
  }

  // 给墨迹区域叠加微细版画/纸纤维丝网颗粒（绝不污染外部透明负空间）
  const imgData=ctx.getImageData(0,0,cw,ch),px=imgData.data
  for(let y=0;y<ch;y++){
    for(let x=0;x<cw;x++){
      const o=(y*cw+x)*4
      if(px[o+3]<14)continue
      const fiber=(hash2((x/2)|0,(y/1)|0,seed)-0.5)*14+(vnoise(x*0.08,y*0.26,64,seed+7)-0.5)*10
      px[o]=clamp(Math.round(px[o]+fiber),0,255)
      px[o+1]=clamp(Math.round(px[o+1]+fiber),0,255)
      px[o+2]=clamp(Math.round(px[o+2]+fiber),0,255)
    }
  }
  ctx.putImageData(imgData,0,0)

  // 对角极简套色十字定位微标（印刷厂灵魂细节）
  const mkR=Math.max(3,Math.min(cw,ch)*0.011),inkStr=rgbRgba(paperInk.ink,0.44)
  ctx.strokeStyle=inkStr;ctx.lineWidth=Math.max(0.8,Math.min(cw,ch)*0.0016)
  for(const [mx,my] of [[padX*0.52,padY*0.55],[cw-padX*0.52,ch-padY*0.55]]){
    ctx.beginPath();ctx.arc(mx,my,mkR*0.65,0,Math.PI*2);ctx.stroke()
    ctx.beginPath();ctx.moveTo(mx-mkR,my);ctx.lineTo(mx+mkR,my);ctx.moveTo(mx,my-mkR);ctx.lineTo(mx,my+mkR);ctx.stroke()
  }
  return canvas.toBuffer('image/png')
}

// ---------- 流派 2：swiss（瑞士画册构成 / 色域几何 · 彻底去具象！）----------
function renderSwiss(analysis,cw,ch,recipe){
  const {hSplit,vSplit,cx,cy,domAngle,seed,semantic6,paperInk,aspectRatio,L}=analysis
  const canvas=createCanvas(cw,ch),ctx=canvas.getContext('2d')
  const padX=cw*0.06,padY=ch*0.07
  const gx=padX,gy=padY,gw=cw-2*padX,gh=ch-2*padY
  const flip=seed&1
  const vx=flip?1-vSplit:vSplit
  const hy=hSplit

  // 瑞士非对称网格：故意保留右上或左下 25%–35% 干净透明负空间
  const splitX1=gx+gw*clamp(vx*0.52,0.16,0.34)
  const splitX2=gx+gw*clamp(vx,0.38,0.68)
  const splitX3=gx+gw*clamp(vx+(1-vx)*0.56,0.72,0.88)
  const splitY1=gy+gh*clamp(hy*0.62,0.18,0.36)
  const splitY2=gy+gh*clamp(hy,0.38,0.66)
  const splitY3=gy+gh*clamp(hy+(1-hy)*0.58,0.72,0.88)

  const blocks=[
    // 主构成群（带呼吸缺口）
    {x:gx,y:gy,w:splitX2-gx-gw*0.015,h:splitY2-gy-gh*0.015,zone:[0,0,vx,hy]},
    {x:splitX2,y:gy,w:splitX3-splitX2-gw*0.015,h:splitY1-gy,zone:[vx,0,0.82,hy*0.65]},
    {x:gx,y:splitY2,w:splitX1-gx-gw*0.015,h:splitY3-splitY2,zone:[0,hy,0.35,0.85]},
    {x:splitX1,y:splitY2,w:splitX3-splitX1-gw*0.015,h:gh-(splitY2-gy),zone:[0.3,hy,0.85,1]},
    {x:splitX3,y:splitY1+gh*0.03,w:gx+gw-splitX3,h:splitY3-splitY1-gh*0.03,zone:[0.75,0.28,1,0.88]}
  ]

  // 根据 density 1..5 递进增加精细构成面（5..12 块）
  const extraBlocks=[
    {x:splitX2,y:splitY1+gh*0.02,w:splitX3-splitX2-gw*0.015,h:splitY2-splitY1-gh*0.035,zone:[vx,hy*0.6,0.82,hy]},
    {x:gx,y:splitY3+gh*0.02,w:splitX1-gx-gw*0.015,h:gy+gh-(splitY3+gh*0.02),zone:[0,0.78,0.34,1]},
    // Josef Albers 嵌套色块
    {x:gx+gw*0.055,y:gy+gh*0.06,w:(splitX2-gx)*0.54,h:(splitY2-gy)*0.52,color:oklabToRgb(...semantic6.mid),alpha:0.90},
    {x:splitX3+gw*0.02,y:gy,w:gx+gw-(splitX3+gw*0.02),h:(splitY1-gy)*0.68,color:oklabToRgb(...semantic6.sky),alpha:0.88},
    {x:splitX1+gw*0.03,y:splitY2+gh*0.055,w:(splitX3-splitX1)*0.48,h:(gy+gh-splitY2)*0.44,color:oklabToRgb(...semantic6.secondary),alpha:0.88},
    {x:splitX2+gw*0.03,y:splitY3,w:gw*0.18,h:gy+gh-splitY3,color:oklabToRgb(...semantic6.shadow),alpha:0.92},
    {x:gx+gw*0.12,y:splitY2-gh*0.06,w:gw*0.24,h:gh*0.045,color:oklabToRgb(...semantic6.accent),alpha:0.86}
  ]

  const totalCount=[5,7,9,10,12][recipe.density-1]
  const active=[...blocks,...extraBlocks.slice(0,Math.max(0,totalCount-blocks.length))]
  // 留白通道：仅渲染前 totalCount 个块，且第 1..2 块若全占时略收窄
  for(const b of active){
    const rgb=b.color||sampleZoneRgb(analysis,b.zone[0],b.zone[1],b.zone[2],b.zone[3],recipe.palette)
    ctx.fillStyle=rgbRgba(rgb,b.alpha??0.94)
    ctx.fillRect(b.x,b.y,Math.max(2,b.w),Math.max(2,b.h))
  }

  // 沿原图主山脊/结构斜率切出的克制斜切色带（density >= 2）
  if(recipe.density>=2){
    const shearSlope=clamp(Math.tan(domAngle)*0.35,-0.28,0.28)||0.14
    const bandY=gy+gh*clamp(hy+0.04,0.30,0.68)
    const bandH=gh*(0.032+recipe.density*0.006)
    const xA=gx+gw*0.18,xB=gx+gw*0.86
    const dy=(xB-xA)*shearSlope
    ctx.save()
    ctx.globalCompositeOperation='multiply'
    ctx.fillStyle=rgbRgba(oklabToRgb(...semantic6.secondary),0.72)
    ctx.beginPath()
    ctx.moveTo(xA,bandY);ctx.lineTo(xB,bandY+dy)
    ctx.lineTo(xB,bandY+dy+bandH);ctx.lineTo(xA,bandY+bandH)
    ctx.closePath();ctx.fill()
    ctx.restore()
  }

  // 1 个克制几何圆盘/圆弧呼应重心 (cx, cy)
  const discR=Math.min(gw,gh)*clamp(0.085+recipe.density*0.008,0.08,0.14)
  const discX=gx+gw*clamp(cx,0.25,0.78),discY=gy+gh*clamp(cy,0.24,0.72)
  ctx.save()
  ctx.fillStyle=rgbRgba(oklabToRgb(...semantic6.accent),0.92)
  ctx.beginPath()
  if(seed%2===0)ctx.arc(discX,discY,discR,0,Math.PI*2)
  else ctx.arc(discX,discY,discR,-Math.PI*0.5,Math.PI*0.5)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  // 瑞士构造细墨发丝线 + 坐标准星 (0.9–1.5px)
  const lineW=clamp(Math.min(cw,ch)*0.0022,0.9,2.4)
  ctx.strokeStyle=rgbRgba(paperInk.ink,0.58)
  ctx.lineWidth=lineW
  ctx.beginPath()
  ctx.moveTo(gx-padX*0.3,splitY2);ctx.lineTo(gx+gw+padX*0.3,splitY2)
  ctx.moveTo(splitX2,gy-padY*0.3);ctx.lineTo(splitX2,gy+gh+padY*0.3)
  ctx.stroke()

  // 精准十字标于焦点圆心/分割交点
  const cr=Math.max(4,Math.min(cw,ch)*0.015)
  ctx.beginPath()
  ctx.moveTo(splitX2-cr,splitY2);ctx.lineTo(splitX2+cr,splitY2)
  ctx.moveTo(splitX2,splitY2-cr);ctx.lineTo(splitX2,splitY2+cr)
  ctx.stroke()

  // 极克制 FFMono 比例数字角标（真实统计）
  const darkShare=Math.round((L.filter(v=>v<0.45).length/L.length)*100)
  const fontSize=clamp(Math.round(Math.min(cw,ch)*0.025),9,26)
  ctx.font=fontSpec(`${fontSize}px FFMono, FFSans`)
  ctx.fillStyle=rgbRgba(paperInk.ink,0.72)
  ctx.textBaseline='top'
  ctx.fillText(`1:${aspectRatio.toFixed(2)}  ·  Y ${hy.toFixed(2)}  ·  ${darkShare}%`,gx,gy+gh+padY*0.24)
  return canvas.toBuffer('image/png')
}

// ---------- 流派 3：topo（地形等高线 / 博物科考手记）----------
function renderTopo(analysis,cw,ch,recipe){
  const {gw,gh,scalarField,ridgePts,semantic6,paperInk}=analysis
  const canvas=createCanvas(cw,ch),ctx=canvas.getContext('2d')
  const padX=cw*0.075,padY=ch*0.08
  const mw=cw-2*padX,mh=ch-2*padY
  const toX=gx=>padX+(gx/(gw-1))*mw
  const toY=gy=>padY+(gy/(gh-1))*mh
  const baseLine=clamp(Math.min(cw,ch)*0.0018,0.8,2.2)

  ctx.save()
  ctx.beginPath()
  ctx.rect(padX,padY,mw,mh)
  ctx.clip()

  // 1. 底层极克制半透明矿物主色晕块（不抢等高线主角；零边界填充确保闭合晕块）
  const pw=gw+2,ph=gh+2
  const strata=[
    {thresh:0.62,above:true,col:semantic6.sky,alpha:0.20},
    {thresh:0.42,above:false,col:semantic6.mid,alpha:0.18},
    {thresh:0.25,above:false,col:semantic6.primary,alpha:0.22}
  ]
  for(const st of strata){
    const bin=new Float32Array(pw*ph)
    for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){
      const v=scalarField[y*gw+x]
      if(st.above?v>=st.thresh:v<=st.thresh)bin[(y+1)*pw+(x+1)]=1
    }
    const polys=marchingSquares(bin,pw,ph,0.5)
    ctx.fillStyle=rgbRgba(oklabToRgb(...st.col),st.alpha)
    for(const poly of polys){
      if(poly.length<6)continue
      ctx.beginPath()
      ctx.moveTo(toX(clamp(poly[0][0]-1,0,gw-1)),toY(clamp(poly[0][1]-1,0,gh-1)))
      for(let i=1;i<poly.length;i++)ctx.lineTo(toX(clamp(poly[i][0]-1,0,gw-1)),toY(clamp(poly[i][1]-1,0,gh-1)))
      ctx.closePath()
      ctx.fill()
    }
  }

  // 2. 真实 Marching Squares 多级地形等高线簇 (density 1..5 -> 6..18 级)
  const levelCount=[6,9,12,15,18][recipe.density-1]
  const darkInk=oklabToRgb(...semantic6.shadow)
  const midInk=oklabToRgb(...semantic6.primary)

  for(let lv=0;lv<levelCount;lv++){
    const thr=0.08+(lv/(levelCount-1))*0.84
    const lines=marchingSquares(scalarField,gw,gh,thr)
    const isMajor=lv%3===0
    ctx.strokeStyle=rgbRgba(isMajor?paperInk.ink:midInk,isMajor?0.78:0.44)
    ctx.lineWidth=isMajor?baseLine*1.85:baseLine*0.92
    ctx.lineCap='round'
    ctx.lineJoin='round'
    for(const poly of lines){
      if(poly.length<4)continue
      ctx.beginPath()
      ctx.moveTo(toX(poly[0][0]),toY(poly[0][1]))
      for(let i=1;i<poly.length-1;i++){
        const mx=(poly[i][0]+poly[i+1][0])*.5,my=(poly[i][1]+poly[i+1][1])*.5
        ctx.quadraticCurveTo(toX(poly[i][0]),toY(poly[i][1]),toX(mx),toY(my))
      }
      ctx.lineTo(toX(poly.at(-1)[0]),toY(poly.at(-1)[1]))
      ctx.stroke()
    }
  }

  // 3. 突出原图平滑主山脊测绘线 + 内区主峰十字 '+' 标记
  if(ridgePts.length>=2){
    ctx.strokeStyle=rgbRgba(darkInk,0.72)
    ctx.lineWidth=baseLine*1.9
    ctx.setLineDash([baseLine*5.5,baseLine*2.8])
    ctx.beginPath()
    ctx.moveTo(padX+ridgePts[0][0]*mw,padY+ridgePts[0][1]*mh)
    for(let i=1;i<ridgePts.length-1;i++){
      const mx=(ridgePts[i][0]+ridgePts[i+1][0])*.5,my=(ridgePts[i][1]+ridgePts[i+1][1])*.5
      ctx.quadraticCurveTo(padX+ridgePts[i][0]*mw,padY+ridgePts[i][1]*mh,padX+mx*mw,padY+my*mh)
    }
    ctx.lineTo(padX+ridgePts.at(-1)[0]*mw,padY+ridgePts.at(-1)[1]*mh)
    ctx.stroke()
    ctx.setLineDash([])

    const innerPeaks=ridgePts.filter(p=>p[0]>=0.14&&p[0]<=0.86&&p[1]>=0.14&&p[1]<=0.82)
    const peak=(innerPeaks.length?innerPeaks:ridgePts).reduce((a,b)=>b[1]<a[1]?b:a,(innerPeaks[0]||ridgePts[0]))
    const px=padX+peak[0]*mw,py=padY+peak[1]*mh
    const tick=Math.max(4,Math.min(cw,ch)*0.015)
    ctx.strokeStyle=rgbRgba(oklabToRgb(...semantic6.accent),0.95)
    ctx.lineWidth=baseLine*1.8
    ctx.beginPath()
    ctx.moveTo(px-tick,py);ctx.lineTo(px+tick,py)
    ctx.moveTo(px,py-tick);ctx.lineTo(px,py+tick)
    ctx.stroke()

    const fSize=clamp(Math.round(Math.min(cw,ch)*0.022),8,22)
    ctx.font=fontSpec(`${fSize}px FFMono, FFSans`)
    const label=`CREST ${(1-peak[1]).toFixed(2)}`
    const tx=clamp(px+tick*1.2,padX+4,padX+mw-ctx.measureText(label).width-6)
    const ty=clamp(py-tick*0.5,padY+fSize+4,padY+mh-4)
    ctx.textBaseline='bottom'
    ctx.lineJoin='round'
    ctx.lineWidth=Math.max(2,fSize*0.26)
    ctx.strokeStyle=rgbRgba(paperInk.paper,0.82)
    ctx.strokeText(label,tx,ty)
    ctx.fillStyle=rgbRgba(paperInk.ink,0.82)
    ctx.fillText(label,tx,ty)
  }
  ctx.restore()

  // 测绘版心内框（干净收束所有边界等高线）
  ctx.strokeStyle=rgbRgba(paperInk.ink,0.28)
  ctx.lineWidth=Math.max(0.8,baseLine*0.85)
  ctx.strokeRect(padX,padY,mw,mh)

  // 4. 科考比例标尺刻度、方位准星与四色索引点
  const scaleY=padY+mh+padY*0.36
  const scaleW=mw*0.24
  ctx.strokeStyle=rgbRgba(paperInk.ink,0.58)
  ctx.lineWidth=baseLine*1.1
  ctx.beginPath()
  ctx.moveTo(padX,scaleY);ctx.lineTo(padX+scaleW,scaleY)
  for(let t=0;t<=4;t++){
    const tx=padX+(t/4)*scaleW
    ctx.moveTo(tx,scaleY-baseLine*2.4);ctx.lineTo(tx,scaleY+baseLine*0.5)
  }
  ctx.stroke()

  // 右上极简方位准星
  const rx=padX+mw-padX*0.2,ry=padY*0.5,rr=Math.max(5,Math.min(cw,ch)*0.018)
  ctx.beginPath()
  ctx.moveTo(rx,ry-rr);ctx.lineTo(rx,ry+rr);ctx.moveTo(rx-rr*0.7,ry);ctx.lineTo(rx+rr*0.7,ry)
  ctx.stroke()
  ctx.beginPath();ctx.moveTo(rx,ry-rr);ctx.lineTo(rx-rr*0.28,ry-rr*0.45);ctx.lineTo(rx+rr*0.28,ry-rr*0.45);ctx.closePath()
  ctx.fillStyle=rgbRgba(paperInk.ink,0.68);ctx.fill()

  // 右下极简四色圆点索引
  const dotR=Math.max(2.5,Math.min(cw,ch)*0.008)
  const dotGap=dotR*3.1
  const dots=[semantic6.shadow,semantic6.primary,semantic6.mid,semantic6.accent]
  for(let i=0;i<dots.length;i++){
    ctx.fillStyle=rgbRgba(oklabToRgb(...dots[i]),0.85)
    ctx.beginPath()
    ctx.arc(padX+mw-(3-i)*dotGap-dotR,scaleY-baseLine,dotR,0,Math.PI*2)
    ctx.fill()
  }
  return canvas.toBuffer('image/png')
}

// ---------- 流派 4：mineral（水彩矿石淡彩 / 东方留白 · Backrun 湿边沉积水痕！）----------
function renderMineral(analysis,cw,ch,recipe){
  const {gw,gh,gL,gA,gB,semantic6,seed,hSplit,cx,cy,domAngle}=analysis
  const maxWork=540
  const ws=Math.min(1,maxWork/Math.max(cw,ch))
  const ww=Math.max(96,Math.round(cw*ws)),wh=Math.max(96,Math.round(ch*ws))

  // 基于原图语义色团空间分布提取 3–5 组核心意象水晕（留出 35%–45% 东方留白呼吸空间）
  const toneGuard=lab=>(lab[0]>0.83&&Math.hypot(lab[1],lab[2])<0.028)?[0.70,lab[1]-0.012,lab[2]-0.024]:lab
  const candidates=[
    {lab:toneGuard(semantic6.sky),biasX:0.44,biasY:clamp(hSplit*0.55,0.22,0.40),rx:0.38,ry:0.20,alpha:0.42,tol:0.13,seedOff:11},
    {lab:toneGuard(semantic6.primary),biasX:0.46+(cx-0.5)*0.4,biasY:clamp(hSplit+0.16,0.40,0.68),rx:0.40,ry:0.24,alpha:0.54,tol:0.15,seedOff:29},
    {lab:toneGuard(semantic6.mid),biasX:clamp(1-cx*0.7,0.25,0.75),biasY:0.74,rx:0.34,ry:0.18,alpha:0.48,tol:0.13,seedOff:47},
    {lab:toneGuard(semantic6.accent),biasX:cx,biasY:cy,rx:0.22,ry:0.16,alpha:0.46,tol:0.12,seedOff:71},
    {lab:toneGuard(semantic6.secondary),biasX:0.58,biasY:0.52,rx:0.28,ry:0.18,alpha:0.42,tol:0.14,seedOff:93}
  ]
  const numWashes=[3,3,4,4,5][recipe.density-1]
  const washes=candidates.slice(0,numWashes)

  // 白纸底 Multiply 累加器（再转换回干净透明 PNG RGBA，使重叠矿彩呈现真实透明叠色！）
  const accR=new Float32Array(ww*wh).fill(1)
  const accG=new Float32Array(ww*wh).fill(1)
  const accB=new Float32Array(ww*wh).fill(1)
  const accCov=new Float32Array(ww*wh)

  for(const wDef of washes){
    // 从原图网格提取该色团的空间亲和掩膜（无椭圆框！真实贴合原图山/水/云轮廓并受非对称留白包络收束）
    const rawGrid=new Float32Array(gw*gh)
    let hitCount=0
    for(let gy=0;gy<gh;gy++)for(let gx=0;gx<gw;gx++){
      const gi=gy*gw+gx
      const d=oklabDist([gL[gi],gA[gi],gB[gi]],wDef.lab)
      const aff=smoothstep(wDef.tol,0.02,d)
      rawGrid[gi]=aff
      if(aff>0.35)hitCount++
    }
    const useSpatial=hitCount>gw*gh*0.03&&hitCount<gw*gh*0.75

    const mask=new Float32Array(ww*wh)
    const ca=Math.cos(domAngle*0.35),sa=Math.sin(domAngle*0.35)
    const sOff=seed+wDef.seedOff
    for(let y=0;y<wh;y++){
      const v=(y+.5)/wh,gy=Math.min(gh-1,Math.floor(v*gh))
      for(let x=0;x<ww;x++){
        const u=(x+.5)/ww
        // 保持 35%–45% 四周与角落呼吸留白（不贴框）
        if(u<0.07||u>0.92||v<0.07||v>0.91)continue
        const gx=Math.min(gw-1,Math.floor(u*gw))
        const dx=u-wDef.biasX,dy=v-wDef.biasY
        const rx=(dx*ca+dy*sa)/wDef.rx,ry=(-dx*sa+dy*ca)/wDef.ry
        const warp=(vnoise(u*4.5,v*4.5,32,sOff)-0.5)*0.54+(vnoise(u*11.5,v*11.5,64,sOff+5)-0.5)*0.24
        const env=1-smoothstep(0.52,1.12,Math.hypot(rx,ry)+warp)
        const spatial=useSpatial?rawGrid[gy*gw+gx]:1
        const val=useSpatial?(spatial*0.72+0.28)*env:env
        if(val>0.26)mask[y*ww+x]=1
      }
    }
    // 软化有机掩膜并估算距边界内缩距离 d（0..1）
    const distSoft=blur2D(mask,ww,wh,Math.max(3,Math.round(Math.min(ww,wh)*0.026)))
    const baseRgb=oklabToRgb(...wDef.lab)
    // 湿边色素沉积暗化 16%–22%
    const rimLab=[clamp(wDef.lab[0]*0.78-0.025,0.12,0.84),wDef.lab[1]*1.22,wDef.lab[2]*1.22]
    const rimRgb=oklabToRgb(...rimLab)

    for(let y=0;y<wh;y++){
      const v=(y+.5)/wh
      for(let x=0;x<ww;x++){
        const i=y*ww+x
        const d=distSoft[i]
        if(d<0.12)continue
        const u=(x+.5)/ww
        // 边缘带宽 3–6%（对应 distSoft 在 0.14..0.46 的过渡湿边带）触发 Backrun 色素沉积！
        const edgeBand=Math.exp(-Math.pow((d-0.28)/0.11,2))
        // 内部柔和毛细渗化与平滑飞白过渡（绝无方块感！）
        const gran=(vnoise(u*28,v*28,128,sOff+17)-0.5)*0.16+(hash2(x,y,sOff)-0.5)*0.08
        const dryNoise=vnoise(u*32,v*14,128,sOff+23)*0.65+vnoise(u*76,v*30,128,sOff+31)*0.35
        const dryBreak=d<0.40?1-0.52*smoothstep(0.58,0.88,dryNoise)*smoothstep(0.40,0.14,d):1
        const innerFade=smoothstep(0.12,0.50,d)
        const pigAlpha=clamp01((wDef.alpha*innerFade*(0.86+gran)+edgeBand*0.28)*dryBreak)
        if(pigAlpha<0.015)continue

        const rCol=(baseRgb[0]*(1-edgeBand*0.64)+rimRgb[0]*(edgeBand*0.64))/255
        const gCol=(baseRgb[1]*(1-edgeBand*0.64)+rimRgb[1]*(edgeBand*0.64))/255
        const bCol=(baseRgb[2]*(1-edgeBand*0.64)+rimRgb[2]*(edgeBand*0.64))/255

        // 正片叠底（Multiply）轻盈叠色
        const mR=1-pigAlpha*(1-rCol)
        const mG=1-pigAlpha*(1-gCol)
        const mB=1-pigAlpha*(1-bCol)
        accR[i]*=mR;accG[i]*=mG;accB[i]*=mB
        accCov[i]=1-(1-accCov[i])*(1-pigAlpha)
      }
    }
  }

  // 把正片叠底后的白底减成透明背景 RGBA，使淡彩通透叠于任何画册纸底！
  const rgba=Buffer.alloc(ww*wh*4)
  for(let i=0;i<ww*wh;i++){
    const a=clamp01(Math.max(accCov[i],1-Math.min(accR[i],accG[i],accB[i])))
    if(a<0.015){rgba[i*4+3]=0;continue}
    const r=clamp01(1-(1-accR[i])/a),g=clamp01(1-(1-accG[i])/a),b=clamp01(1-(1-accB[i])/a)
    rgba[i*4]=Math.round(r*255)
    rgba[i*4+1]=Math.round(g*255)
    rgba[i*4+2]=Math.round(b*255)
    rgba[i*4+3]=Math.round(a*255)
  }

  // 在高清画布上合成平滑水彩晕层，并点缀极克制矿物颗粒结晶（仅在有墨水区）
  return {rgba,ww,wh}
}

async function renderMineralPng(analysis,cw,ch,recipe){
  const {rgba,ww,wh}=renderMineral(analysis,cw,ch,recipe)
  const scaled=await sharp(rgba,{raw:{width:ww,height:wh,channels:4}})
    .resize(cw,ch,{fit:'fill',kernel:'cubic'}).png().toBuffer()
  const canvas=createCanvas(cw,ch),ctx=canvas.getContext('2d')
  const {loadImage}=await import('@napi-rs/canvas')
  ctx.drawImage(await loadImage(scaled),0,0,cw,ch)

  // 微细矿物颗粒轻点（限中心有色彩区）
  const imgData=ctx.getImageData(0,0,cw,ch),px=imgData.data
  const s=analysis.seed^0x9182
  for(let y=0;y<ch;y+=2)for(let x=0;x<cw;x+=2){
    const o=(y*cw+x)*4
    if(px[o+3]>42&&hash2(x,y,s)>0.92){
      const d=16
      px[o]=Math.max(0,px[o]-d);px[o+1]=Math.max(0,px[o+1]-d);px[o+2]=Math.max(0,px[o+2]-d)
    }
  }
  ctx.putImageData(imgData,0,0)
  return canvas.toBuffer('image/png')
}

export async function generateAbstractArtwork(imagePath,crop,targetWidth,targetHeight,options={},proof=false){
  const recipe=resolveAbstractRecipe(options)
  const analysis=await analyzeSource(imagePath,crop,options)
  const tw=Math.max(16,Math.round(targetWidth)),th=Math.max(16,Math.round(targetHeight))
  const maxWorkEdge=proof?Math.min(1000,Math.max(tw,th)):2400
  const k=Math.min(1,maxWorkEdge/Math.max(tw,th))
  const cw=Math.max(16,Math.round(tw*k)),ch=Math.max(16,Math.round(th*k))

  let png
  if(recipe.style==='swiss')png=renderSwiss(analysis,cw,ch,recipe)
  else if(recipe.style==='topo')png=renderTopo(analysis,cw,ch,recipe)
  else if(recipe.style==='mineral')png=await renderMineralPng(analysis,cw,ch,recipe)
  else png=renderWoodblock(analysis,cw,ch,recipe)

  if(cw!==tw||ch!==th){
    png=await sharp(png).resize(tw,th,{fit:'fill',kernel:'lanczos3'}).png().toBuffer()
  }

  return {
    png,
    width:tw,
    height:th,
    seed:analysis.seed,
    palette4:analysis.palette4,
    info:{
      impl:ABSTRACT_IMPL,
      style:recipe.style,
      density:recipe.density,
      paletteMode:recipe.palette,
      cx:analysis.cx,
      cy:analysis.cy,
      hSplit:analysis.hSplit,
      vSplit:analysis.vSplit
    }
  }
}
