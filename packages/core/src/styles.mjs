import { createCanvas, SvgExportFlag } from '@napi-rs/canvas'
import sharp from 'sharp'
import { themes,fontSpec } from './theme.mjs'
import { captionFor } from './overlay.mjs'

export const EXIF_BAND = 0.055
export const STYLE_IDS = ['minimal', 'floating_mat', 'cinema_gate', 'museum_mat', 'editorial_frame']

export const STYLE_SPECS = Object.freeze({
  floating_mat: {
    // 暗糊氛围底 + 实体雾灰美术纸悬浮装裱框（三层结构）
    outerX: 0.06, outerY: 0.065,
    padTop: 0.042, padSide: 0.042, padBottom: 0.088, padBottomNoCaption: 0.072,
    useBlurBg: true, blurSat: 0.62, blurBright: 0.38, blurDarkAlpha: 0.56, blurMix: [8, 11, 16],
    cardFill: '#DCE0E6', cardBorder: 'rgba(255,255,255,0.45)',
    bevelOuter: 'rgba(18,22,28,0.22)', bevelInner: 'rgba(12,15,20,0.38)',
    titleColor: '#252B33', subColor: '#5B6472',
    shadowAlpha: 0.68, shadowSigma: 0.032, shadowDy: 0.014,
  },
  cinema_gate: {
    // 胶片片门圆角暗框 + 极克制暗琥珀胶片片边微标 + 取景器微角标
    outerX: 0.048, outerY: 0.055,
    padTop: 0.056, padSide: 0.046, padBottom: 0.078, padBottomNoCaption: 0.068,
    useBlurBg: false, wallColor: '#06080B', blurSat: 0.55, blurBright: 0.24, blurDarkAlpha: 0.72, blurMix: [6, 8, 11],
    cardFill: '#0E1117', cardBorder: 'rgba(218,224,234,0.20)',
    gateRadius: 0.014,
    amberColor: '#B59B72', tickColor: 'rgba(214,221,232,0.34)',
    titleColor: '#D6DCE5', subColor: '#9AA3B0',
    shadowAlpha: 0.72, shadowSigma: 0.028, shadowDy: 0.010,
  },
  museum_mat: {
    // 暗厅射灯展墙 + 哑光冷岩灰双层卡纸 + 清晰冷银内框线 + 深槽嵌画
    outerX: 0.052, outerY: 0.058,
    padTop: 0.068, padSide: 0.068, padBottom: 0.092, padBottomNoCaption: 0.078,
    useBlurBg: false, wallColor: '#080A0D',
    cardFill: '#1B2028', cardBorder: 'rgba(232,238,246,0.18)',
    innerLineColor: 'rgba(220,228,238,0.42)', wellColor: '#0A0D12',
    titleColor: '#DCE2EA', subColor: '#8E98A7',
    shadowAlpha: 0.74, shadowSigma: 0.030, shadowDy: 0.012,
  },
  editorial_frame: {
    // 极深冷暗糊氛围 + 利落细框暗炭画册卡 + 清晰分隔线 + 电影手记底栏
    outerX: 0.052, outerY: 0.056,
    padTop: 0.026, padSide: 0.026, padBottom: 0.112, padBottomNoCaption: 0.098,
    useBlurBg: true, blurSat: 0.52, blurBright: 0.28, blurDarkAlpha: 0.64, blurMix: [7, 10, 14],
    cardFill: '#12161D', cardBorder: 'rgba(224,232,242,0.34)',
    dividerColor: 'rgba(224,232,242,0.22)',
    titleColor: '#E2E7EE', subColor: '#94A0B0',
    shadowAlpha: 0.70, shadowSigma: 0.028, shadowDy: 0.011,
  },
})

const measureCtx = createCanvas(1, 1).getContext('2d')

function ratioLabel(w, h) {
  const r = w / h
  const known = [
    [2.39, '2.39 : 1'], [2.35, '2.35 : 1'], [7/3, '2.33 : 1'], [2.40, '2.40 : 1'],
    [2.708, '65 : 24'], [1.778, '16 : 9'], [1.5, '3 : 2'], [1.333, '4 : 3'],
    [1.24, '6 × 7'], [1.0, '1 : 1'], [0.806, '6 × 7'], [0.75, '3 : 4'], [0.667, '2 : 3'],
  ]
  const [val,text]=known.reduce((best,item)=>Math.abs(item[0]-r)<Math.abs(best[0]-r)?item:best)
  if(Math.abs(r-val)<=0.012)return text
  return `${r.toFixed(2)} : 1`
}

function drawTextBuffer(label, font, size, color, tracking, maxW, svg) {
  maxW = Math.min(16000, Math.max(4, Math.floor(maxW)))
  if (!label) return null
  size = Math.max(1, size)
  function setup(c) {
    c.font = fontSpec(`${size}px ${font}, FFSans`)
    c.letterSpacing = `${tracking * size}px`
    c.fillStyle = color
    c.textBaseline = 'middle'
  }
  setup(measureCtx)
  let s = label
  while (s.length && measureCtx.measureText(s + (s === label ? '' : '…')).width > maxW - 8) {
    s = Array.from(s).slice(0, -1).join('')
  }
  if (!s) return null
  if (s !== label) s += '…'
  const w = Math.min(maxW, Math.ceil(measureCtx.measureText(s).width) + 8)
  const h = Math.ceil(size * 2.1)
  const canvas = svg ? createCanvas(w, h, SvgExportFlag.ConvertTextToPaths) : createCanvas(w, h)
  const c = canvas.getContext('2d')
  setup(c)
  c.fillText(s, 4, h / 2)
  return { input: svg ? canvas.getContent() : canvas.toBuffer('image/png'), width: w, height: h, text: s }
}

function hexRgb(hex) {
  const clean = hex.replace('#', '')
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)]
}

/**
 * 构建风格化背景层（包含暗糊光晕 / 展墙顶部美术馆射灯渐变 + 实体卡片阴影）
 */
export async function stylizedBackdrop(a, l, o, workingProfile) {
  const spec = STYLE_SPECS[o.style]
  const card = l.cardRect
  // 装裱卡纸已铺满整幅画布（如无外黑边的单图 master 模式），直接生成实底，避免无效模糊与投影计算
  if (card && card.x <= 0 && card.y <= 0 && card.width >= l.width && card.height >= l.height) {
    const [r, g, b] = hexRgb(spec.cardFill)
    let base = sharp(Buffer.from([r, g, b, 255]), { raw: { width: 1, height: 1, channels: 4 } })
    if (workingProfile) {
      const tagged = await base.withIccProfile(workingProfile).png().toBuffer()
      base = sharp(tagged, { ignoreIcc: true })
    }
    return base.resize(l.width, l.height, { fit: 'fill', kernel: 'nearest' })
  }
  const factor = Math.min(1, 960 / Math.max(l.width, l.height))
  const w = Math.max(1, Math.round(factor * l.width))
  const h = Math.max(1, Math.round(factor * l.height))
  let blurPixels = null
  const gateBlur = o.style === 'cinema_gate' && o.bg === 'blur'
  if (spec.useBlurBg || gateBlur) {
    const sigma = gateBlur ? Math.max(24, l.height * 0.03) : Math.max(22, l.height * 0.028)
    const blurSigma = Math.max(0.3, sigma * factor)
    blurPixels = await sharp(a.path, { limitInputPixels: false })
      .rotate()
      .resize(w, h, { fit: 'cover' })
      .removeAlpha()
      .toColourspace('srgb')
      .modulate({ saturation: spec.blurSat, brightness: spec.blurBright })
      .blur(blurSigma)
      .raw()
      .toBuffer()
  }
  const wallRgb = hexRgb(spec.wallColor || themes[o.theme].paper)
  const mixRgb = spec.blurMix || [8, 11, 16]
  const keepRatio = 1 - (spec.blurDarkAlpha ?? 0.56)
  const darkRatio = spec.blurDarkAlpha ?? 0.56
  const sigma = Math.max(1, l.reference * spec.shadowSigma)
  const dy = l.reference * spec.shadowDy
  const isMuseum = o.style === 'museum_mat'
  const data = Buffer.alloc(w * h * 4)

  for (let y = 0; y < h; y++) {
    const ny = y / h
    for (let x = 0; x < w; x++) {
      const nx = x / w
      const j = (y * w + x) * 4
      const X = ((x + 0.5) / w) * l.width
      const Y = ((y + 0.5) / h) * l.height

      // 柔和暗角；museum_mat 叠顶部极克制美术馆射灯微光
      let tone = 1 - 0.24 * Math.min(1, ((nx - 0.5) ** 2 + (ny - 0.5) ** 2) * 2.1)
      let spotAdd = 0
      if (isMuseum) {
        const d2 = ((nx - 0.5) * 1.15) ** 2 + ((ny - 0.28) * 1.4) ** 2
        spotAdd = 16 * Math.exp(-d2 * 2.6)
      }

      // 实体卡片柔和外投影（卡片实体覆盖自身区域，偏移带与四周平滑衰减）
      let shadow = 0
      if (card) {
        const dx = Math.max(0, card.x - X, X - (card.x + card.width))
        const yy = Math.max(0, card.y + dy - Y, Y - (card.y + card.height) - dy)
        shadow = spec.shadowAlpha * Math.exp(-(dx * dx + yy * yy) / (2 * sigma * sigma))
      }

      for (let c = 0; c < 3; c++) {
        let v
        if (blurPixels) {
          v = (blurPixels[(y * w + x) * 3 + c] * keepRatio + mixRgb[c] * darkRatio) * tone
        } else {
          v = wallRgb[c] * tone + spotAdd
        }
        data[j + c] = Math.max(0, Math.min(255, Math.round(v * (1 - shadow))))
      }
      data[j + 3] = 255
    }
  }

  let base = sharp(data, { raw: { width: w, height: h, channels: 4 } })
  if (workingProfile) {
    const tagged = await base.withIccProfile(workingProfile).png().toBuffer()
    base = sharp(tagged, { ignoreIcc: true })
  }
  return base.resize(l.width, l.height, { fit: 'fill', kernel: 'cubic' })
}

function rectStrokeSvg(x, y, w, h, stroke, sw, rx = 0, fill = 'none') {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" ry="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`
}

/**
 * 构建位于照片之下的实体装裱卡片层（Card Body + 凹槽 / 内框线）
 */
export function stylizedCardUnderlay(l, o) {
  const spec = STYLE_SPECS[o.style]
  const card = l.cardRect
  const r = l.rects[0]
  if (!card || !r) return []
  const sp = Math.min(r.width, r.height)
  const swOuter = Math.max(1, Math.round(sp * 0.0008))
  const parts = []

  if (o.style === 'floating_mat') {
    const bevel = Math.max(2, Math.round(sp * 0.0022))
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${card.width}" height="${card.height}">
      <rect x="0" y="0" width="${card.width}" height="${card.height}" fill="${spec.cardFill}"/>
      ${rectStrokeSvg(swOuter / 2, swOuter / 2, card.width - swOuter, card.height - swOuter, spec.cardBorder, swOuter)}
      <rect x="${r.x - card.x - bevel}" y="${r.y - card.y - bevel}" width="${r.width + bevel * 2}" height="${r.height + bevel * 2}" fill="${spec.bevelOuter}"/>
      <rect x="${r.x - card.x - 1}" y="${r.y - card.y - 1}" width="${r.width + 2}" height="${r.height + 2}" fill="${spec.bevelInner}"/>
    </svg>`
    parts.push({ input: Buffer.from(svg), left: card.x, top: card.y })
  } else if (o.style === 'museum_mat') {
    // 哑光冷岩灰外框 + 双层清晰冷银内框线 + 深色沉槽嵌画
    const well = Math.max(4, Math.round(sp * 0.006))
    const lineGap = Math.max(12, Math.round(sp * 0.018))
    const lineSw = Math.max(2, Math.round(sp * 0.0011))
    const ix = r.x - card.x - lineGap
    const iy = r.y - card.y - lineGap
    const iw = r.width + lineGap * 2
    const ih = r.height + lineGap * 2
    const wx = r.x - card.x - well
    const wy = r.y - card.y - well
    const ww = r.width + well * 2
    const wh = r.height + well * 2
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${card.width}" height="${card.height}">
      <rect x="0" y="0" width="${card.width}" height="${card.height}" fill="${spec.cardFill}"/>
      ${rectStrokeSvg(swOuter / 2, swOuter / 2, card.width - swOuter, card.height - swOuter, spec.cardBorder, swOuter)}
      ${rectStrokeSvg(ix, iy, iw, ih, spec.innerLineColor, lineSw)}
      <rect x="${wx}" y="${wy}" width="${ww}" height="${wh}" fill="${spec.wellColor}"/>
    </svg>`
    parts.push({ input: Buffer.from(svg), left: card.x, top: card.y })
  } else if (o.style === 'editorial_frame') {
    const divY = r.y - card.y + r.height + Math.max(10, Math.round((card.y + card.height - r.y - r.height) * 0.20))
    const padX = r.x - card.x
    const divSw = Math.max(1, Math.round(sp * 0.0007))
    const lineSw = Math.max(1, Math.round(sp * 0.0009))
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${card.width}" height="${card.height}">
      <rect x="0" y="0" width="${card.width}" height="${card.height}" fill="${spec.cardFill}"/>
      ${rectStrokeSvg(lineSw / 2, lineSw / 2, card.width - lineSw, card.height - lineSw, spec.cardBorder, lineSw)}
      <line x1="${padX}" y1="${divY}" x2="${card.width - padX}" y2="${divY}" stroke="${spec.dividerColor}" stroke-width="${divSw}"/>
    </svg>`
    parts.push({ input: Buffer.from(svg), left: card.x, top: card.y })
  } else if (o.style === 'cinema_gate') {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${card.width}" height="${card.height}">
      <rect x="0" y="0" width="${card.width}" height="${card.height}" fill="${spec.cardFill}"/>
    </svg>`
    parts.push({ input: Buffer.from(svg), left: card.x, top: card.y })
  }
  return parts
}

/**
 * 构建位于照片之上的风格装饰与文字层（胶片片门圆角裁切框、极克制角标/题注，不含 EXIF）
 */
export function stylizedForeground(input, l, o, visible=l.rects.length) {
  const images=Array.isArray(input)?input:[input]
  const a=images[0]
  const spec = STYLE_SPECS[o.style]
  const card = l.cardRect
  const r = l.rects[0]
  if (!card || !r) return { list: [], labels: [] }

  const list = []
  const labels = []
  const svgMode = l.overlayMode === 'svg'
  const sp = Math.min(r.width, r.height)
  const title = captionFor(a, o)
  const ratioText = ratioLabel(a.width, a.height)

  if (o.style === 'cinema_gate') {
    const rects=l.rects, multi=rects.length>1, last=rects.at(-1)
    const short=Math.min(...rects.map(g=>Math.min(g.width,g.height)))
    const sw=Math.max(1,Math.round(short*.0008)), tickLen=Math.max(2,Math.round(short*.011))
    const tickOff=Math.max(1,Math.round(short*.007))
    const holes=[],corners=[],empty=[]
    for(const [i,gate] of rects.entries()){
      const x=gate.x-card.x,y=gate.y-card.y,right=x+gate.width,bottom=y+gate.height
      const rad=Math.min(gate.width/2,gate.height/2,Math.max(1,Math.round(short*spec.gateRadius)))
      holes.push(`M${x+rad} ${y} H${right-rad} Q${right} ${y} ${right} ${y+rad} V${bottom-rad} Q${right} ${bottom} ${right-rad} ${bottom} H${x+rad} Q${x} ${bottom} ${x} ${bottom-rad} V${y+rad} Q${x} ${y} ${x+rad} ${y} Z`)
      for(const [cx,cy,dx,dy] of [[x-tickOff,y-tickOff,1,1],[right+tickOff,y-tickOff,-1,1],
        [x-tickOff,bottom+tickOff,1,-1],[right+tickOff,bottom+tickOff,-1,-1]]){
        corners.push(`M${cx+dx*tickLen} ${cy} H${cx} v${dy*tickLen}`)
      }
      if(i>=visible)empty.push(rectStrokeSvg(x+sw/2,y+sw/2,gate.width-sw,gate.height-sw,
        'rgba(214,221,232,0.10)',sw,rad,'#090C11'))
    }
    const padTop=r.y-card.y,rowY=card.y+padTop*(multi?.60:.49)
    const holeW=Math.max(2,Math.round(short*.008)),holeH=Math.max(1,Math.round(short*.0024))
    const notchY=padTop*(multi?.19:.49)
    const notches=[-1,0,1].map(k=>`<rect x="${card.width/2+(k*2.4-.5)*holeW}" y="${notchY-holeH/2}" width="${holeW}" height="${holeH}" rx="1" fill="${spec.amberColor}" fill-opacity=".34"/>`)
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${card.width}" height="${card.height}">
      <path fill="${spec.cardFill}" fill-rule="evenodd" d="M0 0 H${card.width} V${card.height} H0 Z ${holes.join(' ')}"/>
      ${empty.join('')}${rectStrokeSvg(sw/2,sw/2,card.width-sw,card.height-sw,spec.cardBorder,sw)}
      <path fill="none" stroke="${spec.tickColor}" stroke-width="${sw}" d="${corners.join(' ')}"/>${notches.join('')}</svg>`
    list.push({input:Buffer.from(svg),left:card.x,top:card.y})

    const markSize=Math.max(1,short*.0135)
    const rightEdge=last.x+last.width
    const ratios=[...new Set(images.map(i=>ratioLabel(i.width,i.height)))]
    const legend=multi?(rects.length===2?'DIPTYCH':'TRIPTYCH')+'   ·   '+ratios.join(' / '):ratioText+'   ·   STILL FRAME'
    const rightMark=drawTextBuffer(legend,'FFMono',markSize,spec.amberColor,.14,last.width*(multi?.70:.49),svgMode)
    const rightStart=rightEdge-(rightMark?.width||0)
    function place(part,x,centerY){
      if(!part)return
      list.push({input:part.input,left:Math.round(x),top:Math.max(0,Math.round(centerY-part.height/2))})
      labels.push(part.text)
    }
    for(const [i,gate] of rects.entries()){
      if(i>=visible)break
      const mark=[o.frameNumbers?.[i],i===0?o.resolvedTag:''].filter(Boolean).join('   ')
      const edge=multi?Math.min(gate.x+gate.width,rightStart-short*.012):gate.x+gate.width*.49
      if(mark)place(drawTextBuffer('▸  '+mark,'FFMono',markSize,spec.amberColor,.14,edge-gate.x,svgMode),gate.x,rowY)
    }
    place(rightMark,rightStart,rowY)
    if(title){
      const w=rightEdge-r.x,part=drawTextBuffer('「 '+title+' 」','FFSerif',Math.max(1,short*.019),spec.titleColor,.24,w*.78,svgMode)
      const bottom=r.y+r.height
      if(part)place(part,card.x+(card.width-part.width)/2,bottom+(card.y+card.height-l.metaBand-bottom)*.54)
    }
    return {list,labels}
  }

  // floating_mat / museum_mat / editorial_frame 的底部排版（全部不放 EXIF）
  const archiveTag = a.filmStock && !l.metaBand ? o.resolvedTag : ''
  const bottomStart = r.y + r.height
  const bottomH = card.y + card.height - l.metaBand - bottomStart
  const cy = o.style === 'editorial_frame'
    ? Math.round(bottomStart + bottomH * 0.60)
    : Math.round(bottomStart + bottomH * (title && archiveTag ? 0.34 : 0.50))

  if (o.style === 'editorial_frame') {
    const leftText = title ? `「 ${title} 」` : o.resolvedTag
    const leftFont = title ? 'FFSerif' : 'FFMono'
    const leftSize = title ? Math.max(18, sp * 0.021) : Math.max(13, sp * 0.0135)
    const leftTrack = title ? 0.24 : 0.16
    const rightText = title && archiveTag ? archiveTag : `${ratioText}   ·   STILL FRAME`
    const tLayer = drawTextBuffer(leftText, leftFont, leftSize, title ? spec.titleColor : spec.subColor, leftTrack, r.width * 0.58, svgMode)
    const sLayer = drawTextBuffer(rightText, 'FFMono', title && archiveTag ? sp * 0.011 : Math.max(13, sp * 0.0135), spec.subColor, 0.14, r.width * 0.40, svgMode)
    if (tLayer) {
      list.push({ input: tLayer.input, left: r.x, top: Math.max(0, Math.round(cy - tLayer.height / 2)) })
      labels.push(tLayer.text)
    }
    if (sLayer) {
      list.push({ input: sLayer.input, left: Math.max(0, r.x + r.width - sLayer.width), top: Math.max(0, Math.round(cy - sLayer.height / 2)) })
      labels.push(sLayer.text)
    }
    return { list, labels }
  }

  // 胶卷来自素材目录或参数，在美术纸上独立排版。
  if (archiveTag) {
    const line=drawTextBuffer(archiveTag,'FFMono',sp*.012,spec.subColor,.12,r.width*.80,svgMode)
    if (line) {
      const y=title?bottomStart+bottomH*.76:cy
      list.push({input:line.input,left:Math.round(card.x+(card.width-line.width)/2),top:Math.max(0,Math.round(y-line.height/2))})
      labels.push(line.text)
    }
  }
  if (title) {
    const tLayer = drawTextBuffer(`「 ${title} 」`, 'FFSerif', Math.max(18, sp * 0.0195), spec.titleColor, 0.24, r.width * 0.80, svgMode)
    if (tLayer) {
      list.push({ input: tLayer.input, left: Math.round(card.x + (card.width - tLayer.width) / 2), top: Math.max(0, Math.round(cy - tLayer.height / 2)) })
      labels.push(tLayer.text)
    }
  }
  return { list, labels }
}
