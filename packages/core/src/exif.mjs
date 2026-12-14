import exifr from 'exifr'
import sharp from 'sharp'
import path from 'node:path'
import { filmStock,hasBorder } from './film-detect.mjs'
export async function inspectImage(file,o={}){
  const groups=o.chapterGroups||[]
  file=path.resolve(file)
  const m=await sharp(file,{limitInputPixels:false}).metadata()
  const tags=await exifr.parse(file,{translateValues:false,reviveValues:false,gps:true}).catch(()=>null) || {}
  const rotated=(m.orientation||1)>=5
  const parts=path.dirname(file).split(path.sep), group=parts.find(s=>groups.includes(s))||''
  const stock=filmStock(path.dirname(file),o.filmStock),film=!!stock||group===groups[2]||o.preset==='film_6x7_archive'
  const parent=parts.at(-1)||'', locationHint=parent&&!groups.includes(parent)&&!filmStock(parent)?parent:path.parse(file).name.split(/[_#]/)[0]
  const shutter=tags.ExposureTime
  const exif=Object.fromEntries(Object.entries({make:tags.Make,model:tags.Model,lens:tags.LensModel,
    focalLength:tags.FocalLength && tags.FocalLength+'mm',focalLength35:tags.FocalLengthIn35mmFormat,
    aperture:tags.FNumber && 'f/'+tags.FNumber,shutter:shutter && (shutter<1?'1/'+Math.round(1/shutter):shutter)+'s',
    iso:tags.ISO,dateTimeOriginal:typeof tags.DateTimeOriginal==='string' ? tags.DateTimeOriginal.replace(/^(\d{4}):(\d\d):(\d\d) /,'$1-$2-$3T')+(tags.OffsetTimeOriginal||'') : undefined,
    latitude:tags.latitude,longitude:tags.longitude}).filter(([,v])=>v!==undefined&&v!==null))
  return {path:file,width:rotated?m.height:m.width,height:rotated?m.width:m.height,orientation:m.orientation||1,
    group,film,filmStock:stock,rawBorder:!!o.rawBorder||(film&&await hasBorder(file)),locationHint,exif}
}
function encodeIfd(items,baseOffset){
  const sorted=[...items].sort((a,b)=>a.id-b.id)
  const dirSize=2+sorted.length*12+4
  let dataPos=baseOffset+dirSize
  const dir=Buffer.alloc(dirSize),extras=[]
  dir.writeUInt16LE(sorted.length,0)
  sorted.forEach((item,idx)=>{
    const p=2+idx*12
    dir.writeUInt16LE(item.id,p)
    dir.writeUInt16LE(item.type,p+2)
    dir.writeUInt32LE(item.count,p+4)
    if(item.bytes.length<=4){
      item.bytes.copy(dir,p+8)
    }else{
      dir.writeUInt32LE(dataPos,p+8)
      const pad=item.bytes.length%2
      const chunk=pad?Buffer.concat([item.bytes,Buffer.alloc(1)]):item.bytes
      extras.push(chunk);dataPos+=chunk.length
    }
  })
  return {buffer:Buffer.concat([dir,...extras]),endOffset:dataPos}
}
function asciiEntry(id,str){
  const bytes=Buffer.from(String(str).replace(/\0/g,'')+'\0','utf8')
  return {id,type:2,count:bytes.length,bytes}
}
function u16Entry(id,val){const b=Buffer.alloc(2);b.writeUInt16LE(val,0);return {id,type:3,count:1,bytes:b}}
function u32Entry(id,val){const b=Buffer.alloc(4);b.writeUInt32LE(val,0);return {id,type:4,count:1,bytes:b}}
function rationalEntry(id,num,den){const b=Buffer.alloc(8);b.writeUInt32LE(num,0);b.writeUInt32LE(den,4);return {id,type:5,count:1,bytes:b}}
function parseShutter(s){
  if(!s)return null
  const clean=String(s).replace(/s$/i,'').trim()
  const frac=/^(\d+)\/(\d+)$/.exec(clean)
  if(frac&&+frac[2]>0)return [+frac[1],+frac[2]]
  const num=Number(clean)
  return Number.isFinite(num)&&num>0?[Math.max(1,Math.round(num*1000)),1000]:null
}
function buildCompactExif(w,h,meta={}){
  const rootItems=[u32Entry(256,w),u32Entry(257,h),u16Entry(274,1)]
  if(meta.make)rootItems.push(asciiEntry(271,meta.make))
  if(meta.model)rootItems.push(asciiEntry(272,meta.model))
  const subItems=[u32Entry(40962,w),u32Entry(40963,h)]
  const sh=parseShutter(meta.shutter)
  if(sh)subItems.push(rationalEntry(33434,sh[0],sh[1]))
  const ap=meta.aperture&&Number(String(meta.aperture).replace(/^f\//i,''))
  if(Number.isFinite(ap)&&ap>0)subItems.push(rationalEntry(33437,Math.round(ap*10),10))
  if(Number.isFinite(meta.iso)&&meta.iso>0)subItems.push(meta.iso<=65535?u16Entry(34855,Math.round(meta.iso)):u32Entry(34855,Math.round(meta.iso)))
  if(meta.dateTimeOriginal){
    const dt=String(meta.dateTimeOriginal).replace(/^(\d{4})-(\d\d)-(\d\d)T(\d\d:\d\d:\d\d).*$/,'$1:$2:$3 $4')
    if(/^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d$/.test(dt))subItems.push(asciiEntry(36867,dt))
  }
  const fl=meta.focalLength&&Number(String(meta.focalLength).replace(/mm$/i,''))
  if(Number.isFinite(fl)&&fl>0)subItems.push(rationalEntry(37386,Math.round(fl*10),10))
  if(meta.lens)subItems.push(asciiEntry(42036,meta.lens))
  const header=Buffer.from([73,73,42,0,8,0,0,0])
  // First pass computes IFD0 endOffset so SubIFD offset is exact
  const placeholderRoot=[...rootItems,u32Entry(34665,0)]
  const subOffset=encodeIfd(placeholderRoot,8).endOffset
  const root=encodeIfd([...rootItems,u32Entry(34665,subOffset)],8)
  const sub=encodeIfd(subItems,subOffset)
  const body=Buffer.concat([header,root.buffer,sub.buffer])
  const prefix=Buffer.from([255,225,0,0,69,120,105,102,0,0])
  prefix.writeUInt16BE(body.length+8,2)
  return Buffer.concat([prefix,body])
}
// Append revised TIFF directories. Original value offsets, GPS, MakerNote and lens data stay valid.
// The new IFD0 omits the obsolete embedded thumbnail. Falls back cleanly if APP1 exceeds 64KB or is malformed.
export function outputExif(input,w,h,fallbackMeta={},warnings=[]){
  try{
    let t=input?.subarray(input.subarray(0,4).toString()==='Exif'?6:0)
    if(!t || !['II','MM'].includes(t.toString('ascii',0,2)))t=Buffer.from([73,73,42,0,8,0,0,0,0,0,0,0,0,0])
    const le=t[0]===73,u16=le?'readUInt16LE':'readUInt16BE',u32=le?'readUInt32LE':'readUInt32BE'
    const put16=le?'writeUInt16LE':'writeUInt16BE',put32=le?'writeUInt32LE':'writeUInt32BE'
    function entries(offset){
      const list=new Map()
      if(offset){
        if(offset+2>t.length)throw Error('EXIF 目录损坏')
        for(let n=t[u16](offset),i=0;i<n;i++){
          const p=offset+2+i*12;if(p+12>t.length)throw Error('EXIF 目录损坏')
          list.set(t[u16](p),Buffer.from(t.subarray(p,p+12)))
        }
      }
      return list
    }
    function set(map,id,value,type=4){
      const row=Buffer.alloc(12);row[put16](id);row[put16](type,2);row[put32](1,4);row[type===3?put16:put32](value,8);map.set(id,row)
    }
    const root=entries(t[u32](4)), sub=entries(root.get(34665)?.[u32](8))
    set(sub,40962,w);set(sub,40963,h)
    set(root,256,w);set(root,257,h);set(root,274,1,3)
    function encode(map){
      const b=Buffer.alloc(6+map.size*12);b[put16](map.size)
      ;[...map].sort(([a],[c])=>a-c).forEach(([,r],i)=>r.copy(b,2+i*12))
      return b
    }
    const subDir=encode(sub),pos=t.length+(t.length%2)
    set(root,34665,pos)
    const buf=Buffer.concat([Buffer.from(t),Buffer.alloc(pos-t.length),subDir,encode(root)])
    buf[put32](pos+subDir.length,4)
    const size=buf.length+8
    if(size>65535){
      warnings.push('原图 EXIF 超过 JPEG 64KB 容量上限，已安全精简为标准拍摄元数据并重置 Orientation=1')
      return buildCompactExif(w,h,fallbackMeta)
    }
    const prefix=Buffer.from([255,225,0,0,69,120,105,102,0,0]);prefix.writeUInt16BE(size,2)
    return Buffer.concat([prefix,buf])
  }catch{
    warnings.push('原图 EXIF 目录异常，已安全重建标准拍摄元数据并重置 Orientation=1')
    return buildCompactExif(w,h,fallbackMeta)
  }
}
