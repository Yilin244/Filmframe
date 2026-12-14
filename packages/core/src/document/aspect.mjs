import {defaults} from '../presets/index.mjs'
export function aspect(r, o=defaults) {
  return r>o.wideThreshold ? 'ultra_wide' : r<o.tallThreshold ? 'ultra_tall' : 'standard'
}
export const photoAspect=(image,options)=>aspect(image.width/image.height,{...defaults,...options})
export function canPreviewOverview(image,options,spread=false){
  if(!image||spread)return false
  const cls=photoAspect(image,options)
  return cls==='ultra_wide'?!!options.wideAlsoLetterbox:cls==='ultra_tall'&&!!options.tallAlsoLetterbox
}
