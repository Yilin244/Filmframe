import sharp from 'sharp'
import fs from 'node:fs/promises'
const samples=new Map()

// All sampling takes place after orientation, subject extraction and conversion
// to sRGB. No center crop. Distances and clusters are in OKLab.
const linear=Array.from({length:256},(_,n)=>n<=10?n/3294.6:((n/255+.055)/1.055)**2.4)
function lab([R,G,B]){
  const r=linear[R],g=linear[G],b=linear[B]
  const l=Math.cbrt(.41222147*r+.53633254*g+.05144599*b)
  const m=Math.cbrt(.2119035*r+.6806995*g+.107397*b)
  const s=Math.cbrt(.08830246*r+.28171884*g+.6299787*b)
  return [.210454*l+.793618*m-.004072*s,1.977998*l-2.428592*m+.450594*s,.025904*l+.782772*m-.808676*s]
}
const distance=(a,b)=>Math.hypot(.75*(a[0]-b[0]),a[1]-b[1],a[2]-b[2])
function nameOf([r,g,b],light){
  const diff=Math.max(r,g,b)-Math.min(r,g,b)
  const tone=light<.36?'Deep':light<.55?'Dark':light<.72?'Soft':'Pale'
  const hue=diff<13?'Grey':r>=g&&r>=b?b>g?'Rose':g-b>diff*.64?'Gold':light<.54?'Umber':'Ochre':
    g>=r&&g>=b?b>r?'Teal':'Olive':r>g?'Violet':g-r>diff*.62?'Cyan':'Blue'
  return tone+' '+hue
}
const median=values=>values.sort((a,b)=>a-b)[values.length>>1]
const channels=[0,1,2]
const point=(i,w,h)=>[(i%w+.5)/w,(Math.floor(i/w)+.5)/h]
export async function paletteOf(file,rect,hint){
  const st=await fs.stat(file)
  const cacheKey=JSON.stringify([file,st.size,st.mtimeMs,st.ctimeMs,rect])
  let sample=samples.get(cacheKey)
  if(!sample){
  const source=()=>{let p=sharp(file,{limitInputPixels:false}).autoOrient()
    if(rect)p=p.extract(rect)
    return p.removeAlpha().toColourspace('srgb')}
  const {data,info:{width:w,height:h}}=await source().resize(1152,1152,{fit:'inside',withoutEnlargement:true}).raw().toBuffer({resolveWithObject:true})
  const bins=new Map(),N=w*h,keys=new Uint16Array(N)
  const key=i=>(data[3*i]>>4)*256+(data[3*i+1]>>4)*16+(data[3*i+2]>>4)
  for(let i=0;i<N;i++)keys[i]=key(i)
  for(let i=0;i<N;i++){
    const k=keys[i]
    let c=bins.get(k)
    if(!c){c={n:0,linked:0,index:i,sum:[0,0,0]};bins.set(k,c)}
    c.n++
    for(let j=0;j<3;j++)c.sum[j]+=data[i*3+j]
    // A coherent neighbourhood beats isolated bright dust or JPEG ringing.
    if(i%w>0&&i%w<w-1&&i>=w&&i<N-w&&(Number(keys[i-1]===k)+Number(keys[i+1]===k)+Number(keys[i-w]===k)+Number(keys[i+w]===k))>=3){
      c.linked++
      if(!c.best||keys[i+w+1]===k&&keys[i-w-1]===k&&c.best<2){
        c.index=i;c.best=keys[i+w+1]===k&&keys[i-w-1]===k?2:1
      }
    }
  }
  const clusters=[...bins.values()].map(c=>{
    const rgb=c.sum.map(v=>Math.round(v/c.n))
    return {rgb,lab:lab(rgb),n:c.n,linked:c.linked,uv:point(c.index,w,h)}
  }).sort((a,b)=>a.lab[0]-b.lab[0])
  const pick=(list,score)=>list.reduce((a,b)=>score(a)>=score(b)?a:b)
  const pool=clusters.filter(c=>c.n>=Math.max(2,N*.0003))
  const major=pool.length?pool:clusters
  const quantile=q=>{let n=0;return (clusters.find(c=>(n+=c.n)>=N*q)||clusters.at(-1)).lab[0]}
  const targets=[.11,.50,.89].map(quantile)
  const primary=targets.map(t=>pick(major,c=>Math.log1p(c.n)*.013-Math.abs(t-c.lab[0])).lab)
  sample={clusters,N,major,targets,primary}
  if(samples.size>=8)samples.delete(samples.keys().next().value)
  samples.set(cacheKey,sample)
  }
  const {clusters,N,major,targets,primary}=sample
  const pick=(list,score)=>list.reduce((a,b)=>score(a)>=score(b)?a:b)
  let accent
  if(hint){
    const meta=await sharp(file,{limitInputPixels:false}).metadata()
    const {width,height}=rect||meta.autoOrient
    const side=Math.max(1,Math.min(31,Math.round(Math.min(width,height)*.0035),width,height))
    const left=Math.min(width-side,Math.max(0,Math.round(hint[0]*width-side/2))),top=Math.min(height-side,Math.max(0,Math.round(hint[1]*height-side/2)))
    const region={left:left+(rect?.left||0),top:top+(rect?.top||0),width:side,height:side}
    const raw=await sharp(file,{limitInputPixels:false}).autoOrient().extract(region).removeAlpha().toColourspace('srgb').raw().toBuffer()
    const rgb=channels.map(j=>median(Array.from({length:side*side},(_,i)=>raw[3*i+j])))
    accent={rgb,lab:lab(rgb),uv:hint,region,method:'local-median'}
  }else{
    const local=clusters.filter(c=>c.linked>=Math.max(4,N*.000012))
    accent=pick(local.length?local:major,c=>Math.min(...primary.map(a=>distance(a,c.lab)))+
      1.45*Math.hypot(c.lab[1],c.lab[2])+.009*Math.log1p(c.linked))
    accent={...accent,method:'connected-bin'}
  }
  const chosen=[accent]
  for(const t of targets){
    const best=pick(major,c=>{
      const sep=Math.min(...chosen.map(a=>distance(a.lab,c.lab)))
      return Math.log1p(c.n)*.012-Math.abs(t-c.lab[0])*.83+Math.min(.115,sep)*1.8
    })
    chosen.push(best)
  }
  const palette=[...chosen.slice(1).sort((a,b)=>a.lab[0]-b.lab[0]),accent]
  const count=[0,0,0,0]
  for(const c of clusters){
    const ds=palette.map(o=>distance(o.lab,c.lab))
    count[ds.indexOf(Math.min(...ds))]+=c.n
  }
  const names=new Set()
  return palette.map((c,i)=>{
    const stem=nameOf(c.rgb,c.lab[0]);let name=stem,n=2
    while(names.has(name))name=stem+' '+n++
    names.add(name)
    return {role:['shadow','mid','light','accent'][i],hex:'#'+Buffer.from(c.rgb).toString('hex').toUpperCase(),
      name,share:+(count[i]/N).toFixed(6),pixels:count[i],samples:N,uv:c.uv,method:c.method||'tonal-bin',...(c.region?{region:c.region}:{})}
  })
}
