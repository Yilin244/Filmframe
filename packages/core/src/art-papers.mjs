// art-5.1 五种离线艺术纸基引擎：质感底图、分辨率自适应平铺肌理、纸面协调收边与零侵入载体装饰
import * as themeMod from './theme.mjs'
const fontSpec = themeMod.fontSpec || (spec => spec)
import {createCanvas} from '@napi-rs/canvas'
import sharp from 'sharp'
import {ART_PAPER_PRESETS} from './document/art-presets.mjs'

const SEED = 20261212

const PAPER_PROFILES = Object.freeze({
  linen: {
    baseRgb: [245, 234, 212],
    paintRgb: [244, 236, 220],
    liftRgb: [244, 241, 234],
    cloudRgb: [246, 240, 229],
    farPaperRgb: [238, 236, 228],
    farTailRgb: [240, 236, 224],
    frameStyle: 'single-linen'
  },
  postcard: {
    baseRgb: [243, 237, 226],
    paintRgb: [243, 237, 226],
    liftRgb: [245, 240, 232],
    cloudRgb: [245, 240, 232],
    farPaperRgb: [240, 235, 225],
    farTailRgb: [243, 237, 226],
    frameStyle: 'double-warm'
  },
  album: {
    baseRgb: [238, 226, 200],
    paintRgb: [238, 226, 200],
    liftRgb: [242, 232, 210],
    cloudRgb: [242, 233, 214],
    farPaperRgb: [234, 223, 200],
    farTailRgb: [238, 226, 200],
    frameStyle: 'single-album'
  },
  cotton: {
    baseRgb: [241, 242, 238],
    paintRgb: [241, 242, 238],
    liftRgb: [245, 246, 243],
    cloudRgb: [245, 246, 243],
    farPaperRgb: [238, 240, 238],
    farTailRgb: [241, 242, 238],
    frameStyle: 'deboss-cotton'
  },
  xuan: {
    baseRgb: [242, 234, 215],
    paintRgb: [242, 234, 215],
    liftRgb: [245, 238, 222],
    cloudRgb: [245, 239, 226],
    farPaperRgb: [238, 231, 214],
    farTailRgb: [242, 234, 215],
    frameStyle: 'single-xuan'
  }
})

const PRESET_MAP = new Map(ART_PAPER_PRESETS.map(p => [p.id, p]))

export function getPaperSpec(paperId = 'linen') {
  const id = PRESET_MAP.has(paperId) ? paperId : 'linen'
  const preset = PRESET_MAP.get(id)
  const profile = PAPER_PROFILES[id]
  return Object.freeze({...preset, ...profile})
}

function hash2(a, b) {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function vnoise(x, y, period, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf)
  const x0 = ((xi % period) + period) % period, x1 = (x0 + 1) % period
  const y0 = ((yi % period) + period) % period, y1 = (y0 + 1) % period
  const s = seed * 7919
  const a = hash2(x0 + s, y0), b = hash2(x1 + s, y0)
  const c = hash2(x0 + s, y1), d = hash2(x1 + s, y1)
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
}

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = s + 0x6D2B79F5 | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = t + Math.imul(t ^ (t >>> 7), 61 | t) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v)
const smoothstep = (e0, e1, x) => {
  const d = e1 - e0
  const t = clamp01(Math.abs(d) < 1e-6 ? (x >= e1 ? 1 : 0) : (x - e0) / d)
  return t * t * (3 - 2 * t)
}
const clampByte = v => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v))

function rectsOverlap(a, b, pad = 0) {
  return (
    a.x < b.x + b.width + pad &&
    a.x + a.width + pad > b.x &&
    a.y < b.y + b.height + pad &&
    a.y + a.height + pad > b.y
  )
}

function paintLinenBase(data, width, height) {
  const PAPER = [245, 234, 212], PAPER_AGE = [10, 14, 20]
  for (let y = 0; y < height; y++) {
    const ny = (y + 0.5) / height
    const weftSlub = (vnoise(1.7, ny * 42, 64, SEED + 27) - 0.5) * 5.2 + (vnoise(3.1, ny * 120, 128, SEED + 29) - 0.5) * 2.6
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5) / width
      const distance = Math.min(nx, ny, 1 - nx, 1 - ny)
      const rim = Math.max(0, 1 - distance / 0.14)
      const age = rim * rim * (3 - 2 * rim) * (0.52 + 0.60 * vnoise(nx * 14, ny * 14, 64, SEED + 4))
      const warpSlub = (vnoise(nx * 48, ny * 1.8, 64, SEED + 21) - 0.5) * 6.2 + (vnoise(nx * 138, ny * 4.5, 128, SEED + 23) - 0.5) * 2.8
      const gessoSweep = (vnoise(nx * 9.5, ny * 3.2, 32, SEED + 33) - 0.5) * 6.8 + (vnoise(nx * 24, ny * 7.5, 64, SEED + 35) - 0.5) * 3.4
      const cloud = (vnoise(nx * 11, ny * 11, 64, SEED) - 0.5) * 9.5 + (vnoise(nx * 32, ny * 32, 128, SEED + 1) - 0.5) * 4.5
      const wash = (vnoise(nx * 3.6, ny * 3.1, 32, SEED + 13) - 0.35) * 5.2
      const stripe = warpSlub + weftSlub * 0.85 + gessoSweep * 0.65
      const i = (y * width + x) * 3
      for (let ch = 0; ch < 3; ch++) {
        const toneBias = ch === 0 ? 0.92 : ch === 1 ? 1.0 : 1.12
        const v = PAPER[ch] + cloud * 0.52 + stripe * toneBias * 0.68 - age * PAPER_AGE[ch] * 0.86 - ch * wash * 0.58
        data[i + ch] = clampByte(v)
      }
    }
  }
}

function paintPostcardBase(data, width, height) {
  const BASE = [243, 237, 226], AGE = [7.5, 9.5, 13.5]
  for (let y = 0; y < height; y++) {
    const ny = (y + 0.5) / height
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5) / width
      const distance = Math.min(nx, ny, 1 - nx, 1 - ny)
      const rim = Math.max(0, 1 - distance / 0.11)
      const rimAge = rim * rim * (3 - 2 * rim)
      const cornerR = Math.hypot((nx - 0.5) * 1.15, (ny - 0.5) * 1.15)
      const cornerWear = smoothstep(0.45, 0.78, cornerR)
      const patina = Math.max(rimAge * 0.55, cornerWear * 0.82) * (0.65 + 0.35 * vnoise(nx * 12, ny * 12, 32, SEED + 109))
      const cloud = (vnoise(nx * 7.5, ny * 7.5, 32, SEED + 101) - 0.5) * 4.8 + (vnoise(nx * 21, ny * 21, 64, SEED + 103) - 0.5) * 2.4
      const wash = (vnoise(nx * 2.8, ny * 2.8, 16, SEED + 107) - 0.4) * 3.0
      const i = (y * width + x) * 3
      for (let ch = 0; ch < 3; ch++) {
        const v = BASE[ch] + cloud * 0.65 - patina * AGE[ch] - ch * wash * 0.35
        data[i + ch] = clampByte(v)
      }
    }
  }
}

function paintAlbumBase(data, width, height) {
  const BASE = [238, 226, 200]
  const rand = rng(SEED + 205)
  const foxing = []
  for (let k = 0; k < 22; k++) {
    let fx = rand(), fy = rand()
    // 氧化浅斑多散落于画页四周留白处，克制雅致
    if (fx > 0.22 && fx < 0.78 && fy > 0.20 && fy < 0.80) {
      fx = rand() > 0.5 ? rand() * 0.22 : 0.78 + rand() * 0.22
    }
    foxing.push({
      x: fx,
      y: fy,
      r: 0.022 + rand() * 0.042,
      strength: 0.38 + rand() * 0.55
    })
  }
  const aspect = width / Math.max(1, height)
  for (let y = 0; y < height; y++) {
    const ny = (y + 0.5) / height
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5) / width
      const cloud = (vnoise(nx * 5.5, ny * 5.5, 32, SEED + 201) - 0.5) * 5.6 + (vnoise(nx * 17, ny * 17, 64, SEED + 203) - 0.5) * 2.4
      const wash = (vnoise(nx * 3.1, ny * 2.7, 16, SEED + 207) - 0.4) * 3.2

      // 左侧书页装订中缝阴影渐层（nx < 0.085）
      let gutter = 0
      if (nx < 0.085) {
        const t = 1 - nx / 0.085
        const crease = 0.93 + 0.07 * vnoise(nx * 40, ny * 5, 64, SEED + 209)
        gutter = Math.pow(t, 1.55) * crease
      }

      // 其余三边温和旧页氧化边缘
      const outerDist = Math.min(1 - nx, ny, 1 - ny)
      const outerRim = Math.max(0, 1 - outerDist / 0.095)
      const outerAge = outerRim * outerRim * (3 - 2 * outerRim) * (0.42 + 0.30 * vnoise(nx * 10, ny * 10, 32, SEED + 211))

      // 柔和低频有机氧化浅斑（Foxing）
      let fox = 0
      for (let k = 0; k < foxing.length; k++) {
        const f = foxing[k]
        const dx = (nx - f.x) * aspect, dy = ny - f.y
        const d2 = dx * dx + dy * dy
        const rr = f.r * f.r * 2.4
        if (d2 < rr) fox += f.strength * Math.exp(-d2 / (f.r * f.r * 0.65))
      }
      fox = Math.min(1.2, fox)

      const i = (y * width + x) * 3
      data[i] = clampByte(BASE[0] + cloud * 0.72 - gutter * 24 - outerAge * 7 - fox * 2.2)
      data[i + 1] = clampByte(BASE[1] + cloud * 0.72 - gutter * 26 - outerAge * 10 - fox * 5.8 - wash * 0.35)
      data[i + 2] = clampByte(BASE[2] + cloud * 0.68 - gutter * 29 - outerAge * 15 - fox * 10.5 - wash * 0.7)
    }
  }
}

function paintCottonBase(data, width, height) {
  const BASE = [241, 242, 238]
  for (let y = 0; y < height; y++) {
    const ny = (y + 0.5) / height
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5) / width
      const distance = Math.min(nx, ny, 1 - nx, 1 - ny)
      const rim = Math.max(0, 1 - distance / 0.06)
      const edge = rim * rim * (3 - 2 * rim) * 1.4
      const cloud = (vnoise(nx * 6.5, ny * 6.5, 32, SEED + 301) - 0.5) * 2.8 + (vnoise(nx * 19, ny * 19, 64, SEED + 303) - 0.5) * 1.4
      const i = (y * width + x) * 3
      data[i] = clampByte(BASE[0] + cloud * 0.65 - edge * 1.1)
      data[i + 1] = clampByte(BASE[1] + cloud * 0.65 - edge * 1.1)
      data[i + 2] = clampByte(BASE[2] + cloud * 0.65 - edge * 1.2)
    }
  }
}

function paintXuanBase(data, width, height) {
  const BASE = [242, 234, 215]
  for (let y = 0; y < height; y++) {
    const ny = (y + 0.5) / height
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5) / width
      const distance = Math.min(nx, ny, 1 - nx, 1 - ny)
      const deckleNoise = (vnoise(nx * 26, ny * 26, 64, SEED + 407) - 0.5) * 0.016 + (vnoise(nx * 85, ny * 85, 128, SEED + 409) - 0.5) * 0.006
      const dTea = Math.max(0, 1 - Math.max(0, distance + deckleNoise) / 0.11)
      const teaHalo = dTea * dTea * (3 - 2 * dTea) * (0.55 + 0.45 * vnoise(nx * 10, ny * 10, 32, SEED + 411))

      // 极外缘手工毛边纸缘感（最外 1% 有机微暗絮边）
      const deckleRim = Math.max(0, 1 - Math.max(0, distance + deckleNoise * 1.35) / 0.012)
      const deckleDark = deckleRim * deckleRim * (0.6 + 0.4 * vnoise(nx * 140, ny * 140, 256, SEED + 413))

      const cloud = (vnoise(nx * 4.8, ny * 4.8, 32, SEED + 401) - 0.5) * 7.0 + (vnoise(nx * 15, ny * 15, 64, SEED + 403) - 0.5) * 3.2
      const teaWash = (vnoise(nx * 3.2, ny * 2.9, 16, SEED + 405) - 0.45) * 4.0

      const i = (y * width + x) * 3
      data[i] = clampByte(BASE[0] + cloud * 0.72 - teaHalo * 8.5 - deckleDark * 9)
      data[i + 1] = clampByte(BASE[1] + cloud * 0.70 - teaHalo * 12.5 - deckleDark * 12 - teaWash * 0.35)
      data[i + 2] = clampByte(BASE[2] + cloud * 0.65 - teaHalo * 18.5 - deckleDark * 16 - teaWash * 0.65)
    }
  }

  // 叠加非重复、柔韧舒展的东方云龙植物纤维云丝与微量草木微尘点
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  const imgData = ctx.createImageData(width, height)
  for (let p = 0, q = 0; p < data.length; p += 3, q += 4) {
    imgData.data[q] = data[p]
    imgData.data[q + 1] = data[p + 1]
    imgData.data[q + 2] = data[p + 2]
    imgData.data[q + 3] = 255
  }
  ctx.putImageData(imgData, 0, 0)

  const rand = rng(SEED + 419)
  const scale = Math.max(width, height) / 1280
  const fiberCount = 86
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (let f = 0; f < fiberCount; f++) {
    const startX = rand() * width
    const startY = rand() * height
    const totalLen = (0.08 + rand() * 0.22) * Math.max(width, height)
    let ang = rand() * Math.PI * 2
    const segs = 4
    const segLen = totalLen / segs
    const pts = [{x: startX, y: startY}]
    let px = startX, py = startY
    for (let s = 0; s < segs; s++) {
      ang += (rand() - 0.5) * 0.92
      px += Math.cos(ang) * segLen
      py += Math.sin(ang) * segLen
      pts.push({x: px, y: py})
    }
    const pale = f % 3 === 0
    ctx.strokeStyle = pale
      ? `rgba(255, 251, 242, ${(0.14 + rand() * 0.11).toFixed(3)})`
      : `rgba(146, 128, 102, ${(0.052 + rand() * 0.042).toFixed(3)})`
    ctx.lineWidth = Math.max(0.50, (0.60 + rand() * 0.80) * scale)
    ctx.beginPath()
    ctx.moveTo(pts[0].x, pts[0].y)
    for (let s = 1; s < pts.length - 1; s++) {
      const mx = (pts[s].x + pts[s + 1].x) * 0.5
      const my = (pts[s].y + pts[s + 1].y) * 0.5
      ctx.quadraticCurveTo(pts[s].x, pts[s].y, mx, my)
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y)
    ctx.stroke()
  }

  // 极少量天然草木微尘点（约 26 颗，克制且无脏污感）
  for (let d = 0; d < 26; d++) {
    const cx = rand() * width, cy = rand() * height
    const r = Math.max(0.4, (0.45 + rand() * 0.55) * scale)
    ctx.fillStyle = `rgba(98, 82, 62, ${(0.11 + rand() * 0.10).toFixed(3)})`
    ctx.beginPath()
    ctx.ellipse(cx, cy, r * (0.8 + rand() * 0.6), r * (0.7 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }

  const outRgba = ctx.getImageData(0, 0, width, height).data
  for (let p = 0, q = 0; p < data.length; p += 3, q += 4) {
    data[p] = outRgba[q]
    data[p + 1] = outRgba[q + 1]
    data[p + 2] = outRgba[q + 2]
  }
}

export function buildPaperBase(paperId = 'linen', cardWidth, cardHeight, edge = 1280) {
  const spec = getPaperSpec(paperId)
  const scale = Math.min(1, edge / Math.max(cardWidth, cardHeight))
  const width = Math.max(1, Math.round(cardWidth * scale))
  const height = Math.max(1, Math.round(cardHeight * scale))
  const data = Buffer.alloc(width * height * 3)

  if (spec.id === 'postcard') paintPostcardBase(data, width, height)
  else if (spec.id === 'album') paintAlbumBase(data, width, height)
  else if (spec.id === 'cotton') paintCottonBase(data, width, height)
  else if (spec.id === 'xuan') paintXuanBase(data, width, height)
  else paintLinenBase(data, width, height)

  return {data, raw: {width, height, channels: 3}}
}

function buildLinenGrain(size, cardWidth) {
  const target = Math.max(4, Math.round(cardWidth / 380))
  let pitch = 4
  while (pitch * 2 <= Math.min(32, size / 4) && pitch * 2 <= target) pitch *= 2
  const cells = Math.max(2, Math.round(size / pitch))
  const buf = Buffer.alloc(size * size * 3)
  for (let y = 0; y < size; y++) {
    const cy = Math.floor(y / pitch), ty = (y % pitch) / pitch
    const wy = Math.sin(ty * Math.PI)
    const slubY = vnoise(1.3, cy / 2.5, cells, SEED + 43)
    for (let x = 0; x < size; x++) {
      const cx = Math.floor(x / pitch), tx = (x % pitch) / pitch
      const wx = Math.sin(tx * Math.PI)
      const slubX = vnoise(cx / 2.5, 2.7, cells, SEED + 41)
      const odd = (cx + cy) & 1
      const weave = odd ? (wx * 0.72 + wy * 0.28) : (wy * 0.72 + wx * 0.28)
      const slub = Math.abs(slubX - 0.5) * 0.6 + Math.abs(slubY - 0.5) * 0.5
      const fine = vnoise(x / 2, y / 2, Math.max(1, size / 2), SEED + 7) * 0.55 + hash2(x + SEED, y) * 0.45
      const k = 1 - (0.046 * (1 - weave) + 0.028 * slub + 0.014 * fine)
      const i = (y * size + x) * 3
      buf[i] = Math.round(255 * k)
      buf[i + 1] = Math.round(255 * k * 0.995)
      buf[i + 2] = Math.round(255 * k * 0.984)
    }
  }
  return buf
}

function buildPostcardGrain(size, cardWidth) {
  const cell = Math.max(1, Math.min(6, Math.round(cardWidth / 1350)))
  const s1 = Math.max(2, cell * 4)
  const s2 = Math.max(2, cell * 2)
  const p1 = Math.max(2, Math.round(size / s1))
  const p2 = Math.max(2, Math.round(size / s2))
  const buf = Buffer.alloc(size * size * 3)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n1 = vnoise(x / s1, y / s1, p1, SEED + 121)
      const n2 = vnoise(x / s2, y / s2, p2, SEED + 123)
      const micro = hash2((x % size) + SEED + 125, y % size)
      const bump = n1 * 0.52 + n2 * 0.30 + micro * 0.18
      const k = 1 - 0.036 * bump
      const i = (y * size + x) * 3
      buf[i] = Math.round(255 * k)
      buf[i + 1] = Math.round(255 * k * 0.997)
      buf[i + 2] = Math.round(255 * k * 0.991)
    }
  }
  return buf
}

function buildAlbumGrain(size, cardWidth) {
  const cell = Math.max(1, Math.min(6, Math.round(cardWidth / 1250)))
  const s1 = Math.max(2, cell * 3)
  const p1 = Math.max(2, Math.round(size / s1))
  const p2 = Math.max(2, Math.round(size / cell))
  const buf = Buffer.alloc(size * size * 3)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n1 = vnoise(x / s1, y / s1, p1, SEED + 221)
      const n2 = vnoise(x / cell, y / cell, p2, SEED + 223)
      const micro = hash2((x % size) + SEED + 225, y % size)
      const tooth = n1 * 0.48 + n2 * 0.32 + micro * 0.20
      const k = 1 - 0.042 * tooth
      const i = (y * size + x) * 3
      buf[i] = Math.round(255 * k)
      buf[i + 1] = Math.round(255 * k * 0.995)
      buf[i + 2] = Math.round(255 * k * 0.985)
    }
  }
  return buf
}

function buildCottonGrain(size, cardWidth) {
  const pitch = Math.max(4, Math.min(24, Math.round(cardWidth / 460)))
  const halfPitch = Math.max(2, Math.round(pitch * 0.5))
  const p1 = Math.max(2, Math.round(size / pitch))
  const p2 = Math.max(2, Math.round(size / halfPitch))
  const buf = Buffer.alloc(size * size * 3)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n1 = vnoise(x / pitch, y / pitch, p1, SEED + 321)
      const n2 = vnoise(x / halfPitch, y / halfPitch, p2, SEED + 323)
      const fine = hash2((x % size) + SEED + 325, y % size)
      const dimple = n1 * 0.58 + n2 * 0.28 + fine * 0.14
      const valley = Math.pow(1 - dimple, 1.32)
      const k = 1 - 0.044 * valley
      const val = Math.round(255 * k)
      const i = (y * size + x) * 3
      buf[i] = val
      buf[i + 1] = val
      buf[i + 2] = val
    }
  }
  return buf
}

function buildXuanGrain(size, cardWidth) {
  const canvas = createCanvas(size, size)
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(size, size)
  const cell = Math.max(2, Math.min(8, Math.round(cardWidth / 900)))
  const p1 = Math.max(2, Math.round(size / (cell * 3)))
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = vnoise(x / (cell * 3), y / (cell * 3), p1, SEED + 421)
      const fine = hash2((x % size) + SEED + 423, y % size)
      const k = 1 - (0.020 * n + 0.012 * fine)
      const o = (y * size + x) * 4
      img.data[o] = Math.round(255 * k)
      img.data[o + 1] = Math.round(255 * k * 0.996)
      img.data[o + 2] = Math.round(255 * k * 0.988)
      img.data[o + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)

  const rand = rng(SEED + 431)
  const wScale = Math.max(0.5, Math.min(1.6, size / 420))
  const fiberCount = Math.round(32 * (size / 512)) + 14
  ctx.lineCap = 'round'
  for (let f = 0; f < fiberCount; f++) {
    const x0 = rand() * size, y0 = rand() * size
    const len = size * (0.025 + rand() * 0.032)
    const a0 = rand() * Math.PI * 2
    const cx1 = x0 + Math.cos(a0 + 0.35) * len * 0.48
    const cy1 = y0 + Math.sin(a0 + 0.35) * len * 0.48
    const x1 = x0 + Math.cos(a0 - 0.12) * len
    const y1 = y0 + Math.sin(a0 - 0.12) * len
    ctx.strokeStyle = `rgba(136, 118, 94, ${(0.024 + rand() * 0.020).toFixed(3)})`
    ctx.lineWidth = (0.45 + rand() * 0.35) * wScale
    for (let dy = -size; dy <= size; dy += size) {
      for (let dx = -size; dx <= size; dx += size) {
        ctx.beginPath()
        ctx.moveTo(x0 + dx, y0 + dy)
        ctx.quadraticCurveTo(cx1 + dx, cy1 + dy, x1 + dx, y1 + dy)
        ctx.stroke()
      }
    }
  }
  for (let d = 0; d < 12; d++) {
    const sx = rand() * size, sy = rand() * size
    const r = (0.35 + rand() * 0.35) * wScale
    ctx.fillStyle = `rgba(92, 76, 56, ${(0.06 + rand() * 0.05).toFixed(3)})`
    for (let dy = -size; dy <= size; dy += size) {
      for (let dx = -size; dx <= size; dx += size) {
        ctx.beginPath()
        ctx.arc(sx + dx, sy + dy, r, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  const out = ctx.getImageData(0, 0, size, size).data
  const buf = Buffer.alloc(size * size * 3)
  for (let p = 0, q = 0; p < buf.length; p += 3, q += 4) {
    buf[p] = out[q]
    buf[p + 1] = out[q + 1]
    buf[p + 2] = out[q + 2]
  }
  return buf
}

export function buildGrainTile(paperId = 'linen', size = 512, cardWidth = 2400) {
  const spec = getPaperSpec(paperId)
  if (spec.id === 'postcard') return buildPostcardGrain(size, cardWidth)
  if (spec.id === 'album') return buildAlbumGrain(size, cardWidth)
  if (spec.id === 'cotton') return buildCottonGrain(size, cardWidth)
  if (spec.id === 'xuan') return buildXuanGrain(size, cardWidth)
  return buildLinenGrain(size, cardWidth)
}

async function addSolidFrame(layers, photo, gap, weight, color, solid) {
  const extra = gap + weight
  if (extra > Math.min(photo.x, photo.y)) return
  const x = photo.x - extra, y = photo.y - extra
  const width = photo.width + 2 * extra, height = photo.height + 2 * extra
  const [horizontal, vertical] = await Promise.all([solid(width, weight, color), solid(weight, height, color)])
  const raw = (w, h) => ({width: w, height: h, channels: 3})
  layers.push(
    {input: horizontal, raw: raw(width, weight), left: x, top: y},
    {input: horizontal, raw: raw(width, weight), left: x, top: y + height - weight},
    {input: vertical, raw: raw(weight, height), left: x, top: y},
    {input: vertical, raw: raw(weight, height), left: x + width - weight, top: y}
  )
}

async function addCottonDebossMark(layers, photo, paintBleed, hasCrop, toWorkingPng) {
  const pw = photo.width
  const innerGap = Math.max(1, Math.round(pw * 0.002))
  const innerWeight = Math.max(1, Math.round(pw * 0.00055))
  const maxBelow = Math.max(2, Math.floor((paintBleed.y - (photo.y + photo.height)) * 0.65))
  const maxSide = Math.min(photo.x, photo.y, maxBelow)
  const baseOuter = hasCrop
    ? Math.max(3, Math.round(pw * 0.0055))
    : innerGap + innerWeight + Math.max(4, Math.round(pw * 0.0065))
  const bevelW = Math.max(3, Math.min(8, Math.round(pw * 0.0026)))
  const plateGap = Math.min(baseOuter, Math.max(2, maxSide - bevelW - 1))
  if (plateGap < (hasCrop ? 2 : innerGap + innerWeight + 2)) return

  const x0 = photo.x - plateGap - bevelW
  const y0 = photo.y - plateGap - bevelW
  const totalW = pw + 2 * (plateGap + bevelW)
  const totalH = photo.height + 2 * (plateGap + bevelW)
  if (x0 < 1 || y0 < 1 || totalW <= 2 * bevelW || totalH <= 2 * bevelW) return

  // 4 条斜角拼接的 RGBA 压凹画槽边条（0 侵入照片 1:1 区，顶左暗影 + 底右亮棱）
  const topBuf = Buffer.alloc(totalW * bevelW * 4)
  const botBuf = Buffer.alloc(totalW * bevelW * 4)
  const leftBuf = Buffer.alloc(bevelW * totalH * 4)
  const rightBuf = Buffer.alloc(bevelW * totalH * 4)

  const put = (buf, idx, r, g, b, a) => {
    buf[idx] = r; buf[idx + 1] = g; buf[idx + 2] = b; buf[idx + 3] = Math.round(a * 255)
  }

  for (let y = 0; y < bevelW; y++) {
    const t = y / Math.max(1, bevelW - 1)
    const shA = y === 0 ? 0.16 : 0.11 * (1 - t) + 0.02
    const hiA = y === bevelW - 1 ? 0.06 : 0.78 * (1 - t) + 0.18
    for (let x = 0; x < totalW; x++) {
      if (x >= y && x < totalW - 1 - y) {
        put(topBuf, (y * totalW + x) * 4, 35, 38, 43, shA)
      }
      if (x >= bevelW - 1 - y && x <= totalW - 1 - (bevelW - 1 - y)) {
        if (y === bevelW - 1) put(botBuf, (y * totalW + x) * 4, 35, 38, 43, hiA)
        else put(botBuf, (y * totalW + x) * 4, 255, 255, 255, hiA)
      }
    }
  }

  for (let y = 0; y < totalH; y++) {
    for (let x = 0; x < bevelW; x++) {
      const t = x / Math.max(1, bevelW - 1)
      const shA = x === 0 ? 0.16 : 0.11 * (1 - t) + 0.02
      const hiA = x === bevelW - 1 ? 0.06 : 0.78 * (1 - t) + 0.18
      if (y > x && y < totalH - 1 - x) {
        put(leftBuf, (y * bevelW + x) * 4, 35, 38, 43, shA)
      }
      if (y >= bevelW - 1 - x && y < totalH - 1 - (bevelW - 1 - x)) {
        if (x === bevelW - 1) put(rightBuf, (y * bevelW + x) * 4, 35, 38, 43, hiA)
        else put(rightBuf, (y * bevelW + x) * 4, 255, 255, 255, hiA)
      }
    }
  }

  const strips = [
    {buf: topBuf, w: totalW, h: bevelW, left: x0, top: y0},
    {buf: botBuf, w: totalW, h: bevelW, left: x0, top: y0 + totalH - bevelW},
    {buf: leftBuf, w: bevelW, h: totalH, left: x0, top: y0},
    {buf: rightBuf, w: bevelW, h: totalH, left: x0 + totalW - bevelW, top: y0}
  ]
  for (const s of strips) {
    const png = await sharp(s.buf, {raw: {width: s.w, height: s.h, channels: 4}}).png().toBuffer()
    layers.push({input: await toWorkingPng(png), left: s.left, top: s.top})
  }
}

async function addPostcardDecor(layers, ctx) {
  const {layout: l, painting, bleed, info, typesetInfo, toWorkingPng} = ctx
  const paintBleed = {
    x: painting.x - bleed.left,
    y: painting.y - bleed.top,
    width: painting.width + bleed.left + bleed.right,
    height: painting.height + bleed.top + bleed.bottom
  }

  // 1. 右上角纸边留白：极淡墨邮票齿孔微框 + 圆形邮戳微印（透明度 0.24–0.30，严格避让照片与油画外延）
  const photoRight = l.photo.x + l.photo.width
  const rightMargin = l.width - photoRight
  const photoSafe = Math.max(8, Math.round(l.photo.width * 0.012))
  const edgePad = Math.max(8, Math.round(rightMargin * 0.14))
  const zoneX = photoRight + photoSafe
  const zoneW = l.width - edgePad - zoneX
  const maxBottomY = Math.min(l.photo.y + l.photo.height * 0.55, paintBleed.y - 12)
  const zoneY = Math.max(8, Math.round(l.photo.y * 0.36))
  const zoneH = maxBottomY - zoneY

  if (zoneW >= 32 && zoneH >= 40) {
    const stampW = Math.min(Math.round(zoneW * 0.60), Math.round(zoneH * 0.72))
    const stampH = Math.round(stampW * 1.24)
    if (stampW >= 20 && zoneY + stampH <= maxBottomY) {
      const cw = zoneW, ch = stampH + Math.max(24, Math.round(stampH * 0.35))
      const canvas = createCanvas(cw, ch)
      const c = canvas.getContext('2d')
      const sx = cw - stampW
      const sy = 0
      const sw = stampW, sh = stampH
      const ink = '#332B24'
      c.strokeStyle = ink
      c.fillStyle = ink

      // 邮票齿孔微框（外锯齿轮廓 + 精细内双框 + 角标）
      c.save()
      c.globalAlpha = 0.27
      const step = Math.max(5, Math.round(sw / 13))
      const notchR = step * 0.28
      c.lineWidth = Math.max(1, sw * 0.012)
      c.lineJoin = 'round'
      c.beginPath()
      const drawEdge = (xA, yA, xB, yB) => {
        const dx = xB - xA, dy = yB - yA, len = Math.hypot(dx, dy)
        const n = Math.max(4, Math.round(len / step))
        const ux = dx / len, uy = dy / len
        const nx = uy, ny = -ux
        for (let k = 0; k < n; k++) {
          const t0 = k / n, tMid = (k + 0.5) / n
          const cx = xA + dx * tMid, cy = yA + dy * tMid
          const px = xA + dx * t0, py = yA + dy * t0
          if (k === 0) c.lineTo(px, py)
          const rStart = Math.atan2(yA + dy * (k / n) - cy, xA + dx * (k / n) - cx)
          const rEnd = Math.atan2(yA + dy * ((k + 1) / n) - cy, xA + dx * ((k + 1) / n) - cx)
          c.arc(cx - nx * notchR * 0.2, cy - ny * notchR * 0.2, notchR, rStart, rEnd, true)
        }
      }
      c.moveTo(sx, sy)
      drawEdge(sx, sy, sx + sw, sy)
      drawEdge(sx + sw, sy, sx + sw, sy + sh)
      drawEdge(sx + sw, sy + sh, sx, sy + sh)
      drawEdge(sx, sy + sh, sx, sy)
      c.closePath()
      c.stroke()

      // 内框双线与典雅角隅纹饰
      const in1 = Math.max(3, Math.round(sw * 0.085))
      c.lineWidth = Math.max(0.8, sw * 0.008)
      c.strokeRect(sx + in1, sy + in1, sw - 2 * in1, sh - 2 * in1)
      const in2 = in1 + Math.max(2, Math.round(sw * 0.032))
      c.lineWidth = Math.max(0.6, sw * 0.006)
      c.strokeRect(sx + in2, sy + in2, sw - 2 * in2, sh - 2 * in2)

      // 邮票角标字样
      const stampFont = Math.max(6, Math.round(sw * 0.09))
      c.font = fontSpec(`${stampFont}px FFMono, FFSans`)
      c.textAlign = 'right'
      c.textBaseline = 'top'
      c.fillText('ARCHIVE', sx + sw - in2 - 3, sy + in2 + 3)
      c.textAlign = 'left'
      c.textBaseline = 'bottom'
      c.fillText('№ 01', sx + in2 + 3, sy + sh - in2 - 3)
      c.restore()

      // 圆形邮戳微印（双环 + 温和波纹销印线，严格位于安全画布内不触及照片）
      c.save()
      c.globalAlpha = 0.26
      const pmR = Math.max(12, Math.round(sw * 0.34))
      const pmCx = Math.max(pmR + 4, sx - Math.round(sw * 0.14))
      const pmCy = Math.min(ch - pmR - 3, sy + sh - Math.round(sh * 0.04))
      c.strokeStyle = ink
      c.fillStyle = ink
      c.lineWidth = Math.max(0.8, sw * 0.011)
      c.beginPath(); c.arc(pmCx, pmCy, pmR, 0, Math.PI * 2); c.stroke()
      c.lineWidth = Math.max(0.6, sw * 0.007)
      c.beginPath(); c.arc(pmCx, pmCy, pmR * 0.68, 0, Math.PI * 2); c.stroke()

      // 邮戳年款 / 档案小字（舒适居于内环之中）
      const yearStr = (info.date && /^\d{4}/.test(info.date) ? info.date.slice(0, 4) : 'POST')
      const pmFont = Math.max(5, Math.round(pmR * 0.25))
      c.font = fontSpec(`${pmFont}px FFMono, FFSans`)
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(yearStr, pmCx, pmCy)

      // 三道短波浪销印线向右轻轻掠过邮票左下角
      c.lineWidth = Math.max(0.7, sw * 0.008)
      for (let wIdx = -1; wIdx <= 1; wIdx++) {
        const wy = pmCy + wIdx * (pmR * 0.30)
        const wxStart = Math.min(cw - 4, pmCx + pmR * 0.78)
        const wxEnd = Math.min(cw - 2, sx + sw * 0.72)
        if (wxEnd > wxStart + 6) {
          c.beginPath()
          for (let s = 0; s <= 12; s++) {
            const t = s / 12
            const px = wxStart + (wxEnd - wxStart) * t
            const py = wy + Math.sin(t * Math.PI * 3 + wIdx * 0.6) * (pmR * 0.08)
            if (s === 0) c.moveTo(px, py)
            else c.lineTo(px, py)
          }
          c.stroke()
        }
      }
      c.restore()

      const stampRect = {x: zoneX, y: zoneY, width: cw, height: ch}
      if (!rectsOverlap(stampRect, l.photo, 2) && !rectsOverlap(stampRect, paintBleed, 2)) {
        layers.push({input: await toWorkingPng(canvas.toBuffer('image/png')), left: zoneX, top: zoneY})
      }
    }
  }

  // 2. 页脚区：文字块与四色色卡之间的安全缝隙竖向分隔线 + 右侧极淡横格记事微线（绝不压文字、不压色卡）
  const tx = l.text
  const bottomAvail = l.height - (tx.y + tx.height)
  const sepColor = '#6B5F53'

  if (l.layout === 'stacked' && typesetInfo) {
    const gapLeft = tx.x + typesetInfo.textMaxX
    const gapRight = tx.x + typesetInfo.paletteX
    const gapW = gapRight - gapLeft
    if (gapW >= 8) {
      const divX = Math.round((gapLeft + gapRight) / 2)
      const divTop = tx.y + Math.round(tx.height * 0.12)
      const divBot = tx.y + Math.round(tx.height * 0.88)
      const divH = Math.max(8, divBot - divTop)
      const divW = Math.max(2, Math.round(tx.width * 0.002))
      const dc = createCanvas(divW, divH)
      const dctx = dc.getContext('2d')
      dctx.globalAlpha = 0.25
      dctx.strokeStyle = sepColor
      dctx.lineWidth = Math.max(1, Math.round(tx.width * 0.001))
      dctx.beginPath()
      dctx.moveTo(divW / 2, 0)
      dctx.lineTo(divW / 2, divH)
      dctx.stroke()
      layers.push({input: await toWorkingPng(dc.toBuffer('image/png')), left: divX - Math.floor(divW / 2), top: divTop})

      // 右侧极淡横格记事微线：有色标文字时置于页脚下沿安全带，无色标文字时置于色卡下方空白带
      const ruleX0 = Math.round(divX + Math.max(10, gapW * 0.55))
      const ruleX1 = tx.x + tx.width
      const ruleW = ruleX1 - ruleX0
      if (ruleW >= 40) {
        const hasSpaceBelowSwatches = !typesetInfo.labels && (tx.height - typesetInfo.paletteBottom) >= 34
        const bandTop = hasSpaceBelowSwatches
          ? tx.y + Math.round(typesetInfo.paletteBottom + 12)
          : tx.y + tx.height + Math.max(6, Math.round(bottomAvail * 0.14))
        const bandBot = hasSpaceBelowSwatches
          ? tx.y + tx.height - 6
          : l.height - Math.max(8, Math.round(bottomAvail * 0.26))
        const bandH = bandBot - bandTop
        if (bandH >= 14) {
          const lineCount = bandH >= 36 ? 3 : 2
          const rc = createCanvas(ruleW, bandH)
          const rctx = rc.getContext('2d')
          rctx.globalAlpha = 0.19
          rctx.strokeStyle = sepColor
          rctx.lineWidth = Math.max(1, Math.round(tx.width * 0.00075))
          for (let idx = 0; idx < lineCount; idx++) {
            const ry = Math.round((idx + 0.5) * (bandH / lineCount))
            rctx.beginPath()
            rctx.moveTo(0, ry)
            rctx.lineTo(ruleW, ry)
            rctx.stroke()
          }
          layers.push({input: await toWorkingPng(rc.toBuffer('image/png')), left: ruleX0, top: bandTop})
        }
      }
    }
  } else if (l.layout === 'side-by-side') {
    const paintRight = paintBleed.x + paintBleed.width
    const gapW = tx.x - paintRight
    if (gapW >= 14) {
      const divX = Math.round((paintRight + tx.x) / 2)
      const divTop = tx.y + Math.round(tx.height * 0.10)
      const divH = Math.max(10, Math.round(tx.height * 0.80))
      const divW = Math.max(2, Math.round(tx.width * 0.004))
      const dc = createCanvas(divW, divH)
      const dctx = dc.getContext('2d')
      dctx.globalAlpha = 0.24
      dctx.strokeStyle = sepColor
      dctx.lineWidth = Math.max(1, Math.round(tx.width * 0.0022))
      dctx.beginPath()
      dctx.moveTo(divW / 2, 0)
      dctx.lineTo(divW / 2, divH)
      dctx.stroke()
      layers.push({input: await toWorkingPng(dc.toBuffer('image/png')), left: divX - Math.floor(divW / 2), top: divTop})
    }
    if (typesetInfo && typesetInfo.textGroupBottom > 0 && typesetInfo.paletteTop - typesetInfo.textGroupBottom >= 10) {
      const sepY = tx.y + Math.round((typesetInfo.textGroupBottom + typesetInfo.paletteTop) / 2)
      const ruleW = Math.round(tx.width * 0.92)
      const rc = createCanvas(ruleW, 3)
      const rctx = rc.getContext('2d')
      rctx.globalAlpha = 0.21
      rctx.strokeStyle = sepColor
      rctx.lineWidth = 1
      rctx.beginPath(); rctx.moveTo(0, 1.5); rctx.lineTo(ruleW, 1.5); rctx.stroke()
      layers.push({input: await toWorkingPng(rc.toBuffer('image/png')), left: tx.x, top: sepY - 1})
    }
  }
}

async function addAlbumDecor(layers, ctx) {
  const {layout: l, painting, bleed, frameNo, toWorkingPng} = ctx
  const paintBleed = {
    x: painting.x - bleed.left,
    y: painting.y - bleed.top,
    width: painting.width + bleed.left + bleed.right,
    height: painting.height + bleed.top + bleed.bottom
  }
  const bottomSpace = l.height - (l.text.y + l.text.height)

  // 1. 图录单线版心框（遇到油画及其外延区自动柔化退让，绝不穿切油画）
  const bx0 = Math.min(l.photo.x - 6, Math.max(10, Math.round(l.width * 0.056)))
  const bx1 = Math.max(l.photo.x + l.photo.width + 6, l.width - Math.max(10, Math.round(l.width * 0.044)))
  const by0 = Math.min(l.photo.y - 6, Math.max(10, Math.round(l.photo.y * 0.36)))
  const by1 = Math.max(
    l.text.y + l.text.height + 6,
    l.height - Math.max(18, Math.round(bottomSpace * 0.46))
  )

  if (bx1 - bx0 > 40 && by1 - by0 > 40 && by1 < l.height - 10) {
    const borderW = Math.max(1, Math.min(3, Math.round(l.width * 0.0007)))
    const fadeZone = Math.max(14, Math.round(Math.min(l.width, l.height) * 0.025))
    const avoidRects = [paintBleed, l.photo, l.text]

    const distToRect = (px, py, r) => {
      const dx = px < r.x ? r.x - px : px >= r.x + r.width ? px - (r.x + r.width - 1) : 0
      const dy = py < r.y ? r.y - py : py >= r.y + r.height ? py - (r.y + r.height - 1) : 0
      return Math.hypot(dx, dy)
    }
    const alphaAt = (px, py) => {
      let minD = Infinity
      for (const r of avoidRects) {
        const d = distToRect(px, py, r)
        if (d < minD) minD = d
      }
      if (minD <= 4) return 0
      const f = minD >= fadeZone ? 1 : smoothstep(4, fadeZone, minD)
      return 0.30 * f
    }

    const boxW = bx1 - bx0 + 1
    const boxH = by1 - by0 + 1
    const rgb = [98, 84, 68]

    const makeHoriz = async yPos => {
      const buf = Buffer.alloc(boxW * borderW * 4)
      for (let dy = 0; dy < borderW; dy++) {
        for (let dx = 0; dx < boxW; dx++) {
          const a = alphaAt(bx0 + dx, yPos + dy)
          if (a <= 0) continue
          const o = (dy * boxW + dx) * 4
          buf[o] = rgb[0]; buf[o + 1] = rgb[1]; buf[o + 2] = rgb[2]; buf[o + 3] = Math.round(a * 255)
        }
      }
      const png = await sharp(buf, {raw: {width: boxW, height: borderW, channels: 4}}).png().toBuffer()
      layers.push({input: await toWorkingPng(png), left: bx0, top: yPos})
    }
    const makeVert = async xPos => {
      const innerH = Math.max(1, boxH - 2 * borderW)
      const buf = Buffer.alloc(borderW * innerH * 4)
      for (let dy = 0; dy < innerH; dy++) {
        for (let dx = 0; dx < borderW; dx++) {
          const a = alphaAt(xPos + dx, by0 + borderW + dy)
          if (a <= 0) continue
          const o = (dy * borderW + dx) * 4
          buf[o] = rgb[0]; buf[o + 1] = rgb[1]; buf[o + 2] = rgb[2]; buf[o + 3] = Math.round(a * 255)
        }
      }
      const png = await sharp(buf, {raw: {width: borderW, height: innerH, channels: 4}}).png().toBuffer()
      layers.push({input: await toWorkingPng(png), left: xPos, top: by0 + borderW})
    }
    await Promise.all([
      makeHoriz(by0),
      makeHoriz(by1 - borderW + 1),
      makeVert(bx0),
      makeVert(bx1 - borderW + 1)
    ])
  }

  // 2. 底缘安全留白处极简图录编号微注（如 PLATE · 01A）
  const plateBandTop = Math.max(by1 + 2, l.text.y + l.text.height + 2)
  const plateBandH = l.height - plateBandTop - 2
  if (plateBandH >= 12) {
    const label = `PLATE · ${String(frameNo || '01A').toUpperCase()}`
    const fSize = Math.max(8, Math.min(20, Math.round(l.width * 0.0068), Math.floor(plateBandH * 0.56)))
    const cw = Math.min(l.width - 20, Math.max(140, Math.round(fSize * label.length * 1.4)))
    const ch = Math.max(14, Math.min(plateBandH, Math.round(fSize * 2.1)))
    const canvas = createCanvas(cw, ch)
    const c = canvas.getContext('2d')
    c.font = fontSpec(`${fSize}px FFMono, FFSans`)
    c.letterSpacing = `${(fSize * 0.18).toFixed(2)}px`
    c.fillStyle = '#6D5E4C'
    c.globalAlpha = 0.72
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(label, cw / 2, ch / 2, cw - 8)
    const left = Math.round((l.width - cw) / 2)
    const top = plateBandTop + Math.round((plateBandH - ch) / 2)
    layers.push({input: await toWorkingPng(canvas.toBuffer('image/png')), left, top})
  }
}

async function addXuanDecor(layers, ctx) {
  const {layout: l, painting, bleed, toWorkingPng} = ctx
  const paintBleed = {
    x: painting.x - bleed.left,
    y: painting.y - bleed.top,
    width: painting.width + bleed.left + bleed.right,
    height: painting.height + bleed.top + bleed.bottom
  }
  const tx = l.text
  const rightMargin = l.width - (tx.x + tx.width)
  const edgePad = Math.max(6, Math.round(rightMargin * 0.14))
  const sealSize = Math.max(18, Math.min(48, Math.round(Math.min(l.width, l.height) * 0.022)))
  const sealX = Math.min(l.width - edgePad - sealSize, tx.x + tx.width + Math.max(8, Math.round(rightMargin * 0.20)))
  const sealY = Math.min(l.height - edgePad - sealSize, Math.max(tx.y, tx.y + tx.height - sealSize))

  if (sealX >= tx.x + tx.width + 6 && sealX + sealSize <= l.width - 4 && sealY >= tx.y) {
    const sealRect = {x: sealX, y: sealY, width: sealSize, height: sealSize}
    if (!rectsOverlap(sealRect, l.photo, 2) && !rectsOverlap(sealRect, paintBleed, 2) && !rectsOverlap(sealRect, tx, 2)) {
      const canvas = createCanvas(sealSize, sealSize)
      const c = canvas.getContext('2d')
      const cinnabar = '#9E3B33'
      const pad = Math.max(1.5, sealSize * 0.06)
      const inner = sealSize - pad * 2
      const strokeW = Math.max(1.6, sealSize * 0.088)

      c.save()
      c.globalAlpha = 0.84
      c.strokeStyle = cinnabar
      c.fillStyle = cinnabar
      c.lineWidth = strokeW
      c.lineJoin = 'round'
      c.lineCap = 'round'

      // 古朴圆角篆刻方印外框（四角微缺口增加金石刀意）
      const r = Math.max(1.5, sealSize * 0.08)
      c.beginPath()
      c.moveTo(pad + r, pad)
      c.lineTo(pad + inner - r, pad)
      c.quadraticCurveTo(pad + inner, pad, pad + inner, pad + r)
      c.lineTo(pad + inner, pad + inner - r)
      c.quadraticCurveTo(pad + inner, pad + inner, pad + inner - r, pad + inner)
      c.lineTo(pad + r, pad + inner)
      c.quadraticCurveTo(pad, pad + inner, pad, pad + inner - r)
      c.lineTo(pad, pad + r)
      c.quadraticCurveTo(pad, pad, pad + r, pad)
      c.stroke()

      // 印心抽象金石分格篆印纹（双格朱文闲章：纵脊分栏 + 左三叠横篆 + 右日月山形意象）
      const xA = pad + inner * 0.16, xB = pad + inner * 0.84
      const yA = pad + inner * 0.18, yB = pad + inner * 0.82
      const midX = pad + inner * 0.46
      const midY = pad + inner * 0.50
      c.lineWidth = Math.max(1.1, strokeW * 0.68)
      c.beginPath()
      // 纵界栏线
      c.moveTo(midX, yA)
      c.lineTo(midX, yB)
      // 左栏：古朴金石三叠横格与立柱
      c.moveTo(xA, yA + (yB - yA) * 0.16)
      c.lineTo(midX - inner * 0.08, yA + (yB - yA) * 0.16)
      c.moveTo(xA, midY)
      c.lineTo(midX - inner * 0.08, midY)
      c.moveTo(xA, yB - (yB - yA) * 0.16)
      c.lineTo(midX - inner * 0.08, yB - (yB - yA) * 0.16)
      c.moveTo((xA + midX - inner * 0.08) * 0.5, yA + (yB - yA) * 0.16)
      c.lineTo((xA + midX - inner * 0.08) * 0.5, yB - (yB - yA) * 0.16)
      // 右栏：拱形山脊与印框呼应
      const rx0 = midX + inner * 0.10, rx1 = xB
      c.moveTo(rx0, yA + (yB - yA) * 0.30)
      c.lineTo(rx1, yA + (yB - yA) * 0.30)
      c.moveTo(rx0, yB)
      c.lineTo(rx0, yA + (yB - yA) * 0.56)
      c.lineTo((rx0 + rx1) * 0.5, yA + (yB - yA) * 0.44)
      c.lineTo(rx1, yA + (yB - yA) * 0.56)
      c.lineTo(rx1, yB)
      c.stroke()
      // 右栏顶部小方日印点
      const dotS = Math.max(1.4, strokeW * 0.95)
      c.fillRect((rx0 + rx1) * 0.5 - dotS * 0.5, yA + (yB - yA) * 0.05, dotS, dotS)

      // 印泥微孔颗粒（石印钤盖在宣纸上的天然飞白质感）
      const rand = rng(SEED + 455)
      c.globalCompositeOperation = 'destination-out'
      const specks = Math.max(8, Math.round(sealSize * 0.55))
      for (let k = 0; k < specks; k++) {
        c.globalAlpha = 0.25 + rand() * 0.30
        c.beginPath()
        c.arc(rand() * sealSize, rand() * sealSize, Math.max(0.4, sealSize * (0.015 + rand() * 0.02)), 0, Math.PI * 2)
        c.fill()
      }
      c.restore()

      layers.push({input: await toWorkingPng(canvas.toBuffer('image/png')), left: sealX, top: sealY})
    }
  }
}

export async function buildPaperDecorLayers(paperId = 'linen', ctx) {
  const spec = getPaperSpec(paperId)
  const {layout: l, painting, bleed, crop, solid, toWorkingPng} = ctx
  const layers = []
  const pw = l.photo.width
  const paintBleed = {
    x: painting.x - bleed.left,
    y: painting.y - bleed.top,
    width: painting.width + bleed.left + bleed.right,
    height: painting.height + bleed.top + bleed.bottom
  }

  // 1. 照片外圈协调收边（无胶片黑边时绘制，严格处于 l.photo 之外）
  if (!crop) {
    if (spec.id === 'linen') {
      await addSolidFrame(layers, l.photo, Math.max(1, Math.round(pw * 0.002)), Math.max(1, Math.round(pw * 0.00065)), [168, 150, 128], solid)
    } else if (spec.id === 'postcard') {
      const g1 = Math.max(2, Math.round(pw * 0.0022)), w1 = Math.max(1, Math.round(pw * 0.00065))
      const g2 = g1 + w1 + Math.max(2, Math.round(pw * 0.0026)), w2 = Math.max(1, Math.round(pw * 0.0005))
      await addSolidFrame(layers, l.photo, g1, w1, [166, 152, 134], solid)
      await addSolidFrame(layers, l.photo, g2, w2, [196, 184, 166], solid)
    } else if (spec.id === 'album') {
      await addSolidFrame(layers, l.photo, Math.max(1, Math.round(pw * 0.0022)), Math.max(1, Math.round(pw * 0.0006)), [148, 134, 114], solid)
    } else if (spec.id === 'cotton') {
      await addSolidFrame(layers, l.photo, Math.max(1, Math.round(pw * 0.002)), Math.max(1, Math.round(pw * 0.00055)), [175, 178, 182], solid)
    } else if (spec.id === 'xuan') {
      await addSolidFrame(layers, l.photo, Math.max(1, Math.round(pw * 0.002)), Math.max(1, Math.round(pw * 0.0006)), [108, 100, 88], solid)
    }
  }

  // 2. 纸基专属载体细节（严格避让照片 1:1 区、油画及延展区、页脚文字与四色色卡）
  if (spec.id === 'cotton') {
    await addCottonDebossMark(layers, l.photo, paintBleed, !!crop, toWorkingPng)
  } else if (spec.id === 'postcard') {
    await addPostcardDecor(layers, ctx)
  } else if (spec.id === 'album') {
    await addAlbumDecor(layers, ctx)
  } else if (spec.id === 'xuan') {
    await addXuanDecor(layers, ctx)
  }

  return layers
}
