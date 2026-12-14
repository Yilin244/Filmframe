import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
import { themes } from './theme.mjs'
export function logoPath(a,o){
  if(o.logo==='none')return
  const key=o.logo.toLowerCase()
  if(key!=='auto'&&fs.existsSync(o.logo)&&fs.statSync(o.logo).isFile())return path.resolve(o.logo)
  let names=[]
  if(o.logoDir){
    try{names=fs.readdirSync(o.logoDir,{withFileTypes:true}).filter(e=>e.isFile()&&/\.(png|webp)$/i.test(e.name)).map(e=>e.name)}
    catch(e){if(!['ENOENT','ENOTDIR','EACCES'].includes(e.code))throw e}
  }
  const match=f=>path.parse(f).name.toLowerCase().replace(/[-_]logo.*$/,'')
  const camera=[a.exif.make,a.exif.model,a.exif.lens].filter(Boolean).join(' ').toLowerCase()
  const file=names.sort((a,b)=>match(b).length-match(a).length).find(f=>key==='auto'?camera.includes(match(f)):match(f)===key||f.toLowerCase()===key)
  if(file)return path.resolve(o.logoDir,file)
  if(key!=='auto')throw Error('未知 Logo '+o.logo+'，请指定 logoDir 或文件路径')
}
export async function logoImage(file,maxW,maxH,o){
  const {data,info}=await sharp(file).ensureAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true})
  const w=info.width,h=info.height,bg=[...data.subarray(0,3)]
  let alpha=false
  for(let i=3;i<data.length;i+=4)if(data[i]<245){alpha=true;break}
  let sum=0,weight=0,x0=w,y0=h,x1=-1,y1=-1
  for(let i=0;i<data.length;i+=4){
    if(!alpha)data[i+3]=Math.min(255,Math.max(...bg.map((v,j)=>Math.abs(v-data[i+j])))*1.8)
    const a=data[i+3]
    if(a>8){const x=(i/4)%w,y=Math.floor(i/4/w);x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1)}
    sum+=(.2126*data[i]+.7152*data[i+1]+.0722*data[i+2])*a;weight+=a
  }
  if(x1<x0)return
  const theme=themes[o.theme], rgb=o.logoTone==='dark'?themes.chalk.silver:theme.silver
  const tint=o.logoTone!=='original'||(o.theme==='obsidian'&&sum/weight<80)
  for(let i=0;i<data.length;i+=4){
    if(tint)for(let j=0;j<3;j++)data[i+j]=rgb[j]
    data[i+3]=Math.round(data[i+3]*theme.opacity)
  }
  return sharp(data,{raw:{width:w,height:h,channels:4}}).extract({left:x0,top:y0,width:x1-x0+1,height:y1-y0+1})
    .resize(maxW,maxH,{fit:'inside'}).png().toBuffer({resolveWithObject:true})
}
