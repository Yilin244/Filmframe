import fs from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {createHash} from 'node:crypto'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {inspectImage} from './exif.mjs'
import {aspect,dimensions,layout} from './layout.mjs'
import {defaults} from './presets/index.mjs'
import {captionFor} from './overlay.mjs'
import {withFonts,configureFonts} from './theme.mjs'
import {logoPath} from './logos.mjs'
import {renderProfile,atomic,matte,editorialPreview} from './renderer.mjs'
import {loadEditorialMap,prepareEditorial,editorialRecognition,editorialOrBaseLayout,EDITORIAL_IMPL} from './editorial.mjs'
import {renderArt,artLayout} from './art.mjs'
import {resolveArtRecipe} from './document/art-presets.mjs'
import {deliveryProfiles} from './document/actions.mjs'
import {resolveAbstractRecipe} from './document/abstract-presets.mjs'
import {abstractLayout,renderAbstract,ABSTRACT_IMPL} from './abstract-render.mjs'
import {preview} from './preview.mjs'
import {lockOutput} from './output.mjs'
const digest=value=>createHash('sha256').update(value).digest('hex')
export async function hashFile(file){
  const h=createHash('sha256')
  for await(const chunk of createReadStream(file))h.update(chunk)
  return h.digest('hex')
}
const exists=async f=>fs.access(f).then(()=>true,()=>false)
import {checkOptions,visualOptions} from './schema.mjs'
export {checkOptions}
export function recommended(a,o){
  if(a.film||a.rawBorder)return 'film_6x7_archive'
  return aspect(a.width/a.height,o)==='standard'&&a.width/a.height<.95?'vertical_dark_blur':'gallery_card'
}
export async function inspect(file,opt){
  const o=checkOptions(opt),a=await inspectImage(file,o),rec=recommended(a,o)
  return {...a,ratio:a.width/a.height,aspectClass:aspect(a.width/a.height,o),recommendedPreset:rec,
    video:layout([a],o.preset==='auto'?rec:o.preset,'video',o),master:layout([a],o.preset==='auto'&&!a.film&&!a.rawBorder?'native_frame':o.preset==='auto'?rec:o.preset,'master',o),
    ...(o.profile==='art'?{art:artLayout(a,o)}:{}),
    ...(o.profile==='abstract'?{abstract:abstractLayout(a,o)}:{})}
}
import {formatFrameNo,frameAllocator} from './document/frames.mjs'
export {formatFrameNo}
function resolveTag(images,{tag,tagRules}){
  if(tag==='none')return ''
  if(tag!=='auto')return tag
  const stock=images.find(a=>a.filmStock)?.filmStock
  if(stock)return stock
  for(const a of images){
    const dirs=path.dirname(a.path)
    for(const rule of tagRules)if(dirs.toLowerCase().includes(rule.contains.toLowerCase()))return rule.label
  }
  return 'STILL ARCHIVE'
}
function motionFor(preset,cls,outputs){
  if(preset==='flash_montage')return 'hard_cut_flash'
  if(preset==='spread_pair'&&Object.values(outputs).some(p=>p.sequenceFrames.length>1))return 'progressive_reveal'
  if(cls==='ultra_wide')return 'pan_horizontal'
  if(cls==='ultra_tall')return 'tilt_vertical'
  return 'slow_push_in'
}
async function scan(dir,out,files){
  if(path.resolve(dir)===out || await exists(path.join(dir,'rendered-manifest.json')))return
  const entries=await fs.readdir(dir,{withFileTypes:true})
  entries.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}))
  for(const ent of entries){
    const f=path.join(dir,ent.name)
    if(ent.isDirectory()&&!['_filmframe_out','99_渲染成品','node_modules'].includes(ent.name)&&!ent.name.startsWith('.'))await scan(f,out,files)
    else if(ent.isFile()&&/\.(jpe?g|png|tiff?|webp)$/i.test(f))files.push(f)
  }
}
export async function makePlan(input,opt={},out,chapter=false){
  const o=checkOptions(opt),file=path.resolve(input),directory=(await fs.stat(file)).isDirectory(),root=directory?file:path.dirname(file)
  const planOptions=opt.editorialMap?{...opt,editorialMap:path.resolve(opt.editorialMap)}:{...opt}
  for(const k of ['artStyle','artExtend','artBrushScale','artAbstraction','artImpasto','artChroma','abstractDensity','abstractFidelity','deliverProfiles'])if(planOptions[k]!==undefined)planOptions[k]=o[k]
  if(planOptions.editorialMap)await loadEditorialMap(planOptions.editorialMap)
  const output=path.resolve(out||path.join(root,chapter?'99_渲染成品':'_filmframe_out')),files=[],jobs=[]
  if(directory && output===root)throw Error('输出根目录须与输入目录分开')
  const groups=o.chapterGroups
  if(chapter&&groups.length){
    for(const g of groups)if(await exists(path.join(root,g)))await scan(path.join(root,g),output,files)
  }else if(directory)await scan(root,output,files)
  else files.push(file)
  const list=[]
  for(const f of files)list.push(await inspectImage(f,o))
  const allocate=frameAllocator(o.frameStart)
  function add(batch,preset,more={}){
    const sources=batch.map(i=>i.path)
    const actual=preset==='auto'?recommended(batch[0],o):preset
    jobs.push({id:digest(JSON.stringify([sources,preset])).slice(0,16),sources,preset,...more,
      frameNumbers:allocate(batch,actual,{...o,preset}),resolvedTag:resolveTag(batch,o)})
  }
  let i=0
  while(i<list.length){
    const a=list[i],selected=chapter&&a.group===groups[1],pair=o.preset==='spread_pair'||((o.preset==='auto'&&(a.film||selected)||o.preset==='film_6x7_archive')&&!a.rawBorder&&a.width/a.height<.95)
    if(pair){
      let end=i+1
      while(end<list.length&&path.dirname(list[end].path)===path.dirname(a.path)&&(o.preset==='spread_pair'||!list[end].rawBorder&&list[end].width/list[end].height<.95))end++
      const n=end-i
      if(n>=2){
        const count=!a.film && n!==4 && n>=3 ? 3 : 2
        add(list.slice(i,i+count),'spread_pair',{progressive:!!(chapter||a.film||o.progressive)})
        i+=count;continue
      }
      if(o.preset==='spread_pair')throw Error('双联需要两张或三张照片')
    }
    let preset=o.preset
    if(chapter&&preset==='auto')preset=selected?'flash_montage':recommended(a,o)
    const variants=chapter?{wideAlsoLetterbox:true,tallAlsoLetterbox:true}:{}
    if(selected&&o.preset==='auto'&&preset==='flash_montage')variants.videoOnlyWhenBoth=true
    add([a],preset,variants)
    if(selected&&o.selectedGallery&&preset==='flash_montage')add([a],'gallery_card')
    i++
  }
  return {schemaVersion:'1.0',output,options:planOptions,jobs,...(chapter?{overlays:true}:{})}
}
function safeStem(text){return text.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,46)}
const moduleDir=path.dirname(fileURLToPath(import.meta.url))
async function engineVersion(){
  const files=(await fs.readdir(moduleDir)).filter(s=>s.endsWith('.mjs')).map(s=>path.join(moduleDir,s))
  const docDir=path.join(moduleDir,'document')
  files.push(...(await fs.readdir(docDir)).filter(s=>s.endsWith('.mjs')).map(s=>path.join(docDir,s)))
  files.push(path.join(moduleDir,'presets/index.mjs'),path.join(moduleDir,'../package.json'))
  return digest(JSON.stringify(await Promise.all([...files.sort()].map(hashFile))))
}
export async function preparePlan(plan,overrides={},context={}){
  const {signal,editorialMapData,planDir=process.cwd()}=context
  overrides=visualOptions(overrides)
  const options=checkOptions({...visualOptions(plan.options),...overrides}),out=path.resolve(planDir,plan.output)
  const fontSets=new Map()
  if(!Array.isArray(plan.jobs)||!plan.jobs.length)throw Error('计划中没有可渲染图片')
  const mapPath=path.resolve(planDir,options.editorialMap||'editorial-map.json')
  const map=editorialMapData||options.editorialMap?await loadEditorialMap(mapPath,{data:editorialMapData}):null
  const hashes=new Map()
  const hash=f=>{if(!hashes.has(f))hashes.set(f,hashFile(f));return hashes.get(f)}
  const entries=[], ids=new Set(), allocate=frameAllocator(options.frameStart)
  for(const job of plan.jobs){
    signal?.throwIfAborted()
    if(typeof job.id!=='string'||!/^[\w-]{1,80}$/.test(job.id)||ids.has(job.id))throw Error('计划 id 无效或重复')
    ids.add(job.id)
    const {id,sources,...params}=job,o=checkOptions({...options,...visualOptions(params),...overrides})
    if(!Array.isArray(sources)||sources.length!==(o.preset==='spread_pair'?Math.min(3,Math.max(2,sources.length)):1))throw Error('预设与照片数量不符 '+id)
    const hasExplicitDeliver=Array.isArray(o.deliverProfiles)&&o.deliverProfiles.length>0
    if(sources.length!==1&&!hasExplicitDeliver&&(o.profile==='art'||o.profile==='abstract'))throw Error('艺术/抽象画档仅支持单图 '+id)
    const images=await Promise.all(sources.map(f=>inspectImage(path.resolve(planDir,f),o))),a=images[0]
    const editorial=map?await prepareEditorial(map,images,{hashOf:hash}):null
    const per=editorial?.perImage[0]
    const preset=o.preset==='auto'?recommended(a,o):o.preset
    if(!hasExplicitDeliver&&job.videoOnlyWhenBoth&&preset==='flash_montage'&&o.profile==='both')o.profile='video'
    let targets=deliveryProfiles(o)
    const spreadWarnings=[]
    if(sources.length!==1&&hasExplicitDeliver){
      const skipped=targets.filter(p=>p==='art'||p==='abstract')
      targets=targets.filter(p=>p!=='art'&&p!=='abstract')
      if(!targets.length)throw Error('跨页任务不支持仅单图档位')
      for(const p of skipped)spreadWarnings.push('跨页任务已跳过仅支持单图的档位: '+p)
    }
    if(images.length===1){
      const title=o.workTitle??per?.entry?.workTitle
      if(title!==undefined){
        o.workTitle=title.trim()
        if(per)per.title=o.workTitle||null
      }
      if(targets.includes('art')){
        o.artGuide??=per?.entry?.guide
        o.artAccent??=per?.entry?.accent
      }
    }
    const newGate=job.frameNumbers?.length===0&&o.frameNo!=='none'&&
      ['style','preset','profile','transparentOuter','rawBorder'].some(key=>Object.hasOwn(overrides,key))
    const manualFrames=!newGate&&overrides.frameNo===undefined&&overrides.frameStart===undefined&&job.frameNo===undefined
    o.frameNumbers=allocate(images,preset,o,manualFrames?job.frameNumbers:undefined)
    o.resolvedTag=resolveTag(images,o)
    for(const k of ['fontDir','logoDir'])if(o[k])o[k]=path.resolve(planDir,o[k])
    if(o.logo&&/[\\/]/.test(o.logo))o.logo=path.resolve(planDir,o.logo)
    if(!fontSets.has(o.fontDir))fontSets.set(o.fontDir,configureFonts(o.fontDir))
    entries.push({fontSources:fontSets.get(o.fontDir),job:{...job,frameNumbers:o.frameNumbers,resolvedTag:o.resolvedTag},o,images,preset,editorial,
      targets,spreadWarnings,masterPreset:o.preset==='auto'&&!a.film&&!a.rawBorder?'native_frame':preset})
  }
  return {entries,options,out,map,hash}
}
export async function execute(plan,overrides={},dry=false,context={}){
  const {signal,onProgress}=context,start=performance.now()
  let completed=0,hits=0
  const progress=(phase,entry,warnings=[])=>onProgress?.({phase,completed,total:plan.jobs?.length||0,cacheHits:hits,
    currentJobId:entry?.job.id,currentFile:entry?.images[0].path,elapsedMs:Math.round(performance.now()-start),warnings})
  try{
    progress('preparing')
    signal?.throwIfAborted()
    const prepared=await preparePlan(plan,overrides,context)
    signal?.throwIfAborted()
    const result=await runPlan(prepared)
    if(dry)completed=plan.jobs.length
    progress('done')
    return result
  }catch(error){
    if(signal?.aborted)progress('cancelled')
    throw error
  }
  async function runPlan({entries,options,out,map,hash}){
  if(dry){
    const jobs=await Promise.all(entries.map(({job,images,preset,masterPreset,o,editorial,fontSources,targets,spreadWarnings})=>withFonts(fontSources,async()=>{
      const overview=context.letterbox===true&&targets.includes('video')
      const extra={}
      if(editorial){
        extra.editorial={map:map.file,gear:editorialRecognition(editorial)}
        if(targets.includes('video'))extra.editorial.video=await editorialPreview(images,preset,'video',o,editorial,overview)
        if(targets.includes('master'))extra.editorial.master=await editorialPreview(images,masterPreset,'master',o,editorial)
      }
      const artRecipe=targets.includes('art')?resolveArtRecipe(o):null
      const absRecipe=targets.includes('abstract')?resolveAbstractRecipe(o):null
      const absLayout=targets.includes('abstract')?abstractLayout(images[0],o):null
      const per0=editorial?.perImage?.[0],extAbs=per0?.assets?.abstract
      const absTitle=(o.workTitle??per0?.title??captionFor(images[0],o)??'').trim()
      return {...job,fontSources,workTitle:o.workTitle,targets,...(spreadWarnings.length?{warnings:spreadWarnings}:{}),
        ...(targets.includes('video')&&{video:editorialOrBaseLayout(images,preset,'video',o,editorial,overview)}),
        ...(targets.includes('master')&&{master:editorialOrBaseLayout(images,masterPreset,'master',o,editorial)}),
        ...(targets.includes('art')&&{art:{...artLayout(images[0],o),paper:artRecipe.paper,decor:artRecipe.decor,style:artRecipe.style,extend:artRecipe.extend,recipe:artRecipe,title:o.workTitle??captionFor(images[0],o),notes:o.artNotes||'',location:o.artLocation||'',date:o.artDate??images[0].exif?.dateTimeOriginal?.slice(0,10)??'',guide:o.artGuide,accent:o.artAccent}}),
        ...(targets.includes('abstract')&&{abstract:{...absLayout,impl:ABSTRACT_IMPL,style:absRecipe.style,layout:absRecipe.layout,density:absRecipe.density,fidelity:absRecipe.fidelity,paletteMode:absRecipe.palette,paper:absRecipe.paper,showPalette:absRecipe.showPalette,source:extAbs?'external':'generated',title:absTitle,...(extAbs?{assetPath:extAbs.file,alphaBounds:extAbs.alphaBounds}:{})}}),
        ...extra}
    })))
    return {...plan,jobs}
  }
  const release=await lockOutput(out)
  let temp
  try{
    temp=await fs.mkdtemp(path.join(out,'.filmframe-'))
    const cacheFile=path.join(out,'.filmframe-cache.json')
    const cache=await fs.readFile(cacheFile,'utf8').then(JSON.parse).catch(()=>({}))
    let next=0,failure
    const items=[],version=await engineVersion()
    async function run({job,o,images,preset,masterPreset,editorial,fontSources,targets,spreadWarnings}){
      signal?.throwIfAborted()
      const a=images[0], cls=preset==='spread_pair'?'standard':aspect(a.width/a.height,o)
      const {force,concurrency,...style}=o,logo=o.withExif&&logoPath(a,o)
      if(!targets.includes('art'))for(const k of ['artLocation','artDate','artNotes','artColorLabels','artGuide','artAccent','artEdge','artStyle','artExtend','artBrushScale','artAbstraction','artImpasto','artChroma','artPaper','artDecor'])delete style[k]
      if(!targets.includes('abstract'))for(const k of ['abstractStyle','abstractLayout','abstractDensity','abstractFidelity','abstractPalette','abstractPaper','abstractShowPalette'])delete style[k]
      const editorialKey=editorial?JSON.stringify([EDITORIAL_IMPL,editorial.perImage.map(p=>[p.key,p.gear,p.assets.abstract?.file,p.assets.camera?.sha256??null,p.assets.filmStock?.sha256??null,p.assets.abstract?.sha256??null,p.title,p.sourceSha256])]):null
      const key=digest(JSON.stringify([version,await Promise.all(Object.values(fontSources).map(hash)),job.id,style,images.map(i=>i.path),await Promise.all(images.map(i=>hash(i.path))),logo&&await hash(logo),editorialKey]))
      signal?.throwIfAborted()
      const cached=cache[key]
      if(!force&&cached && cached.files.every(([f])=>path.resolve(f).startsWith(out+path.sep)) && (await Promise.all(cached.files.map(async ([f,n])=>(await fs.stat(f).catch(()=>({}))).size===n))).every(Boolean)){
        hits++;return cached.item
      }
      const stem=safeStem(path.parse(a.path).name)+'__'+key.slice(0,12)
      const outputs={},warnings=[...spreadWarnings]
      for(const profile of ['video','master'].filter(p=>targets.includes(p))){
        signal?.throwIfAborted()
        const dir=path.join(out,profile,a.group||'images')
        await fs.mkdir(dir,{recursive:true})
        const actual=profile==='master'?masterPreset:preset
        const item=await renderProfile(images,actual,profile,o,dir,stem,temp,false,editorial,signal)
        item.preset=actual;outputs[profile]=item;warnings.push(...item.warnings)
        if(profile==='video'&&((cls==='ultra_wide'&&o.wideAlsoLetterbox)||(cls==='ultra_tall'&&o.tallAlsoLetterbox))){
          const other=await renderProfile(images,actual,profile,{...o,tallOverview:cls==='ultra_tall'},dir,stem,temp,true,editorial,signal)
          item.letterboxPath=other.path
        }
      }
      if(targets.includes('art')){
        signal?.throwIfAborted()
        const dir=path.join(out,'art',a.group||'images')
        await fs.mkdir(dir,{recursive:true})
        const item=await renderArt(images,o,dir,stem,temp,signal)
        item.preset=masterPreset;outputs.art=item;warnings.push(...item.warnings)
      }
      if(targets.includes('abstract')){
        signal?.throwIfAborted()
        const dir=path.join(out,'abstract',a.group||'images')
        await fs.mkdir(dir,{recursive:true})
        const item=await renderAbstract(images,o,dir,stem,temp,editorial,signal)
        item.preset=masterPreset;outputs.abstract=item;warnings.push(...item.warnings)
      }
      const item={id:job.id,group:a.group,sources:images.map(i=>i.path),preset,aspectClass:cls,
        nativeDimensions:images.map(i=>({width:i.width,height:i.height,ratio:i.width/i.height})),exif:a.exif,
        locationHint:a.locationHint,workTitle:o.workTitle,caption:o.caption||'',filmStock:a.filmStock||null,filmMode:(o.rawBorder||preset==='film_6x7_archive')&&a.rawBorder?'film_raw_border':a.film?'film_archive':null,
        style:(outputs.video||outputs.master||outputs.art||outputs.abstract)?.style||o.style,frameNumbers:o.frameNumbers,tag:o.resolvedTag,withExif:o.withExif,bg:o.bg,
        recommendedMotion:motionFor(preset,cls,outputs),...(editorial?{editorial:{map:map.file,gear:editorialRecognition(editorial)}}:{}),outputs,warnings}
      const files=[]
      for(const v of Object.values(outputs))for(const f of [v.path,v.letterboxPath,...v.sequenceFrames].filter(Boolean))files.push([f,(await fs.stat(f)).size])
      cache[key]={item,files};return item
    }
    const huge=entries.some(e=>e.images.some(i=>Math.max(i.width,i.height)>8000))
    const workers=Math.min(entries.length,options.concurrency??4,huge?2:Infinity)
    async function worker(){
      while(next<entries.length&&!failure){
        const i=next++
        try{
          signal?.throwIfAborted()
          progress('rendering',entries[i])
          items[i]=await withFonts(entries[i].fontSources,()=>run(entries[i]))
          completed++
          progress('rendering',entries[i],items[i].warnings)
        }catch(e){failure??=e}
      }
    }
    await Promise.all(Array.from({length:workers},worker));if(failure)throw failure
    signal?.throwIfAborted()
    const [baseWidth,baseHeight]=dimensions(options.videoBase)
    const manifest={schemaVersion:'1.0',generatedAt:new Date().toISOString(),tool:'filmframe-cli',videoConfig:{baseWidth,baseHeight,scale:options.videoScale},items}
    if(plan.overlays&&entries.some(e=>e.targets.includes('video'))){
      const dims=[[baseWidth,baseHeight],[baseWidth,baseHeight].map(n=>Math.max(2,Math.round(n*options.videoScale/2)*2))]
      const sizes=[...new Map(dims.map(d=>[d.join('x'),d])).values()]
      const maskKey='matte-'+digest(JSON.stringify([version,sizes])),old=cache[maskKey]
      if(!options.force&&old&&(await Promise.all(old.map(async q=>(await fs.stat(q.path).catch(()=>({}))).size===q.bytes))).every(Boolean))manifest.overlays=old
      else manifest.overlays=cache[maskKey]=await matte(path.join(out,'overlays'),sizes)
    }
    signal?.throwIfAborted()
    await preview(manifest,out)
    await atomic(path.join(out,'rendered-manifest.json'),JSON.stringify(manifest,null,2))
    await atomic(cacheFile,JSON.stringify(cache))
    return {output:out,items:items.length,rendered:items.length-hits,cacheHits:hits,workers,manifest:path.join(out,'rendered-manifest.json'),preview:path.join(out,'preview.html')}
  }finally{try{if(temp)await fs.rm(temp,{recursive:true,force:true})}finally{await release()}}
}
  }
