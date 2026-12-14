// 独立离线半具象艺术画引擎（abstract-2.0）：原图结构轮廓追踪 + 还原度调控（1..5）+ 4 大去同质化印刷/画册流派
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import * as themeMod from './theme.mjs'
const fontSpec=themeMod.fontSpec||(spec=>spec)
import {detectSubject} from './art.mjs'
import {paletteOf} from './palette.mjs'
import {resolveAbstractRecipe} from './document/abstract-presets.mjs'

export const ABSTRACT_IMPL='abstract-2.0'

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
const oklabDist=(p,q)=>Math.hypot(0.86*(p[0]-q[0]),p[1]-q[1],p[2]-q[2])
const rgbRgba=(rgb,alpha=1)=>`rgba(${rgb[0]},${rgb[1]},${rgb[2]},${clamp01(alpha).toFixed(4)})`

function colorName([r,g,b],light){
  const diff=Math.max(r,g,b)-Math.min(r,g,b)
  const tone=light<.36?'Deep':light<.55?'Dark':light<.72?'Soft':'Pale'
  const hue=diff<13?'Grey':r>=g&&r>=b?b>g?'Rose':g-b>diff*.64?'Gold':light<.54?'Umber':'Ochre':
    g>=r&&g>=b?b>r?'Teal':'Olive':r>g?'Violet':g-r>diff*.62?'Cyan':'Blue'
  return tone+' '+hue
}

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
    const L2=clamp(0.22+(L-0.14)*0.76,0.16,0.90)
    return [L2,a*0.56+0.003,b*0.56+0.006]
  }
  if(mode==='mineral'){
    const C=Math.hypot(a,b)
    if(C<0.022){
      const target=L<0.46?MINERAL_ANCHORS[2].lab:MINERAL_ANCHORS[3].lab
      return [clamp(L*0.78+target[0]*0.22,0.15,0.93),a*0.58+target[1]*0.42,b*0.58+target[2]*0.42]
    }
    let best=MINERAL_ANCHORS[0],bestD=1e9
    for(const m of MINERAL_ANCHORS){
      if(m.name==='pine_ink'||m.name==='shell_white')continue
      const d=Math.hypot((L-m.lab[0])*0.45,a-m.lab[1],b-m.lab[2])
      if(d<bestD){bestD=d;best=m}
    }
    const w=0.34
    return [clamp(L*(1-w*0.50)+best.lab[0]*(w*0.50),0.16,0.92),a*(1-w)+best.lab[1]*w,b*(1-w)+best.lab[2]*w]
  }
  return [clamp(L,0.10,0.96),a*1.08,b*1.08]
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
    const wgt=1/Math.pow(vr+22,power)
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

// Marching Squares 等值线追踪与线段串接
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

// 非极大值抑制（NMS）+ 8 邻域脊线追踪，提取干净的主体结构轮廓折线（Normalized UV 0..1）
function extractFeatureLines(grad,gxArr,gyArr,gw,gh,fidelity){
  const gN=gw*gh
  const nms=new Float32Array(gN)
  const vals=[]
  for(let y=1;y<gh-1;y++){
    for(let x=1;x<gw-1;x++){
      const i=y*gw+x,g=grad[i]
      if(g<0.025)continue
      const ang=Math.atan2(gyArr[i],gxArr[i])
      const dir=Math.round((ang+Math.PI)/(Math.PI/4))%4
      let n1=0,n2=0
      if(dir===0){n1=grad[i-1];n2=grad[i+1]}
      else if(dir===1){n1=grad[(y-1)*gw+x+1];n2=grad[(y+1)*gw+x-1]}
      else if(dir===2){n1=grad[(y-1)*gw+x];n2=grad[(y+1)*gw+x]}
      else{n1=grad[(y-1)*gw+x-1];n2=grad[(y+1)*gw+x+1]}
      if(g>=n1&&g>=n2){nms[i]=g;vals.push(g)}
    }
  }
  if(!vals.length)return {edgeMap:nms,featureLines:[]}
  vals.sort((a,b)=>a-b)
  // 还原度越高，纳入的次级结构线越丰富
  const qHi=[0.84,0.77,0.68,0.58,0.46][fidelity-1]
  const qLo=[0.66,0.56,0.44,0.34,0.24][fidelity-1]
  const hiThr=Math.max(0.04,vals[Math.min(vals.length-1,Math.floor(vals.length*qHi))])
  const loThr=Math.max(0.022,vals[Math.min(vals.length-1,Math.floor(vals.length*qLo))])

  const edgeMap=new Float32Array(gN)
  const maxRef=Math.max(0.12,vals[Math.floor(vals.length*0.97)]||0.2)
  for(let i=0;i<gN;i++)edgeMap[i]=clamp01(nms[i]/maxRef)

  const visited=new Uint8Array(gN)
  const seeds=[]
  for(let y=1;y<gh-1;y++)for(let x=1;x<gw-1;x++){
    const i=y*gw+x
    if(nms[i]>=hiThr)seeds.push([nms[i],x,y])
  }
  seeds.sort((a,b)=>b[0]-a[0])

  const minPts=[6,5,4,3,3][fidelity-1]
  const dpEps=[0.011,0.0085,0.006,0.0042,0.0028][fidelity-1]
  const maxLines=[42,70,115,170,240][fidelity-1]
  const lines=[]
  const dirs=[[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]]

  const stepFrom=(sx,sy,prevDx,prevDy)=>{
    const pts=[]
    let x=sx,y=sy,pdx=prevDx,pdy=prevDy
    for(let guard=0;guard<420;guard++){
      let bestScore=0,bx=-1,by=-1
      for(const [dx,dy] of dirs){
        const nx=x+dx,ny=y+dy
        if(nx<1||nx>=gw-1||ny<1||ny>=gh-1)continue
        const ni=ny*gw+nx
        if(visited[ni]||nms[ni]<loThr)continue
        const align=(pdx||pdy)?(dx*pdx+dy*pdy)/Math.hypot(dx,dy):1
        if(align<-0.35)continue
        const sc=nms[ni]*(1+0.35*align)
        if(sc>bestScore){bestScore=sc;bx=nx;by=ny}
      }
      if(bx<0)break
      visited[by*gw+bx]=1
      pts.push([(bx+0.5)/gw,(by+0.5)/gh,clamp01(nms[by*gw+bx]/maxRef)])
      pdx=bx-x;pdy=by-y;x=bx;y=by
    }
    return pts
  }

  for(const [,sx,sy] of seeds){
    if(lines.length>=maxLines)break
    const si=sy*gw+sx
    if(visited[si])continue
    visited[si]=1
    const fwd=stepFrom(sx,sy,0,0)
    const bwd=stepFrom(sx,sy,fwd.length?-(fwd[0][0]*gw-0.5-sx):0,fwd.length?-(fwd[0][1]*gh-0.5-sy):0)
    const chain=[...bwd.reverse(),[(sx+0.5)/gw,(sy+0.5)/gh,clamp01(nms[si]/maxRef)],...fwd]
    if(chain.length<minPts)continue
    const weight=chain.reduce((s,p)=>s+p[2],0)/chain.length
    const simp=simplifyDP(chain.map(p=>[p[0],p[1]]),dpEps)
    if(simp.length>=2)lines.push({pts:simp,weight})
  }
  return {edgeMap,featureLines:lines}
}

// 保持原图宽高比例适配目标画心槽，防止横图/竖图变形失真
function fitArtRect(cw,ch,srcAspect,padFracX=0.06,padFracY=0.06){
  const maxW=cw*(1-2*padFracX),maxH=ch*(1-2*padFracY)
  const slotAspect=maxW/Math.max(1,maxH)
  const targetAspect=clamp(srcAspect,slotAspect*0.62,slotAspect*1.60)
  let bw,bh
  if(maxW/maxH>targetAspect){bh=maxH;bw=bh*targetAspect}
  else{bw=maxW;bh=bw/targetAspect}
  return {x:(cw-bw)*0.5,y:(ch-bh)*0.5,w:bw,h:bh}
}

// 最远点 + 明度分位混合初始化 OKLab K-Means 聚类，确保高光/天空/主色/暗部皆不被丢弃
function clusterOklabGrid(gL,gA,gB,gw,gh,K,seed){
  const gN=gw*gh
  const step=Math.max(1,Math.floor(gN/2600))
  const samples=[]
  for(let i=0;i<gN;i+=step)samples.push([gL[i],gA[i],gB[i]])
  if(!samples.length)return {labels:new Uint8Array(gN),centers:Array.from({length:K},()=>[0.5,0,0])}

  const sortedByL=[...samples].sort((p,q)=>p[0]-q[0])
  const centers=[
    [...sortedByL[Math.floor(sortedByL.length*0.06)]],
    [...sortedByL[Math.floor(sortedByL.length*0.94)]]
  ]
  while(centers.length<K){
    let bestPt=samples[0],bestMinD=-1
    for(let i=0;i<samples.length;i++){
      const p=samples[i]
      let minD=1e9
      for(let c=0;c<centers.length;c++){
        const d=oklabDist(p,centers[c])
        if(d<minD)minD=d
      }
      // 略微奖励鲜艳色相，防止小面积核心点睛色被吞并
      const score=minD*(1+0.45*Math.hypot(p[1],p[2]))
      if(score>bestMinD){bestMinD=score;bestPt=p}
    }
    centers.push([...bestPt])
  }

  const labels=new Uint8Array(gN)
  const sumL=new Float64Array(K),sumA=new Float64Array(K),sumB=new Float64Array(K),cnt=new Int32Array(K)
  for(let iter=0;iter<6;iter++){
    sumL.fill(0);sumA.fill(0);sumB.fill(0);cnt.fill(0)
    for(let i=0;i<gN;i++){
      const p=[gL[i],gA[i],gB[i]]
      let best=0,bestD=1e9
      for(let k=0;k<K;k++){
        const d=oklabDist(p,centers[k])
        if(d<bestD){bestD=d;best=k}
      }
      labels[i]=best
      sumL[best]+=p[0];sumA[best]+=p[1];sumB[best]+=p[2];cnt[best]++
    }
    for(let k=0;k<K;k++){
      if(cnt[k]>0)centers[k]=[sumL[k]/cnt[k],sumA[k]/cnt[k],sumB[k]/cnt[k]]
    }
  }
  return {labels,centers}
}

// 共享原图分析底座
async function analyzeSource(imagePath,crop,options){
  const recipe=resolveAbstractRecipe(options)
  if(crop===undefined)crop=(await detectSubject(imagePath)).subject
  let src=sharp(imagePath,{limitInputPixels:false}).autoOrient()
  if(crop)src=src.extract(crop)
  const {data:raw,info:{width:w,height:h}}=await src.removeAlpha().toColourspace('srgb')
    .resize(420,420,{fit:'inside',withoutEnlargement:true}).raw().toBuffer({resolveWithObject:true})

  const dimBuf=Buffer.alloc(4)
  dimBuf.writeUInt16LE(w,0);dimBuf.writeUInt16LE(h,2)
  const seed=createHash('sha256').update(raw).update(dimBuf).digest().readUInt32BE(0)

  // fidelity 1..5 调节 Kuwahara 平滑半径，越高越保真细节
  const krFrac=[0.022,0.015,0.010,0.0065,0.004][recipe.fidelity-1]
  const kr=Math.max(2,Math.min(9,Math.round(Math.min(w,h)*krFrac)))
  const kuwa=kuwaharaPass(raw,w,h,kr,3.6)

  const N=w*h
  const L=new Float32Array(N),A=new Float32Array(N),B=new Float32Array(N)
  const rawL=new Float32Array(N),rawA=new Float32Array(N),rawB=new Float32Array(N)
  const blendRaw=[0.0,0.10,0.22,0.38,0.58][recipe.fidelity-1]
  for(let i=0;i<N;i++){
    const [kl,ka,kb]=rgbToOklab(kuwa[i*3],kuwa[i*3+1],kuwa[i*3+2])
    const [rl,ra,rb]=rgbToOklab(raw[i*3],raw[i*3+1],raw[i*3+2])
    rawL[i]=rl;rawA[i]=ra;rawB[i]=rb
    L[i]=kl*(1-blendRaw)+rl*blendRaw
    A[i]=ka*(1-blendRaw)+ra*blendRaw
    B[i]=kb*(1-blendRaw)+rb*blendRaw
  }

  // 构建归一化结构网格 (max 240px，兼顾轮廓锐度与速度)
  const gScale=Math.min(1,240/Math.max(w,h))
  const gw=Math.max(40,Math.round(w*gScale)),gh=Math.max(40,Math.round(h*gScale))
  const gN=gw*gh
  const gL=new Float32Array(gN),gA=new Float32Array(gN),gB=new Float32Array(gN)
  const gRawL=new Float32Array(gN),gRawA=new Float32Array(gN),gRawB=new Float32Array(gN)
  for(let gy=0;gy<gh;gy++){
    const sy=Math.min(h-1,Math.floor((gy+.5)*h/gh))
    for(let gx=0;gx<gw;gx++){
      const sx=Math.min(w-1,Math.floor((gx+.5)*w/gw))
      const si=sy*w+sx,gi=gy*gw+gx
      gL[gi]=L[si];gA[gi]=A[si];gB[gi]=B[si]
      gRawL[gi]=rawL[si];gRawA[gi]=rawA[si];gRawB[gi]=rawB[si]
    }
  }
  const gLs=blur2D(gRawL,gw,gh,1),gAs=blur2D(gRawA,gw,gh,1),gBs=blur2D(gRawB,gw,gh,1)
  const grad=new Float32Array(gN),gxArr=new Float32Array(gN),gyArr=new Float32Array(gN),rawField=new Float32Array(gN)
  let xxSum=0,xySum=0,yySum=0,wSum=0,cxSum=0,cySum=0
  const mL=gL.reduce((s,v)=>s+v,0)/gN,mA=gA.reduce((s,v)=>s+v,0)/gN,mB=gB.reduce((s,v)=>s+v,0)/gN
  for(let y=0;y<gh;y++){
    const ym=y>0?y-1:0,yp=y<gh-1?y+1:gh-1
    for(let x=0;x<gw;x++){
      const xm=x>0?x-1:0,xp=x<gw-1?x+1:gw-1,i=y*gw+x
      const gxL=gLs[y*gw+xp]-gLs[y*gw+xm],gyL=gLs[yp*gw+x]-gLs[ym*gw+x]
      const gxA=gAs[y*gw+xp]-gAs[y*gw+xm],gyA=gAs[yp*gw+x]-gAs[ym*gw+x]
      const gxB=gBs[y*gw+xp]-gBs[y*gw+xm],gyB=gBs[yp*gw+x]-gBs[ym*gw+x]
      const g=Math.hypot(gxL,gyL)+1.9*Math.hypot(gxA,gyA)+1.9*Math.hypot(gxB,gyB)
      grad[i]=g
      // 用亮度主导方向角，色彩梯度作补充，防止梯度抵消
      gxArr[i]=gxL+(gxL>=0?1:-1)*(Math.abs(gxA)+Math.abs(gxB))
      gyArr[i]=gyL+(gyL>=0?1:-1)*(Math.abs(gyA)+Math.abs(gyB))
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
  const {edgeMap,featureLines}=extractFeatureLines(grad,gxArr,gyArr,gw,gh,recipe.fidelity)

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
  const scalarField=blur2D(scalarRaw,gw,gh,recipe.fidelity>=4?1:2)

  // Viterbi 主山脊轮廓提取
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
  const ridgePts=simplifyDP(Array.from(skyline,(v,x)=>[(x+.5)/gw,v]),0.015)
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
    w,h,raw,kuwa,L,A,B,gw,gh,gL,gA,gB,gRawL,gRawA,gRawB,
    scalarField,grad,gxArr,gyArr,edgeMap,featureLines,
    skyline,ridgePts,hSplit,vSplit,cx,cy,domAngle,seed,semantic6,palette4,
    aspectRatio:w/h,
    paperInk:resolvePaperInk(recipe.paper)
  }
}

function resolvePaperInk(paperId){
  if(paperId==='warm_cotton')return {ink:[40,35,30],muted:[107,96,84],paper:[245,240,230]}
  if(paperId==='gallery_grey')return {ink:[27,29,32],muted:[89,94,101],paper:[232,232,229]}
  return {ink:[29,34,40],muted:[94,101,110],paper:[243,242,238]}
}

function samplePolygonLab(analysis,polyPts,x0,y0,bw,bh){
  const {gw,gh,gL,gA,gB}=analysis
  const n=polyPts.length
  let minU=1,maxU=0,minV=1,maxV=0
  const uv=polyPts.map(([px,py])=>{
    const u=clamp01((px-x0)/bw),v=clamp01((py-y0)/bh)
    if(u<minU)minU=u;if(u>maxU)maxU=u;if(v<minV)minV=v;if(v>maxV)maxV=v
    return [u,v]
  })
  const xa=clamp(Math.floor(minU*gw),0,gw-1),xb=clamp(Math.ceil(maxU*gw),xa+1,gw)
  const ya=clamp(Math.floor(minV*gh),0,gh-1),yb=clamp(Math.ceil(maxV*gh),ya+1,gh)
  const inside=(u,v)=>{
    let hit=false
    for(let i=0,j=n-1;i<n;j=i++){
      const xi=uv[i][0],yi=uv[i][1],xj=uv[j][0],yj=uv[j][1]
      if(((yi>v)!==(yj>v))&&(u<(xj-xi)*(v-yi)/((yj-yi)||1e-9)+xi))hit=!hit
    }
    return hit
  }
  let sL=0,sA=0,sB=0,cnt=0
  for(let gy=ya;gy<yb;gy++){
    const v=(gy+.5)/gh
    for(let gx=xa;gx<xb;gx++){
      const u=(gx+.5)/gw
      if(!inside(u,v))continue
      const idx=gy*gw+gx
      sL+=gL[idx];sA+=gA[idx];sB+=gB[idx];cnt++
    }
  }
  if(!cnt){
    const cu=clamp(Math.floor(((minU+maxU)*0.5)*gw),0,gw-1)
    const cv=clamp(Math.floor(((minV+maxV)*0.5)*gh),0,gh-1)
    const idx=cv*gw+cu
    return [gL[idx],gA[idx],gB[idx]]
  }
  return [sL/cnt,sA/cnt,sB/cnt]
}

// ---------- 流派 1：woodblock（半具象套色木刻版画 · 主体墨版轮廓 + 刀刻色面）----------
function renderWoodblock(analysis,cw,ch,recipe){
  const {gw,gh,gL,gA,gB,seed,semantic6,paperInk,featureLines,aspectRatio}=analysis
  const rnd=rng(seed^0x574F4F44)
  const layersCount=clamp(Math.round(3+(recipe.density-1)*0.65+(recipe.fidelity-1)*0.85),4,10)
  const gN=gw*gh

  const {labels,centers}=clusterOklabGrid(gL,gA,gB,gw,gh,layersCount,seed)

  // 保形平滑：fidelity 越高保留越多小块轮廓
  let cur=labels
  const smoothPasses=recipe.fidelity<=2?2:recipe.fidelity<=4?1:0
  for(let pass=0;pass<smoothPasses;pass++){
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
  const minIslandFrac=[0.0042,0.0022,0.0010,0.00045,0.00018][recipe.fidelity-1]
  const minIsland=Math.max(4,Math.round(gN*minIslandFrac))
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

  const order=Array.from({length:layersCount},(_,k)=>k).sort((a,b)=>centers[b][0]-centers[a][0])
  const canvas=createCanvas(cw,ch),ctx=canvas.getContext('2d')
  const box=fitArtRect(cw,ch,aspectRatio,0.068,0.075)
  const padX=box.x,padY=box.y,bw=box.w,bh=box.h

  // 手工切角木刻画心裁框
  const carvePts=[]
  const stepsX=16,stepsY=12
  const jitter=(u,v,amp)=>(vnoise(u*9.3,v*9.3,32,seed+19)-0.5)*amp
  const bevel=Math.min(bw,bh)*0.018
  for(let i=0;i<=stepsX;i++){const t=i/stepsX;carvePts.push([padX+bevel+t*(bw-2*bevel),padY+jitter(t,0,bh*0.012)])}
  for(let i=0;i<=stepsY;i++){const t=i/stepsY;carvePts.push([padX+bw+jitter(1,t,bw*0.012),padY+bevel+t*(bh-2*bevel)])}
  for(let i=stepsX;i>=0;i--){const t=i/stepsX;carvePts.push([padX+bevel+t*(bw-2*bevel),padY+bh+jitter(t,1,bh*0.012)])}
  for(let i=stepsY;i>=0;i--){const t=i/stepsY;carvePts.push([padX+jitter(0,t,bw*0.012),padY+bevel+t*(bh-2*bevel)])}

  const clipCarvedFrame=c=>{
    c.beginPath()
    c.moveTo(carvePts[0][0],carvePts[0][1])
    for(let i=1;i<carvePts.length;i++)c.lineTo(carvePts[i][0],carvePts[i][1])
    c.closePath()
    c.clip()
  }

  const dpEps=[2.0,1.4,0.95,0.62,0.40][recipe.fidelity-1]
  const regShiftBase=Math.min(bw,bh)*([0.0028,0.0020,0.0014,0.0009,0.0005][recipe.fidelity-1])

  // 逐色版独立印制，避免全铺底 multiply 吃掉暖色亮色
  const pw=gw+2,ph=gh+2
  for(let pIdx=0;pIdx<order.length;pIdx++){
    const k=order[pIdx]
    const mask=new Float32Array(pw*ph)
    let count=0
    for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){
      if(cur[y*gw+x]===k){mask[(y+1)*pw+(x+1)]=1;count++}
    }
    if(!count)continue
    const polys=marchingSquares(mask,pw,ph,0.5)
    if(!polys.length)continue

    const plate=createCanvas(cw,ch),pctx=plate.getContext('2d')
    pctx.save()
    clipCarvedFrame(pctx)

    const angle=(pIdx*2.18+(seed%13)*0.45)
    const dx=pIdx===0?0:Math.cos(angle)*regShiftBase*(0.8+0.3*(pIdx%2))
    const dy=pIdx===0?0:Math.sin(angle)*regShiftBase*(0.8+0.3*((pIdx+1)%2))

    const harmLab=harmonizeLab(centers[k],recipe.palette)
    const rgb=oklabToRgb(...harmLab)
    pctx.fillStyle=rgbRgba(rgb,pIdx===0?0.86:0.93)
    pctx.lineJoin='miter'
    pctx.miterLimit=3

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
      pctx.strokeStyle=rgbRgba(rgb,0.92)
      pctx.lineWidth=Math.max(0.7,Math.min(bw,bh)*0.0014)
      pctx.stroke()
    }

    // 暗部色版刻出方向性木刻刀痕
    if(pIdx>=Math.max(1,order.length-2)){
      pctx.globalCompositeOperation='destination-out'
      const gougeCount=18+recipe.density*12
      const gAng=analysis.domAngle*0.45+(pIdx%2===0?0.06:-0.08)
      pctx.strokeStyle='rgba(0,0,0,0.36)'
      pctx.lineCap='butt'
      for(let g=0;g<gougeCount;g++){
        const gx=padX+rnd()*bw,gy=padY+rnd()*bh
        const len=Math.min(bw,bh)*(0.025+rnd()*0.055)
        pctx.lineWidth=Math.max(0.8,Math.min(bw,bh)*(0.0013+rnd()*0.0018))
        pctx.beginPath()
        pctx.moveTo(gx,gy)
        pctx.lineTo(gx+Math.cos(gAng)*len,gy+Math.sin(gAng)*len)
        pctx.stroke()
      }
      pctx.globalCompositeOperation='source-over'
    }
    pctx.restore()

    ctx.save()
    ctx.globalCompositeOperation='source-over'
    ctx.globalAlpha=0.95
    ctx.drawImage(plate,0,0)
    ctx.restore()
  }

  // 主体木刻墨版（Keyblock）：沿着原图强轮廓刻出刚劲墨线，让原图识别度大幅提升
  if(featureLines.length){
    const keyAlpha=[0.32,0.46,0.62,0.74,0.84][recipe.fidelity-1]
    const keyCol=oklabToRgb(...[Math.min(0.26,semantic6.shadow[0]*0.75),semantic6.shadow[1]*0.5,semantic6.shadow[2]*0.5])
    const baseW=Math.max(0.85,Math.min(bw,bh)*([0.0022,0.0024,0.0026,0.0024,0.0021][recipe.fidelity-1]))
    ctx.save()
    clipCarvedFrame(ctx)
    ctx.lineCap='round'
    ctx.lineJoin='round'
    for(const ln of featureLines){
      if(ln.pts.length<2)continue
      ctx.strokeStyle=rgbRgba(keyCol,keyAlpha*clamp(0.55+ln.weight*0.55,0.45,1))
      ctx.lineWidth=baseW*(0.65+ln.weight*0.65)
      ctx.beginPath()
      ctx.moveTo(padX+ln.pts[0][0]*bw,padY+ln.pts[0][1]*bh)
      for(let i=1;i<ln.pts.length-1;i++){
        const mx=(ln.pts[i][0]+ln.pts[i+1][0])*0.5,my=(ln.pts[i][1]+ln.pts[i+1][1])*0.5
        ctx.quadraticCurveTo(padX+ln.pts[i][0]*bw,padY+ln.pts[i][1]*bh,padX+mx*bw,padY+my*bh)
      }
      ctx.lineTo(padX+ln.pts.at(-1)[0]*bw,padY+ln.pts.at(-1)[1]*bh)
      ctx.stroke()
    }
    ctx.restore()
  }

  // 墨迹区叠加轻柔纸纤维与油墨微粒
  const imgData=ctx.getImageData(0,0,cw,ch),px=imgData.data
  for(let y=0;y<ch;y++){
    for(let x=0;x<cw;x++){
      const o=(y*cw+x)*4
      if(px[o+3]<14)continue
      const fiber=(hash2((x/2)|0,(y/1)|0,seed)-0.5)*11+(vnoise(x*0.08,y*0.26,64,seed+7)-0.5)*8
      px[o]=clamp(Math.round(px[o]+fiber),0,255)
      px[o+1]=clamp(Math.round(px[o+1]+fiber),0,255)
      px[o+2]=clamp(Math.round(px[o+2]+fiber),0,255)
    }
  }
  ctx.putImageData(imgData,0,0)

  // 对角套色十字定位微标
  const mkR=Math.max(3,Math.min(cw,ch)*0.011),inkStr=rgbRgba(paperInk.ink,0.44)
  ctx.strokeStyle=inkStr;ctx.lineWidth=Math.max(0.8,Math.min(cw,ch)*0.0016)
  for(const [mx,my] of [[Math.max(mkR+2,padX*0.52),Math.max(mkR+2,padY*0.55)],[Math.min(cw-mkR-2,cw-padX*0.52),Math.min(ch-mkR-2,ch-padY*0.55)]]){
    ctx.beginPath();ctx.arc(mx,my,mkR*0.65,0,Math.PI*2);ctx.stroke()
    ctx.beginPath();ctx.moveTo(mx-mkR,my);ctx.lineTo(mx+mkR,my);ctx.moveTo(mx,my-mkR);ctx.lineTo(mx,my+mkR);ctx.stroke()
  }
  return canvas.toBuffer('image/png')
}

// ---------- 流派 2：swiss（内容感知瑞士几何多边形构成 · 依山体/建筑边线切分色面）----------
function clipRectByLine(rx,ry,rw,rh,px,py,nx,ny,keepPositive){
  const rect=[[rx,ry],[rx+rw,ry],[rx+rw,ry+rh],[rx,ry+rh]]
  const side=([x,y])=>((x-px)*nx+(y-py)*ny)*(keepPositive?1:-1)
  const out=[]
  for(let i=0;i<rect.length;i++){
    const a=rect[i],b=rect[(i+1)%rect.length]
    const sa=side(a),sb=side(b)
    if(sa>=0)out.push(a)
    if((sa>=0&&sb<0)||(sa<0&&sb>=0)){
      const t=sa/(sa-sb)
      out.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])])
    }
  }
  return out
}

function renderSwiss(analysis,cw,ch,recipe){
  const {gw,gh,gL,gA,gB,grad,gxArr,gyArr,hSplit,vSplit,cx,cy,seed,semantic6,paperInk,aspectRatio,L}=analysis
  const canvas=createCanvas(cw,ch),ctx=canvas.getContext('2d')
  const box=fitArtRect(cw,ch,aspectRatio,0.055,0.065)
  const gx=box.x,gy=box.y,bw=box.w,bh=box.h

  // 保留底部极细注释安全余白
  const footerReserve=Math.max(14,Math.min(ch*0.055,24))
  const availH=Math.min(bh,ch-gy-footerReserve-2)
  const rect={x:gx,y:gy,w:bw,h:Math.max(32,availH)}

  // 统计区域内 OKLab 方差、水平 vs 垂直对比度、以及主边界梯度
  const statsFor=(u0,v0,u1,v1)=>{
    const xa=clamp(Math.floor(u0*gw),0,gw-1),xb=clamp(Math.ceil(u1*gw),xa+1,gw)
    const ya=clamp(Math.floor(v0*gh),0,gh-1),yb=clamp(Math.ceil(v1*gh),ya+1,gh)
    let sL=0,sA=0,sB=0,qL=0,qA=0,qB=0,cnt=0,peakG=0,gSum=0,wx=0,wy=0,gxS=0,gyS=0
    for(let y=ya;y<yb;y++)for(let x=xa;x<xb;x++){
      const i=y*gw+x,l=gL[i],a=gA[i],b=gB[i],g=grad[i]
      sL+=l;sA+=a;sB+=b;qL+=l*l;qA+=a*a;qB+=b*b;cnt++
      if(g>peakG)peakG=g
      gSum+=g
      const wg=g*g
      wx+=((x+.5)/gw)*wg;wy+=((y+.5)/gh)*wg
      // 结构张量主方向对齐（避免正负梯度抵消）
      const ang=Math.atan2(gyArr[i],gxArr[i])
      gxS+=Math.cos(ang)*wg;gyS+=Math.sin(ang)*wg
    }
    const mL=sL/cnt,mA=sA/cnt,mB=sB/cnt
    const varLab=(qL/cnt-mL*mL)+2.4*(qA/cnt-mA*mA)+2.4*(qB/cnt-mB*mB)
    return {
      lab:[mL,mA,mB],
      varLab,
      peakG,
      meanG:gSum/cnt,
      edgeCenter:gSum>1e-5?[clamp(wx/Math.max(1e-6,gSum*gSum/cnt),u0,u1),clamp(wy/Math.max(1e-6,gSum*gSum/cnt),v0,v1)]:[(u0+u1)*.5,(v0+v1)*.5],
      gradDir:Math.hypot(gxS,gyS)>1e-6?Math.atan2(gyS,gxS):0
    }
  }

  // 自适应 BSP 剖分（依据原图密度与还原度，天空/平静区保持简洁大块，主体区精准细分）
  const initCols=clamp(Math.round(3+recipe.density*0.7+recipe.fidelity*0.5),4,8)
  const initRows=clamp(Math.round(initCols/Math.max(0.55,Math.min(1.8,aspectRatio))),3,7)
  const maxDepth=[1,2,2,3,4][recipe.fidelity-1]
  const varThresh=[0.014,0.0085,0.0048,0.0028,0.0015][recipe.fidelity-1]
  const minSpan=1/([8,11,15,20,26][recipe.fidelity-1])

  const leaves=[]
  const splitNode=(u0,v0,u1,v1,depth)=>{
    const du=u1-u0,dv=v1-v0
    const st=statsFor(u0,v0,u1,v1)
    if(depth>=maxDepth||(du<minSpan&&dv<minSpan)||st.varLab<varThresh){
      leaves.push({u0,v0,u1,v1,st})
      return
    }
    // 比较左右两半与上下两半差异，决定竖切还是横切（遵循瑞士黄金比例微调）
    const midU=(u0+u1)*0.5,midV=(v0+v1)*0.5
    const left=statsFor(u0,v0,midU,v1),right=statsFor(midU,v0,u1,v1)
    const top=statsFor(u0,v0,u1,midV),bot=statsFor(u0,midV,u1,v1)
    const dH=oklabDist(left.lab,right.lab),dV=oklabDist(top.lab,bot.lab)
    const preferX=du>=minSpan&&(dv<minSpan||(dH*1.12>=dV&&du/Math.max(1e-4,dv)>0.55))
    if(preferX){
      const cut=clamp(u0+du*(0.42+0.16*hash2(Math.round(u0*100),depth,seed)),u0+du*0.32,u1-du*0.32)
      splitNode(u0,v0,cut,v1,depth+1)
      splitNode(cut,v0,u1,v1,depth+1)
    }else if(dv>=minSpan){
      const cut=clamp(v0+dv*(0.42+0.16*hash2(depth,Math.round(v0*100),seed)),v0+dv*0.32,v1-dv*0.32)
      splitNode(u0,v0,u1,cut,depth+1)
      splitNode(u0,cut,u1,v1,depth+1)
    }else{
      leaves.push({u0,v0,u1,v1,st})
    }
  }

  for(let r=0;r<initRows;r++){
    const v0=r/initRows,v1=(r+1)/initRows
    for(let c=0;c<initCols;c++){
      const u0=c/initCols,u1=(c+1)/initCols
      splitNode(u0,v0,u1,v1,0)
    }
  }

  // 在干净的现代呼吸网格间距内绘制几何面 & 强边缘斜切双多边形
  const gutter=Math.max(0.8,Math.min(rect.w,rect.h)*([0.0055,0.0042,0.0032,0.0022,0.0014][recipe.fidelity-1]))
  const diagThresh=[0.11,0.085,0.062,0.048,0.036][recipe.fidelity-1]

  const fillPoly=(pts,lab,alpha=0.95)=>{
    if(pts.length<3)return
    const rgb=oklabToRgb(...harmonizeLab(lab,recipe.palette))
    ctx.fillStyle=rgbRgba(rgb,alpha)
    ctx.beginPath()
    ctx.moveTo(pts[0][0],pts[0][1])
    for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i][0],pts[i][1])
    ctx.closePath()
    ctx.fill()
  }

  for(let idx=0;idx<leaves.length;idx++){
    const lf=leaves[idx]
    const rx=rect.x+lf.u0*rect.w+gutter*0.5
    const ry=rect.y+lf.v0*rect.h+gutter*0.5
    const rw=Math.max(1,(lf.u1-lf.u0)*rect.w-gutter)
    const rh=Math.max(1,(lf.v1-lf.v0)*rect.h-gutter)

    // 低密度时故意留白最角落极少高空单元，形成瑞士海报负空间呼吸感
    const isOuterCorner=(lf.u0<0.01||lf.u1>0.99)&&(lf.v0<0.01)
    if(recipe.density<=2&&isOuterCorner&&(idx+(seed&3))%3===0&&lf.st.varLab<0.005)continue

    const {st}=lf
    const isDiagonal=st.peakG>=diagThresh&&st.varLab>varThresh*0.65
    if(isDiagonal){
      const cxP=rect.x+(lf.u0+lf.u1)*0.5*rect.w
      const cyP=rect.y+(lf.v0+lf.v1)*0.5*rect.h
      const nx=Math.cos(st.gradDir),ny=Math.sin(st.gradDir)
      const p1=clipRectByLine(rx,ry,rw,rh,cxP,cyP,nx,ny,true)
      const p2=clipRectByLine(rx,ry,rw,rh,cxP,cyP,nx,ny,false)
      if(p1.length>=3&&p2.length>=3){
        fillPoly(p1,samplePolygonLab(analysis,p1,rect.x,rect.y,rect.w,rect.h),0.96)
        fillPoly(p2,samplePolygonLab(analysis,p2,rect.x,rect.y,rect.w,rect.h),0.96)
        continue
      }
    }
    fillPoly([[rx,ry],[rx+rw,ry],[rx+rw,ry+rh],[rx,ry+rh]],st.lab,0.95)
  }

  // 瑞士构造发丝线与焦点准星（极克制，呼应原图天际线与视觉重心）
  const lineW=clamp(Math.min(cw,ch)*0.0020,0.8,2.2)
  const splitY=rect.y+hSplit*rect.h
  const splitX=rect.x+vSplit*rect.w
  ctx.strokeStyle=rgbRgba(paperInk.ink,0.48)
  ctx.lineWidth=lineW
  ctx.beginPath()
  ctx.moveTo(rect.x-rect.w*0.02,splitY);ctx.lineTo(rect.x+rect.w*1.02,splitY)
  ctx.moveTo(splitX,rect.y-rect.h*0.02);ctx.lineTo(splitX,rect.y+rect.h*1.02)
  ctx.stroke()

  // 小巧几何焦点准星环（取代大圆盘避免遮挡画面）
  const focX=rect.x+cx*rect.w,focY=rect.y+cy*rect.h
  const cr=Math.max(4,Math.min(rect.w,rect.h)*0.022)
  ctx.strokeStyle=rgbRgba(oklabToRgb(...semantic6.accent),0.88)
  ctx.lineWidth=Math.max(1.1,lineW*1.1)
  ctx.beginPath();ctx.arc(focX,focY,cr*0.72,0,Math.PI*2);ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(focX-cr*1.15,focY);ctx.lineTo(focX+cr*1.15,focY)
  ctx.moveTo(focX,focY-cr*1.15);ctx.lineTo(focX,focY+cr*1.15)
  ctx.stroke()

  // 底部极简 FFMono 比例角标
  const darkShare=Math.round((L.filter(v=>v<0.45).length/L.length)*100)
  const fontSize=clamp(Math.round(Math.min(cw,ch)*0.024),8,24)
  ctx.font=fontSpec(`${fontSize}px FFMono, FFSans`)
  ctx.fillStyle=rgbRgba(paperInk.ink,0.72)
  ctx.textBaseline='top'
  ctx.fillText(`1:${aspectRatio.toFixed(2)}  ·  Y ${hSplit.toFixed(2)}  ·  ${darkShare}%`,rect.x,rect.y+rect.h+Math.max(4,footerReserve*0.22))
  return canvas.toBuffer('image/png')
}

// ---------- 流派 3：topo（分层设色半具象地形等高线 + 测绘轮廓线）----------
function renderTopo(analysis,cw,ch,recipe){
  const {gw,gh,gL,gA,gB,scalarField,ridgePts,featureLines,semantic6,paperInk,aspectRatio}=analysis
  const canvas=createCanvas(cw,ch),ctx=canvas.getContext('2d')
  const box=fitArtRect(cw,ch,aspectRatio,0.068,0.078)
  const padX=box.x,padY=box.y,mw=box.w,mh=box.h
  const toX=gx=>padX+(gx/(gw-1))*mw
  const toY=gy=>padY+(gy/(gh-1))*mh
  const baseLine=clamp(Math.min(cw,ch)*0.0017,0.75,2.1)

  ctx.save()
  ctx.beginPath()
  ctx.rect(padX,padY,mw,mh)
  ctx.clip()

  // 1. 分层设色半具象色晕底图（5–8 阶 OKLab 区块平涂 + 轻柔边界过渡，精准托出原图山川建筑形态）
  const tintClusters=clamp(4+recipe.fidelity,5,9)
  const {labels,centers}=clusterOklabGrid(gL,gA,gB,gw,gh,tintClusters,analysis.seed^0x544F)
  const hypsoAlpha=[0.32,0.44,0.56,0.68,0.78][recipe.fidelity-1]
  const pw=gw+2,ph=gh+2
  const tintOrder=Array.from({length:tintClusters},(_,k)=>k).sort((a,b)=>centers[b][0]-centers[a][0])
  for(const k of tintOrder){
    const mask=new Float32Array(pw*ph)
    let cnt=0
    for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){
      if(labels[y*gw+x]===k){mask[(y+1)*pw+(x+1)]=1;cnt++}
    }
    if(cnt<4)continue
    const polys=marchingSquares(mask,pw,ph,0.5)
    const rgb=oklabToRgb(...harmonizeLab(centers[k],recipe.palette))
    ctx.fillStyle=rgbRgba(rgb,hypsoAlpha)
    for(const poly of polys){
      if(poly.length<4)continue
      const simp=simplifyDP(poly,recipe.fidelity>=4?0.45:0.75)
      if(simp.length<3)continue
      ctx.beginPath()
      ctx.moveTo(toX(clamp(simp[0][0]-1,0,gw-1)),toY(clamp(simp[0][1]-1,0,gh-1)))
      for(let i=1;i<simp.length;i++)ctx.lineTo(toX(clamp(simp[i][0]-1,0,gw-1)),toY(clamp(simp[i][1]-1,0,gh-1)))
      ctx.closePath()
      ctx.fill()
    }
  }

  // 2. 多级地形等高线簇 (density 1..5 -> 7..19 级)
  const levelCount=[7,10,13,16,19][recipe.density-1]
  const darkInk=oklabToRgb(...semantic6.shadow)
  const midInk=oklabToRgb(...semantic6.primary)

  for(let lv=0;lv<levelCount;lv++){
    const thr=0.07+(lv/(levelCount-1))*0.86
    const lines=marchingSquares(scalarField,gw,gh,thr)
    const isMajor=lv%3===0
    ctx.strokeStyle=rgbRgba(isMajor?paperInk.ink:midInk,isMajor?0.62:0.34)
    ctx.lineWidth=isMajor?baseLine*1.55:baseLine*0.82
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

  // 3. 测绘主轮廓线（featureLines，精炼勾出山棱、建筑轮廓、岸线）
  if(featureLines.length){
    const featAlpha=[0.28,0.40,0.54,0.66,0.76][recipe.fidelity-1]
    ctx.strokeStyle=rgbRgba(paperInk.ink,featAlpha)
    ctx.lineWidth=baseLine*1.25
    ctx.lineCap='round'
    for(const ln of featureLines){
      if(ln.pts.length<2)continue
      ctx.beginPath()
      ctx.moveTo(padX+ln.pts[0][0]*mw,padY+ln.pts[0][1]*mh)
      for(let i=1;i<ln.pts.length;i++)ctx.lineTo(padX+ln.pts[i][0]*mw,padY+ln.pts[i][1]*mh)
      ctx.stroke()
    }
  }

  // 4. Viterbi 主山脊测绘虚线与主峰 '+' 标记
  if(ridgePts.length>=2){
    ctx.strokeStyle=rgbRgba(darkInk,0.72)
    ctx.lineWidth=baseLine*1.75
    ctx.setLineDash([baseLine*5.2,baseLine*2.6])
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
    const tick=Math.max(4,Math.min(cw,ch)*0.014)
    ctx.strokeStyle=rgbRgba(oklabToRgb(...semantic6.accent),0.95)
    ctx.lineWidth=baseLine*1.7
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

  // 测绘版心内框
  ctx.strokeStyle=rgbRgba(paperInk.ink,0.34)
  ctx.lineWidth=Math.max(0.8,baseLine*0.9)
  ctx.strokeRect(padX,padY,mw,mh)

  // 科考比例标尺、方位准星与四色索引点
  const scaleY=Math.min(ch-4,padY+mh+Math.max(8,(ch-padY-mh)*0.36))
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

  const rx=padX+mw-Math.max(8,padX*0.2),ry=Math.max(8,padY*0.5),rr=Math.max(5,Math.min(cw,ch)*0.017)
  ctx.beginPath()
  ctx.moveTo(rx,ry-rr);ctx.lineTo(rx,ry+rr);ctx.moveTo(rx-rr*0.7,ry);ctx.lineTo(rx+rr*0.7,ry)
  ctx.stroke()
  ctx.beginPath();ctx.moveTo(rx,ry-rr);ctx.lineTo(rx-rr*0.28,ry-rr*0.45);ctx.lineTo(rx+rr*0.28,ry-rr*0.45);ctx.closePath()
  ctx.fillStyle=rgbRgba(paperInk.ink,0.68);ctx.fill()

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

// ---------- 流派 4：mineral（半具象矿石淡彩水彩没骨 + 干笔淡墨勾勒）----------
async function renderMineralPng(analysis,cw,ch,recipe){
  const {gw,gh,gL,gA,gB,semantic6,paperInk,seed,featureLines,aspectRatio}=analysis
  const maxWork=560
  const ws=Math.min(1,maxWork/Math.max(cw,ch))
  const ww=Math.max(96,Math.round(cw*ws)),wh=Math.max(96,Math.round(ch*ws))
  const box=fitArtRect(ww,wh,aspectRatio,0.065,0.072)

  // 从原图聚类出真实空间水彩层（5..9 层），彻底取代早期椭圆糊团
  const washCount=clamp(Math.round(4+(recipe.density-1)*0.6+(recipe.fidelity-1)*0.7),4,9)
  const {labels,centers}=clusterOklabGrid(gL,gA,gB,gw,gh,washCount,seed^0x4D494E)
  const order=Array.from({length:washCount},(_,k)=>k).sort((a,b)=>centers[b][0]-centers[a][0])

  const accR=new Float32Array(ww*wh).fill(1)
  const accG=new Float32Array(ww*wh).fill(1)
  const accB=new Float32Array(ww*wh).fill(1)
  const accCov=new Float32Array(ww*wh)

  // 有机纸缘呼吸边界包络（在四周 6%–10% 留出自然水痕退晕，不裁成死方框）
  const edgeEnv=new Float32Array(ww*wh)
  for(let y=0;y<wh;y++){
    for(let x=0;x<ww;x++){
      const u=(x+.5-box.x)/box.w,v=(y+.5-box.y)/box.h
      if(u<0||u>1||v<0||v>1)continue
      const dEdge=Math.min(u,1-u,v,1-v)
      const jitter=(vnoise(u*6.5,v*6.5,32,seed+31)-0.5)*0.075+(vnoise(u*16,v*16,64,seed+41)-0.5)*0.032
      edgeEnv[y*ww+x]=smoothstep(-0.01,0.085,dEdge+jitter)
    }
  }

  // 模糊半径随 fidelity 递减：fidelity=1 晕染飘逸，fidelity=5 轮廓清晰
  const blurFrac=[0.022,0.015,0.010,0.0065,0.004][recipe.fidelity-1]
  const blurR=Math.max(2,Math.round(Math.min(ww,wh)*blurFrac))
  const washAlpha=[0.66,0.74,0.82,0.88,0.92][recipe.fidelity-1]

  for(let idx=0;idx<order.length;idx++){
    const k=order[idx]
    const rawLab=centers[k]
    // 跳过极近纸白的强高光区，让亮雪与云光直接由纸白透气呈现
    if(rawLab[0]>0.92&&Math.hypot(rawLab[1],rawLab[2])<0.022)continue

    const mask=new Float32Array(ww*wh)
    let hit=0
    for(let y=0;y<wh;y++){
      const v=(y+.5-box.y)/box.h
      if(v<0||v>1)continue
      const gy=clamp(Math.floor(v*gh),0,gh-1)
      for(let x=0;x<ww;x++){
        const u=(x+.5-box.x)/box.w
        if(u<0||u>1)continue
        const gx=clamp(Math.floor(u*gw),0,gw-1)
        const env=edgeEnv[y*ww+x]
        if(env<0.15)continue
        if(labels[gy*gw+gx]===k){mask[y*ww+x]=env;hit++}
      }
    }
    if(hit<12)continue

    const distSoft=blur2D(mask,ww,wh,blurR)
    const harmLab=harmonizeLab(rawLab,recipe.palette)
    const baseRgb=oklabToRgb(...harmLab)
    const rimLab=[clamp(harmLab[0]*0.78-0.02,0.10,0.84),harmLab[1]*1.20,harmLab[2]*1.20]
    const rimRgb=oklabToRgb(...rimLab)
    const sOff=seed+k*37

    for(let y=0;y<wh;y++){
      const v=(y+.5)/wh
      for(let x=0;x<ww;x++){
        const i=y*ww+x
        const env=edgeEnv[y*ww+x]
        const d=distSoft[i]
        if(d<0.14)continue
        const u=(x+.5)/ww
        // 湿边色素沉积仅在画心内部色层边缘触发，最外缘随 env 自然柔和渐隐进留白
        const edgeBand=Math.exp(-Math.pow((d-0.30)/0.10,2))*smoothstep(0.18,0.68,env)
        const gran=(vnoise(u*30,v*30,128,sOff+17)-0.5)*0.12+(hash2(x,y,sOff)-0.5)*0.06
        const innerFade=smoothstep(0.14,0.48,d)*smoothstep(0.05,0.42,env)
        const pigAlpha=clamp01((washAlpha*innerFade*(0.90+gran)+edgeBand*0.24))
        if(pigAlpha<0.015)continue

        const wRim=edgeBand*0.58
        const rCol=(baseRgb[0]*(1-wRim)+rimRgb[0]*wRim)/255
        const gCol=(baseRgb[1]*(1-wRim)+rimRgb[1]*wRim)/255
        const bCol=(baseRgb[2]*(1-wRim)+rimRgb[2]*wRim)/255

        const mR=1-pigAlpha*(1-rCol)
        const mG=1-pigAlpha*(1-gCol)
        const mB=1-pigAlpha*(1-bCol)
        accR[i]*=mR;accG[i]*=mG;accB[i]*=mB
        accCov[i]=1-(1-accCov[i])*(1-pigAlpha)
      }
    }
  }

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

  const scaled=await sharp(rgba,{raw:{width:ww,height:wh,channels:4}})
    .resize(cw,ch,{fit:'fill',kernel:'cubic'}).png().toBuffer()
  const canvas=createCanvas(cw,ch),ctx=canvas.getContext('2d')
  ctx.drawImage(await loadImage(scaled),0,0,cw,ch)

  // 微细矿物颗粒轻点（限有水彩着墨区）
  const imgData=ctx.getImageData(0,0,cw,ch),px=imgData.data
  const s=seed^0x9182
  for(let y=0;y<ch;y+=2)for(let x=0;x<cw;x+=2){
    const o=(y*cw+x)*4
    if(px[o+3]>42&&hash2(x,y,s)>0.92){
      const d=14
      px[o]=Math.max(0,px[o]-d);px[o+1]=Math.max(0,px[o+1]-d);px[o+2]=Math.max(0,px[o+2]-d)
    }
  }
  ctx.putImageData(imgData,0,0)

  // 淡墨勾勒轮廓（钢笔/毛笔淡墨线叠加于没骨水彩之上，极大增强半具象神韵）
  if(featureLines.length){
    const fullBox=fitArtRect(cw,ch,aspectRatio,0.065,0.072)
    const inkCol=oklabToRgb(...[clamp(semantic6.shadow[0]*0.82,0.12,0.34),semantic6.shadow[1]*0.4,semantic6.shadow[2]*0.4])
    const inkAlpha=[0.24,0.36,0.50,0.64,0.76][recipe.fidelity-1]
    const inkW=Math.max(0.75,Math.min(fullBox.w,fullBox.h)*([0.0014,0.0016,0.0018,0.0016,0.0015][recipe.fidelity-1]))
    ctx.save()
    ctx.lineCap='round'
    ctx.lineJoin='round'
    for(const ln of featureLines){
      if(ln.pts.length<2)continue
      ctx.strokeStyle=rgbRgba(inkCol,inkAlpha*clamp(0.45+ln.weight*0.65,0.35,1))
      ctx.lineWidth=inkW*(0.65+ln.weight*0.6)
      ctx.beginPath()
      ctx.moveTo(fullBox.x+ln.pts[0][0]*fullBox.w,fullBox.y+ln.pts[0][1]*fullBox.h)
      for(let i=1;i<ln.pts.length-1;i++){
        const mx=(ln.pts[i][0]+ln.pts[i+1][0])*0.5,my=(ln.pts[i][1]+ln.pts[i+1][1])*0.5
        ctx.quadraticCurveTo(fullBox.x+ln.pts[i][0]*fullBox.w,fullBox.y+ln.pts[i][1]*fullBox.h,fullBox.x+mx*fullBox.w,fullBox.y+my*fullBox.h)
      }
      ctx.lineTo(fullBox.x+ln.pts.at(-1)[0]*fullBox.w,fullBox.y+ln.pts.at(-1)[1]*fullBox.h)
      ctx.stroke()
    }
    ctx.restore()
  }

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
      fidelity:recipe.fidelity,
      paletteMode:recipe.palette,
      cx:analysis.cx,
      cy:analysis.cy,
      hSplit:analysis.hSplit,
      vSplit:analysis.vSplit
    }
  }
}
