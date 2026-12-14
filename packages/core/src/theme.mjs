import { GlobalFonts } from '@napi-rs/canvas'
import { existsSync,readFileSync,statSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'

import {AsyncLocalStorage} from 'node:async_hooks'
import {createHash} from 'node:crypto'
const bundled=fileURLToPath(new URL('../../../assets/fonts/',import.meta.url))
const systems=process.platform==='win32'?[path.join(process.env.WINDIR||'C:/Windows','Fonts')]:
 process.platform==='darwin'?['/System/Library/Fonts','/System/Library/Fonts/Supplemental','/Library/Fonts',path.join(os.homedir(),'Library/Fonts')]:
 ['/usr/share/fonts','/usr/share/fonts/truetype/dejavu','/usr/share/fonts/opentype/noto','/usr/share/fonts/truetype/noto']
const families={
  FFInter:['Inter-Regular.ttf','bahnschrift.ttf','segoeui.ttf','Arial.ttf','DejaVuSans.ttf'],
  FFInterMedium:['Inter-Medium.ttf','segoeui.ttf','Arial.ttf','DejaVuSans.ttf'],
  FFInterSemi:['Inter-SemiBold.ttf','segoeui.ttf','Arial Bold.ttf','DejaVuSans-Bold.ttf'],
  FFMono:['SourceCodePro-Regular.ttf','consola.ttf','Menlo.ttc','DejaVuSansMono.ttf'],
  FFSerif:['NotoSerifSC-VF.ttf','Source Han Serif SC Heavy (TrueType).ttf','simsun.ttc','Songti.ttc','NotoSerifCJK-Regular.ttc','DejaVuSerif.ttf'],
  FFSans:['NotoSansSC-VF.ttf','Noto Sans SC Medium (TrueType).otf','msyh.ttc','PingFang.ttc','NotoSansCJK-Regular.ttc','DejaVuSans.ttf']
}
// Canvas uses one native registry. Never remove a family while another render
// might be using it. User files get content-addressed aliases scoped to the job.
const active=new AsyncLocalStorage()
const registered=new Map(),byPaths=new WeakMap()
export function configureFonts(fontDir){
  const dirs=[fontDir,process.env.FILMFRAME_FONT_DIR,process.resourcesPath&&path.join(process.resourcesPath,'assets/fonts'),bundled,...systems].filter(Boolean)
  const files={},aliases={}
  for(const [alias,names] of Object.entries(families)){
    for(const dir of dirs){
      for(const name of names){
        const file=path.resolve(dir,name)
        if(!existsSync(file))continue
        try{
          const st=statSync(file)
          if(!st.isFile())continue
          const key=[alias,file,st.size,st.mtimeMs,st.ctimeMs].join('|')
          let family=registered.get(key)
          if(!family){
            const buf=readFileSync(file)
            family=alias+'_'+createHash('sha256').update(buf).digest('hex').slice(0,16)
            if(!GlobalFonts.register(buf,family))continue
            registered.set(key,family)
          }
          files[alias]=file;aliases[alias]=family
          break
        }catch{ /* inaccessible file: try another family or the bundled fallback */ }
      }
      if(files[alias])break
    }
    if(!files[alias])throw Error('缺少字体 '+alias+'，请将 '+names[0]+' 放入 assets/fonts 或指定 fontDir')
  }
  byPaths.set(files,aliases)
  return files
}
export const fonts=configureFonts()
export const withFonts=(sources,fn)=>active.run(byPaths.get(sources),fn)
export const fontSpec=spec=>spec.replace(/FF(?:InterMedium|InterSemi|Inter|Mono|Serif|Sans)\b/g,
  alias=>(active.getStore()||byPaths.get(fonts))[alias])
export const themes={
  obsidian:{paper:'#0B0D10',title:'#D9DEE5',meta:'#8C96A4',line:'rgba(255,255,255,.13)',rule:'rgba(255,255,255,.18)',silver:[208,213,220],opacity:.74},
  chalk:{paper:'#ECEEF0',title:'#1D2228',meta:'#5A6370',line:'rgba(15,20,28,.12)',rule:'rgba(20,25,32,.20)',silver:[38,43,50],opacity:.80}
}
