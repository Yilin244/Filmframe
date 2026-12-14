export const formatFrameNo=n=>String(n).padStart(2,'0')+'A'
// One cursor per batch, before profiles, variants, cache lookups or concurrent rendering.
export function frameAllocator(start){
  let next=BigInt(start)
  return (images,preset,o,saved)=>{
    const raw=!!o.rawBorder||(preset==='film_6x7_archive'&&images[0].rawBorder)
    const native=preset==='native_frame'||(o.preset==='auto'&&o.profile==='master'&&!images[0].film&&!images[0].rawBorder)
    if(o.style!=='cinema_gate'||raw||preset==='flash_montage'||(native&&o.transparentOuter))return []
    const first=next
    next+=BigInt(images.length)
    if(saved!==undefined){
      if(!Array.isArray(saved)||(saved.length && saved.length!==images.length)||saved.some(v=>typeof v!=='string'))throw Error('frameNumbers 与片门数量不符')
      return [...saved]
    }
    if(o.frameNo==='none')return []
    if(o.frameNo==='auto')return images.map((_,i)=>formatFrameNo(first+BigInt(i)))
    const mark=/^(\d+)([a-z])$/i.exec(o.frameNo)
    return images.map((_,i)=>mark?(BigInt(mark[1])+BigInt(i)).toString().padStart(mark[1].length,'0')+mark[2]:o.frameNo)
  }
}

// Resolve the numbering for a single selection without decoding other photographs.
export function numberedJobs(jobs,options,photos){
  const next=frameAllocator(options.frameStart??1)
  return jobs.map(job=>{
    const o={...options,...job}
    const images=job.sources.map(file=>photos[file])
    if(!images[0])return job
    const preset=o.preset==='auto'?images[0].recommendedPreset:o.preset
    return {...job,frameNumbers:next(images,preset,o,job.frameNo===undefined?job.frameNumbers:undefined)}
  })
}
