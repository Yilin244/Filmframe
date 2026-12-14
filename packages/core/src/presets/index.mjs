export const presets = Object.freeze({
  vertical_dark_blur: { height: .86, blur: true, meta: false },
  gallery_card: { height: .82, meta: true },
  native_frame: { pad: .035, bottom: .075, meta: true },
  spread_pair: { pad: .06, gap: .016, meta: true },
  film_6x7_archive: { height: .87, meta: true },
  flash_montage: { height: 1, meta: false },
  cinema_235_matte: { ratio: 2.35 }
})
export const defaults = {
  profile:'both', preset:'auto', theme:'obsidian', style:'cinema_gate', bg:'solid', videoScale:1.5,
  videoBase:'3840x2160', masterCanvas:'auto', masterMaxEdge:'auto',
  wideThreshold:2, tallThreshold:.5625, maxVideoUpscale:1.5, videoMaxLongEdge:24000,
  logo:'auto', logoTone:'silver', showMeta:'auto', flashFit:'contain', withExif:false,
  preserveIcc:true, rawBorder:false, artEdge:'organic', artStyle:3, artExtend:2, artPaper:'linen', artDecor:'rich',
  abstractStyle:'woodblock', abstractLayout:'asymmetric', abstractDensity:3, abstractFidelity:3, abstractPalette:'faithful', abstractPaper:'chalk', abstractShowPalette:true,
  quality:undefined, frameStart:1, frameNo:'auto', tag:'auto',chapterGroups:[],tagRules:[]
}
