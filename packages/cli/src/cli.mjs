import {parseArgs} from 'node:util'
import fs from 'node:fs/promises'
import path from 'node:path'
import {inspect,execute,makePlan,makeSpread,exportMatte,savePlan,defaults} from '@filmframe/core'
export async function cli(argv){
  const [command,...args]=argv
  const opts={out:{type:'string',short:'o'}}
  for(const key of 'profile deliver-profiles preset theme style bg video-scale video-base master-canvas master-max-edge wide-threshold tall-threshold max-video-upscale video-max-long-edge caption show-meta logo logo-tone film-stock flash-fit concurrency sizes ratio frame-no frame-start tag quality editorial-map work-title art-location art-date art-notes art-edge art-style art-extend art-paper art-decor art-brush-scale art-abstraction art-impasto art-chroma abstract-style abstract-layout abstract-density abstract-fidelity abstract-palette abstract-paper font-dir logo-dir film-camera-label chapter-groups tag-rules'.split(' '))opts[key]={type:'string'}
  for(const key of 'progressive transparent-outer preserve-icc no-preserve-icc raw-border wide-also-letterbox tall-also-letterbox selected-gallery with-exif no-exif editorial-gear art-color-labels abstract-show-palette no-abstract-show-palette force dry-run json help'.split(' '))opts[key]={type:'boolean'}
  const {values,positionals,tokens}=parseArgs({args,options:opts,allowPositionals:true,tokens:true})
  if(values.help||['--help','-h',undefined].includes(command))return 'filmframe render|chapter|inspect <input> / plan <input> -o plan.json / execute plan.json / spread <a> <b> [c] / matte [--sizes WxH,...]\n'+Object.keys(opts).map(k=>'--'+k).join(' ')+'\n--deliver-profiles <list> 多档组合导出（如 video,master,abstract）\n--editorial-map <JSON> 启用白底画册：器材小图与逐图抽象图形（仅柔白实底生效）\n--profile art 艺术档：母版照常输出，另出照片 1:1 + 厚涂油画纸本明信片；--art-paper <linen|postcard|album|cotton|xuan>（默认 linen） · --art-decor <rich|minimal>（默认 rich） · --art-location/--art-date/--art-notes 写文字版块\n--art-style <1..5> 涂抹写意强度（默认 3） · --art-extend <0..4> 景物破界延展（默认 2） · 微调：--art-brush-scale <0.5..2.0> --art-abstraction <0..100> --art-impasto <0..100> --art-chroma <0..100>\n--profile abstract 独立离线抽象画画册档（photos 1:1 直通；若映射绑定透明 PNG/WebP 则自动覆写）：--abstract-style <woodblock|swiss|topo|mineral> --abstract-layout <asymmetric|monograph|gallery> --abstract-density <1..5> --abstract-fidelity <1..5> --abstract-palette <faithful|muted|mineral> --abstract-paper <chalk|warm_cotton|gallery_grey> --[no-]abstract-show-palette'
  const {out,json,help,ratio,sizes,...params}=values
  const o=Object.fromEntries(Object.entries(params).map(([k,v])=>[k.replace(/-([a-z])/g,(_,c)=>c.toUpperCase()),v]))
  for(const token of tokens){
    if(token.kind==='option' && ['with-exif','no-exif'].includes(token.name))o.withExif=token.name==='with-exif'
    if(token.kind==='option' && ['preserve-icc','no-preserve-icc'].includes(token.name))o.preserveIcc=token.name==='preserve-icc'
    if(token.kind==='option' && ['abstract-show-palette','no-abstract-show-palette'].includes(token.name))o.abstractShowPalette=token.name==='abstract-show-palette'
  }
  delete o.noExif
  delete o.noPreserveIcc
  delete o.noAbstractShowPalette
  const dry=o.dryRun;delete o.dryRun
  const [input]=positionals
  if(o.chapterGroups)o.chapterGroups=o.chapterGroups.split(',')
  if(o.tagRules)o.tagRules=JSON.parse(o.tagRules)
  if(command==='matte'){
    if(positionals.length)throw Error('matte 不接受输入照片')
    return exportMatte(out,ratio,sizes,dry)
  }
  if(!input||command!=='spread'&&positionals.length!==1)throw Error('请提供输入路径')
  if(command==='inspect')return inspect(input,o)
  if(command==='execute'){
    const plan=JSON.parse(await fs.readFile(input,'utf8').then(s=>s.replace(/^\uFEFF/,'')));if(out)plan.output=path.resolve(out)
    return execute(plan,o,dry,{planDir:path.dirname(path.resolve(input))})
  }
  if(command==='spread')return execute(makeSpread(positionals,o,out),{},dry)
  if(!['plan','render','chapter'].includes(command))throw Error('未知子命令 '+command)
  const listing=command==='plan'&&await fs.readdir(input).catch(()=>[])
  const chapter=command==='chapter'||listing&&(o.chapterGroups||defaults.chapterGroups).some(g=>listing.includes(g))
  const plan=await makePlan(input,o,command==='plan'?undefined:out,chapter)
  if(command==='plan')return dry?plan:savePlan(plan,out)
  return execute(plan,{},dry)
}
