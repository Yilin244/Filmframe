import {protocol} from 'electron'
import path from 'node:path'
import fs from 'node:fs/promises'
import {createHash} from 'node:crypto'
import type {Pool} from './worker-host'
export const mediaUrl=(p:string,thumb=false)=>'filmframe-media://'+(thumb?'thumb':'preview')+'?path='+encodeURIComponent(p)+(thumb?'&size=480':'')
const mime:Record<string,string>={'.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg','.tif':'image/tiff','.tiff':'image/tiff'}
const inside=(root:string,f:string)=>{const rel=path.relative(root,f);return !!rel&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel)&&rel!=='..'}
export class Media{
  readonly imported=new Map<string,string>()
  readonly preview:string
  readonly thumbs:string
  private pending=new Map<string,Promise<string>>()
  output=''
  constructor(root:string,private pool:Pool){
    this.preview=path.join(root,'filmframe-previews')
    this.thumbs=path.join(root,'filmframe-thumbs')
  }
  async grant(p:string){this.imported.set(path.resolve(p),await fs.realpath(p))}
  async allowed(p:string){
    if(!path.isAbsolute(p)||!mime[path.extname(p).toLowerCase()])return false
    const file=await fs.realpath(p).catch(()=>'')
    if(!file)return false
    if(this.imported.get(path.resolve(p))===file)return true
    if(inside(this.preview,file))return true
    return !!this.output&&inside(this.output,file)
  }
  async prune(){
    const items=(await Promise.all([this.preview,this.thumbs].map(async dir=>Promise.all(
      (await fs.readdir(dir)).map(async name=>{
        const f=path.join(dir,name)
        if(!/^[a-f0-9-]{32,64}\.(jpg|png|webp)$/.test(name))return
        const stat=await fs.lstat(f).catch(()=>null)
        return stat?.isFile()?{f,bytes:stat.size,t:stat.mtimeMs}:undefined
      }))))).flat().filter(x=>x!==undefined).sort((a,b)=>b.t-a.t)
    let size=0
    for(const item of items)if((size+=item.bytes)>200*1024*1024)await fs.unlink(item.f).catch(()=>{})
  }
  async init(){
    for(const dir of [this.preview,this.thumbs]){
      await fs.mkdir(dir,{recursive:true})
      if((await fs.lstat(dir)).isSymbolicLink())throw Error('临时缓存目录无效')
    }
    await this.prune()
    protocol.handle('filmframe-media',async request=>{
      try{
        const url=new URL(request.url),p=url.searchParams.get('path')||''
        if(request.method!=='GET'||!['thumb','preview'].includes(url.host)||!await this.allowed(p))return new Response(null,{status:403})
        let file=await fs.realpath(p)
        const original=this.imported.get(path.resolve(p))
        if(original&&file!==original)return new Response(null,{status:403})
        if(url.host==='thumb'){
          const size=Number(url.searchParams.get('size')||480)
          if(!Number.isInteger(size)||size<32||size>4096)return new Response(null,{status:400})
          const stat=await fs.stat(file)
          const key=createHash('sha256').update(JSON.stringify([file,stat.mtimeMs,size])).digest('hex')
          const dest=path.join(this.thumbs,key+'.webp')
          if(!(await fs.lstat(dest).catch(()=>null))?.isFile()){
            if(!this.pending.has(dest))this.pending.set(dest,this.pool.thumbnails.run('thumb',{file,dest,size}).finally(()=>this.pending.delete(dest)))
            await this.pending.get(dest)
          }
          file=dest
        }
        const bytes=await fs.readFile(file)
        if(inside(this.preview,file)||inside(this.thumbs,file)){
          const now=new Date()
          await fs.utimes(file,now,now).catch(()=>{})
          void this.prune().catch(()=>{})
        }
        return new Response(new Uint8Array(bytes),{headers:{'Content-Type':mime[path.extname(file).toLowerCase()],'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}})
      }catch{return new Response(null,{status:404})}
    })
  }
}
