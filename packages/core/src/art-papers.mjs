// art-5.2 五种离线艺术纸基引擎：质感底图、洒金宣纸、典藏级工艺装饰（支持 rich / minimal）与零侵入隔离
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

function distToRect(px, py, r) {
  const dx = px < r.x ? r.x - px : px >= r.x + r.width ? px - (r.x + r.width - 1) : 0
  const dy = py < r.y ? r.y - py : py >= r.y + r.height ? py - (r.y + r.height - 1) : 0
  return Math.hypot(dx, dy)
}

function paintLinenBase(data, width, height, rich = true) {
  const PAPER = [245, 234, 212], PAPER_AGE = [10, 14, 20]
  for (let y = 0; y < height; y++) {
    const ny = (y + 0.5) / height
    const weftSlub = (vnoise(1.7, ny * 42, 64, SEED + 27) - 0.5) * 5.2 + (vnoise(3.1, ny * 120, 128, SEED + 29) - 0.5) * 2.6
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5) / width
      const distance = Math.min(nx, ny, 1 - nx, 1 - ny)
      const rim = Math.max(0, 1 - distance / 0.14)
      const age = rim * rim * (3 - 2 * rim) * (0.52 + 0.60 * vnoise(nx * 14, ny * 14, 64, SEED + 4))
      // 典藏模式下内画框木条轻微压痕暗影（远离 0.103 暖度采点区，位于 distance ~ 0.032）
      const stretcherBand = rich ? Math.exp(-Math.pow((distance - 0.034) / 0.008, 2)) * 4.5 : 0
      const warpSlub = (vnoise(nx * 48, ny * 1.8, 64, SEED + 21) - 0.5) * 6.2 + (vnoise(nx * 138, ny * 4.5, 128, SEED + 23) - 0.5) * 2.8
      const gessoSweep = (vnoise(nx * 9.5, ny * 3.2, 32, SEED + 33) - 0.5) * 6.8 + (vnoise(nx * 24, ny * 7.5, 64, SEED + 35) - 0.5) * 3.4
      const cloud = (vnoise(nx * 11, ny * 11, 64, SEED) - 0.5) * 9.5 + (vnoise(nx * 32, ny * 32, 128, SEED + 1) - 0.5) * 4.5
      const wash = (vnoise(nx * 3.6, ny * 3.1, 32, SEED + 13) - 0.35) * 5.2
      const stripe = warpSlub + weftSlub * 0.85 + gessoSweep * 0.65
      const i = (y * width + x) * 3
      for (let ch = 0; ch < 3; ch++) {
        const toneBias = ch === 0 ? 0.92 : ch === 1 ? 1.0 : 1.12
        const v = PAPER[ch] + cloud * 0.52 + stripe * toneBias * 0.68 - age * PAPER_AGE[ch] * 0.86 - ch * wash * 0.58 - stretcherBand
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
  for (let k = 0; k < 24; k++) {
    let fx = rand(), fy = rand()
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

      let gutter = 0
      if (nx < 0.085) {
        const t = 1 - nx / 0.085
        const crease = 0.93 + 0.07 * vnoise(nx * 40, ny * 5, 64, SEED + 209)
        gutter = Math.pow(t, 1.55) * crease
      }

      const outerDist = Math.min(1 - nx, ny, 1 - ny)
      const outerRim = Math.max(0, 1 - outerDist / 0.095)
      const outerAge = outerRim * outerRim * (3 - 2 * outerRim) * (0.42 + 0.30 * vnoise(nx * 10, ny * 10, 32, SEED + 211))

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

function paintXuanBase(data, width, height, rich = true) {
  const BASE = [242, 234, 215]
  for (let y = 0; y < height; y++) {
    const ny = (y + 0.5) / height
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5) / width
      const distance = Math.min(nx, ny, 1 - nx, 1 - ny)
      const deckleNoise = (vnoise(nx * 26, ny * 26, 64, SEED + 407) - 0.5) * 0.016 + (vnoise(nx * 85, ny * 85, 128, SEED + 409) - 0.5) * 0.006
      const dTea = Math.max(0, 1 - Math.max(0, distance + deckleNoise) / 0.11)
      const teaHalo = dTea * dTea * (3 - 2 * dTea) * (0.55 + 0.45 * vnoise(nx * 10, ny * 10, 32, SEED + 411))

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
  const fiberCount = 92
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
      ? `rgba(255, 251, 242, ${(0.15 + rand() * 0.11).toFixed(3)})`
      : `rgba(146, 128, 102, ${(0.055 + rand() * 0.042).toFixed(3)})`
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

  for (let d = 0; d < 28; d++) {
    const cx = rand() * width, cy = rand() * height
    const r = Math.max(0.4, (0.45 + rand() * 0.55) * scale)
    ctx.fillStyle = `rgba(92, 82, 62, ${(0.11 + rand() * 0.10).toFixed(3)})`
    ctx.beginPath()
    ctx.ellipse(cx, cy, r * (0.8 + rand() * 0.6), r * (0.7 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }

  // 典藏模式：细碎东方手工洒金宣箔点（避开左上角基准采点区）
  if (rich) {
    const gRand = rng(SEED + 488)
    const fleckCount = 68
    for (let k = 0; k < fleckCount; k++) {
      let fx = gRand() * width
      let fy = gRand() * height
      // 偏向留白边框处洒金，且严格避开 (0..40, 0..40) 基准角点
      if (fx < width * 0.04 && fy < height * 0.05) {
        fx += width * 0.08
      }
      const r = Math.max(0.9, (1.1 + gRand() * 2.5) * scale)
      const sides = 4 + Math.floor(gRand() * 3)
      const rot = gRand() * Math.PI * 2
      ctx.save()
      ctx.fillStyle = k % 3 === 0
        ? `rgba(218, 184, 102, ${(0.42 + gRand() * 0.26).toFixed(3)})`
        : `rgba(198, 158, 72, ${(0.34 + gRand() * 0.24).toFixed(3)})`
      ctx.beginPath()
      for (let s = 0; s < sides; s++) {
        const a = rot + (s / sides) * Math.PI * 2
        const rr = r * (0.55 + gRand() * 0.65)
        const px = fx + Math.cos(a) * rr
        const py = fy + Math.sin(a) * rr
        if (s === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
  }

  const outRgba = ctx.getImageData(0, 0, width, height).data
  for (let p = 0, q = 0; p < data.length; p += 3, q += 4) {
    data[p] = outRgba[q]
    data[p + 1] = outRgba[q + 1]
    data[p + 2] = outRgba[q + 2]
  }
}

export function buildPaperBase(paperId = 'linen', cardWidth, cardHeight, edge = 1280, decor = 'rich') {
  const spec = getPaperSpec(paperId)
  const scale = Math.min(1, edge / Math.max(cardWidth, cardHeight))
  const width = Math.max(1, Math.round(cardWidth * scale))
  const height = Math.max(1, Math.round(cardHeight * scale))
  const data = Buffer.alloc(width * height * 3)
  const rich = decor !== 'minimal'

  if (spec.id === 'postcard') paintPostcardBase(data, width, height)
  else if (spec.id === 'album') paintAlbumBase(data, width, height)
  else if (spec.id === 'cotton') paintCottonBase(data, width, height)
  else if (spec.id === 'xuan') paintXuanBase(data, width, height, rich)
  else paintLinenBase(data, width, height, rich)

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

// 通用柔化避让画栏框（遇 photo / paintBleed / l.text 自动平滑退让，绝不穿切）
async function addSafeFolioBorder(layers, box, opts, avoidRects, toWorkingPng) {
  const {bx0, by0, bx1, by1} = box
  const {rgb, borderW, maxAlpha, doubleGap = 0, innerW = 1, fret = false} = opts
  const boxW = bx1 - bx0 + 1, boxH = by1 - by0 + 1
  if (boxW <= 40 || boxH <= 40) return

  const fadeZone = Math.max(14, Math.round(Math.min(boxW, boxH) * 0.028))
  const alphaAt = (px, py, mul = 1) => {
    let minD = Infinity
    for (const r of avoidRects) {
      const d = distToRect(px, py, r)
      if (d < minD) minD = d
    }
    if (minD <= 4) return 0
    const f = minD >= fadeZone ? 1 : smoothstep(4, fadeZone, minD)
    return maxAlpha * mul * f
  }

  const paintStrip = async (x0, y0, w, h, horiz, mul = 1) => {
    if (w < 1 || h < 1) return
    const buf = Buffer.alloc(w * h * 4)
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const a = alphaAt(x0 + dx, y0 + dy, mul)
        if (a <= 0) continue
        const o = (dy * w + dx) * 4
        buf[o] = rgb[0]; buf[o + 1] = rgb[1]; buf[o + 2] = rgb[2]; buf[o + 3] = Math.round(a * 255)
      }
    }
    const png = await sharp(buf, {raw: {width: w, height: h, channels: 4}}).png().toBuffer()
    layers.push({input: await toWorkingPng(png), left: x0, top: y0})
  }

  const jobs = [
    paintStrip(bx0, by0, boxW, borderW, true, 1),
    paintStrip(bx0, by1 - borderW + 1, boxW, borderW, true, 1),
    paintStrip(bx0, by0 + borderW, borderW, Math.max(1, boxH - 2 * borderW), false, 1),
    paintStrip(bx1 - borderW + 1, by0 + borderW, borderW, Math.max(1, boxH - 2 * borderW), false, 1)
  ]
  if (doubleGap >= 3 && boxW > doubleGap * 4 && boxH > doubleGap * 4) {
    const ix0 = bx0 + borderW + doubleGap
    const iy0 = by0 + borderW + doubleGap
    const ix1 = bx1 - borderW - doubleGap
    const iy1 = by1 - borderW - doubleGap
    const iw = ix1 - ix0 + 1, ih = iy1 - iy0 + 1
    jobs.push(
      paintStrip(ix0, iy0, iw, innerW, true, 0.72),
      paintStrip(ix0, iy1 - innerW + 1, iw, innerW, true, 0.72),
      paintStrip(ix0, iy0 + innerW, innerW, Math.max(1, ih - 2 * innerW), false, 0.72),
      paintStrip(ix1 - innerW + 1, iy0 + innerW, innerW, Math.max(1, ih - 2 * innerW), false, 0.72)
    )
  }
  await Promise.all(jobs)

  // 古典折角/菱花角饰（严格在四角安全区且避让主体）
  if (fret) {
    const cLen = Math.max(10, Math.round(Math.min(boxW, boxH) * 0.026))
    const colStr = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`
    for (const [cx, cy, sx, sy] of [
      [bx0, by0, 1, 1],
      [bx1 - cLen, by0, -1, 1],
      [bx0, by1 - cLen, 1, -1],
      [bx1 - cLen, by1 - cLen, -1, -1]
    ]) {
      const rect = {x: cx, y: cy, width: cLen + 2, height: cLen + 2}
      if (avoidRects.some(r => rectsOverlap(rect, r, 6))) continue
      const c = createCanvas(cLen + 2, cLen + 2)
      const g = c.getContext('2d')
      g.globalAlpha = maxAlpha * 0.95
      g.strokeStyle = colStr
      g.lineWidth = Math.max(1, borderW * 0.95)
      const ox = sx > 0 ? 1 : cLen + 1
      const oy = sy > 0 ? 1 : cLen + 1
      g.beginPath()
      g.moveTo(ox + sx * cLen * 0.75, oy + sy * (borderW + doubleGap + 4))
      g.lineTo(ox + sx * (borderW + doubleGap + 4), oy + sy * (borderW + doubleGap + 4))
      g.lineTo(ox + sx * (borderW + doubleGap + 4), oy + sy * cLen * 0.75)
      g.stroke()
      layers.push({input: await toWorkingPng(c.toBuffer('image/png')), left: cx, top: cy})
    }
  }
}

// 安全居中页眉横条（严格置于 l.photo 上方留白带内，并返回占用矩形供画栏避让）
async function addTopHeaderLine(layers, l, text, colorHex, alpha, toWorkingPng, ornament = true) {
  const bandH = l.photo.y - 10
  if (bandH < 22) return null
  const fSize = Math.max(8, Math.min(18, Math.round(l.width * 0.0068), Math.floor(bandH * 0.34)))
  const cw = Math.min(l.width - 64, Math.round(l.photo.width * 0.78))
  const ch = Math.max(16, Math.round(fSize * 1.9))
  if (cw < 160 || ch > bandH) return null
  const canvas = createCanvas(cw, ch)
  const c = canvas.getContext('2d')
  c.font = fontSpec(`${fSize}px FFMono, FFSans`)
  c.letterSpacing = `${(fSize * 0.22).toFixed(2)}px`
  c.fillStyle = colorHex
  c.strokeStyle = colorHex
  c.globalAlpha = alpha
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const cy = ch / 2
  c.fillText(text, cw / 2, cy, cw * 0.62)
  if (ornament) {
    const tw = Math.min(cw * 0.62, c.measureText(text).width)
    const gap = Math.max(10, fSize * 1.1)
    const ruleLen = Math.min(cw * 0.22, (cw - tw) / 2 - gap - 8)
    if (ruleLen > 16) {
      c.lineWidth = Math.max(0.8, fSize * 0.08)
      c.globalAlpha = alpha * 0.52
      c.beginPath()
      c.moveTo(cw / 2 - tw / 2 - gap, cy)
      c.lineTo(cw / 2 - tw / 2 - gap - ruleLen, cy)
      c.moveTo(cw / 2 + tw / 2 + gap, cy)
      c.lineTo(cw / 2 + tw / 2 + gap + ruleLen, cy)
      c.stroke()
      // 对称小菱形饰点
      c.globalAlpha = alpha * 0.75
      const d = Math.max(2, fSize * 0.18)
      for (const sx of [cw / 2 - tw / 2 - gap * 0.55, cw / 2 + tw / 2 + gap * 0.55]) {
        c.beginPath()
        c.moveTo(sx, cy - d); c.lineTo(sx + d, cy); c.lineTo(sx, cy + d); c.lineTo(sx - d, cy)
        c.closePath(); c.fill()
      }
    }
  }
  const left = Math.round((l.width - cw) / 2)
  const top = Math.max(12, Math.round((l.photo.y - ch) * 0.52))
  layers.push({input: await toWorkingPng(canvas.toBuffer('image/png')), left, top})
  return {x: left, y: top, width: cw, height: ch}
}

// 1. 老旧亚麻油画布典藏装饰
async function addLinenDecor(layers, ctx) {
  const {layout: l, painting, bleed, frameNo, decor, toWorkingPng} = ctx
  if (decor === 'minimal') return
  const paintBleed = {
    x: painting.x - bleed.left,
    y: painting.y - bleed.top,
    width: painting.width + bleed.left + bleed.right,
    height: painting.height + bleed.top + bleed.bottom
  }
  const avoid = [l.photo, paintBleed, l.text]

  // 1) 顶缘画室抬眉
  await addTopHeaderLine(layers, l, `ATELIER STUDY  ·  NO. ${String(frameNo || '01A').toUpperCase()}`, '#5E4934', 0.54, toWorkingPng, true)

  // 2) 四角画室古铜装裱角标（远离 (2,2) 基准角点与画心）
  const padOut = Math.max(30, Math.round(Math.min(l.width, l.height) * 0.032))
  const arm = Math.max(16, Math.round(Math.min(l.width, l.height) * 0.022))
  const lw = Math.max(1.2, l.width * 0.0009)
  const bronze = '#69523D'
  const corners = [
    [padOut, padOut, 1, 1],
    [l.width - padOut - arm, padOut, -1, 1],
    [padOut, l.height - padOut - arm, 1, -1],
    [l.width - padOut - arm, l.height - padOut - arm, -1, -1]
  ]
  for (const [cx, cy, sx, sy] of corners) {
    const rect = {x: cx, y: cy, width: arm, height: arm}
    if (avoid.some(r => rectsOverlap(rect, r, 6))) continue
    const canvas = createCanvas(arm, arm)
    const c = canvas.getContext('2d')
    c.strokeStyle = bronze
    c.fillStyle = bronze
    c.globalAlpha = 0.50
    c.lineWidth = lw
    const ox = sx > 0 ? lw : arm - lw
    const oy = sy > 0 ? lw : arm - lw
    c.beginPath()
    c.moveTo(ox + sx * (arm - 4), oy)
    c.lineTo(ox, oy)
    c.lineTo(ox, oy + sy * (arm - 4))
    c.stroke()
    // 内微斜角刻度 + 黄铜铆钉点
    c.globalAlpha = 0.36
    c.lineWidth = Math.max(0.8, lw * 0.65)
    const inOff = Math.max(4, arm * 0.24)
    c.beginPath()
    c.moveTo(ox + sx * (arm * 0.62), oy + sy * inOff)
    c.lineTo(ox + sx * inOff, oy + sy * inOff)
    c.lineTo(ox + sx * inOff, oy + sy * (arm * 0.62))
    c.stroke()
    c.globalAlpha = 0.58
    c.beginPath()
    c.arc(ox + sx * inOff * 1.4, oy + sy * inOff * 1.4, Math.max(1.4, arm * 0.08), 0, Math.PI * 2)
    c.fill()
    layers.push({input: await toWorkingPng(canvas.toBuffer('image/png')), left: cx, top: cy})
  }

  // 3) 页脚底部安全留白画室落款（严格置于 l.text 下方，不碰照片下缘或色卡上缘隔离带）
  const botTop = l.text.y + l.text.height + 8
  const botH = l.height - botTop - 10
  if (botH >= 18) {
    const label = 'OIL ON LINEN  ·  ARCHIVAL PRINT'
    const fSize = Math.max(8, Math.min(16, Math.round(l.width * 0.0056), Math.floor(botH * 0.45)))
    const cw = Math.min(l.width - 80, Math.round(fSize * label.length * 1.15))
    const ch = Math.max(14, Math.min(botH, Math.round(fSize * 1.8)))
    const canvas = createCanvas(cw, ch)
    const c = canvas.getContext('2d')
    c.font = fontSpec(`${fSize}px FFMono, FFSans`)
    c.letterSpacing = `${(fSize * 0.18).toFixed(2)}px`
    c.fillStyle = bronze
    c.globalAlpha = 0.48
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(label, cw / 2, ch / 2, cw - 8)
    layers.push({
      input: await toWorkingPng(canvas.toBuffer('image/png')),
      left: Math.round((l.width - cw) / 2),
      top: botTop + Math.round((botH - ch) / 2)
    })
  }
}

// 2. 冷白棉绒纸双层压凹画槽 + 干印钢印 + 版画编号
async function addCottonDebossMark(layers, photo, paintBleed, hasCrop, toWorkingPng, rich = true) {
  const pw = photo.width
  const innerGap = Math.max(1, Math.round(pw * 0.002))
  const innerWeight = Math.max(1, Math.round(pw * 0.00055))
  const maxBelow = Math.max(2, Math.floor((paintBleed.y - (photo.y + photo.height)) * 0.65))
  const maxSide = Math.min(photo.x, photo.y, maxBelow)
  const baseOuter = hasCrop
    ? Math.max(3, Math.round(pw * 0.006))
    : innerGap + innerWeight + Math.max(4, Math.round(pw * 0.0075))
  const bevelW = Math.max(3, Math.min(rich ? 10 : 8, Math.round(pw * (rich ? 0.0032 : 0.0026))))
  const plateGap = Math.min(baseOuter, Math.max(2, maxSide - bevelW - 1))
  if (plateGap < (hasCrop ? 2 : innerGap + innerWeight + 2)) return

  const x0 = photo.x - plateGap - bevelW
  const y0 = photo.y - plateGap - bevelW
  const totalW = pw + 2 * (plateGap + bevelW)
  const totalH = photo.height + 2 * (plateGap + bevelW)
  if (x0 < 1 || y0 < 1 || totalW <= 2 * bevelW || totalH <= 2 * bevelW) return

  const topBuf = Buffer.alloc(totalW * bevelW * 4)
  const botBuf = Buffer.alloc(totalW * bevelW * 4)
  const leftBuf = Buffer.alloc(bevelW * totalH * 4)
  const rightBuf = Buffer.alloc(bevelW * totalH * 4)

  const put = (buf, idx, r, g, b, a) => {
    buf[idx] = r; buf[idx + 1] = g; buf[idx + 2] = b; buf[idx + 3] = Math.round(a * 255)
  }

  const mul = rich ? 1.25 : 1.0
  for (let y = 0; y < bevelW; y++) {
    const t = y / Math.max(1, bevelW - 1)
    const shA = Math.min(0.32, (y === 0 ? 0.18 : 0.12 * (1 - t) + 0.025) * mul)
    const hiA = Math.min(0.88, (y === bevelW - 1 ? 0.07 : 0.78 * (1 - t) + 0.18))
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
      const shA = Math.min(0.32, (x === 0 ? 0.18 : 0.12 * (1 - t) + 0.025) * mul)
      const hiA = Math.min(0.88, (x === bevelW - 1 ? 0.07 : 0.78 * (1 - t) + 0.18))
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

async function addCottonDecor(layers, ctx) {
  const {layout: l, painting, bleed, crop, frameNo, decor, toWorkingPng} = ctx
  const paintBleed = {
    x: painting.x - bleed.left,
    y: painting.y - bleed.top,
    width: painting.width + bleed.left + bleed.right,
    height: painting.height + bleed.top + bleed.bottom
  }
  const rich = decor !== 'minimal'
  await addCottonDebossMark(layers, l.photo, paintBleed, !!crop, toWorkingPng, rich)
  if (!rich) return

  const avoid = [paintBleed, l.photo, l.text]

  // 1) 全页外围柔和盲压凹框（避让 (2,2) 角点及中心 margin 采样点）
  const bx0 = Math.max(30, Math.round(l.width * 0.036))
  const bx1 = l.width - Math.max(30, Math.round(l.width * 0.036))
  const by0 = Math.max(26, Math.round(l.photo.y * 0.34))
  const by1 = l.height - Math.max(26, Math.round(l.height * 0.032))
  if (bx1 - bx0 > 80 && by1 - by0 > 80) {
    await addSafeFolioBorder(layers, {bx0, by0, bx1, by1}, {
      rgb: [128, 132, 138],
      borderW: Math.max(1, Math.round(l.width * 0.00075)),
      maxAlpha: 0.26,
      doubleGap: Math.max(4, Math.round(l.width * 0.0028)),
      innerW: 1,
      fret: false
    }, avoid, toWorkingPng)
  }

  // 2) 四角精密版画十字对位准星
  const regR = Math.max(6, Math.min(14, Math.round(Math.min(l.width, l.height) * 0.0085)))
  const regPos = [
    [bx0 + regR * 2.2, by0 + regR * 2.2],
    [bx1 - regR * 2.2, by0 + regR * 2.2],
    [bx0 + regR * 2.2, by1 - regR * 2.2],
    [bx1 - regR * 2.2, by1 - regR * 2.2]
  ]
  for (const [rx, ry] of regPos) {
    const sz = Math.ceil(regR * 2.6)
    const rect = {x: Math.round(rx - sz / 2), y: Math.round(ry - sz / 2), width: sz, height: sz}
    if (avoid.some(r => rectsOverlap(rect, r, 6))) continue
    const c = createCanvas(sz, sz)
    const g = c.getContext('2d')
    g.strokeStyle = '#5B6068'
    g.globalAlpha = 0.42
    g.lineWidth = Math.max(0.8, sz * 0.045)
    g.beginPath()
    g.arc(sz / 2, sz / 2, regR * 0.62, 0, Math.PI * 2)
    g.moveTo(sz / 2 - regR, sz / 2); g.lineTo(sz / 2 + regR, sz / 2)
    g.moveTo(sz / 2, sz / 2 - regR); g.lineTo(sz / 2, sz / 2 + regR)
    g.stroke()
    layers.push({input: await toWorkingPng(c.toBuffer('image/png')), left: rect.x, top: rect.y})
  }

  // 3) 右下安全区：无色凹凸浮雕圆型干印钢印（Blind-Embossed Gallery Seal）
  const tx = l.text
  const rightMargin = l.width - (tx.x + tx.width)
  const sealD = Math.max(28, Math.min(72, Math.round(Math.min(l.width, l.height) * 0.036)))
  const sealX = Math.min(l.width - 20 - sealD, tx.x + tx.width + Math.max(8, Math.round((rightMargin - sealD) * 0.48)))
  const sealY = Math.min(l.height - 20 - sealD, Math.max(tx.y, tx.y + tx.height - sealD))
  if (sealX >= tx.x + tx.width + 6 && sealX + sealD <= l.width - 12 && sealY >= tx.y) {
    const sealRect = {x: sealX, y: sealY, width: sealD, height: sealD}
    if (!avoid.some(r => rectsOverlap(sealRect, r, 4))) {
      const c = createCanvas(sealD, sealD)
      const g = c.getContext('2d')
      const cx = sealD / 2, cy = sealD / 2, r0 = sealD * 0.43
      const drawEmboss = (dx, dy, color, alpha) => {
        g.save()
        g.translate(dx, dy)
        g.strokeStyle = color
        g.fillStyle = color
        g.globalAlpha = alpha
        g.lineWidth = Math.max(1.2, sealD * 0.042)
        g.beginPath(); g.arc(cx, cy, r0, 0, Math.PI * 2); g.stroke()
        g.lineWidth = Math.max(0.8, sealD * 0.025)
        g.beginPath(); g.arc(cx, cy, r0 * 0.72, 0, Math.PI * 2); g.stroke()
        // 压凸八角星徽与齿圈
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2
          g.beginPath()
          g.moveTo(cx + Math.cos(a) * r0 * 0.80, cy + Math.sin(a) * r0 * 0.80)
          g.lineTo(cx + Math.cos(a) * r0 * 0.94, cy + Math.sin(a) * r0 * 0.94)
          g.stroke()
        }
        g.beginPath()
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2
          const rr = k % 2 === 0 ? r0 * 0.36 : r0 * 0.15
          const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr
          if (k === 0) g.moveTo(px, py); else g.lineTo(px, py)
        }
        g.closePath(); g.fill()
        g.restore()
      }
      // 方向光照塑造立体干印：右下暗影 + 左上纯白亮棱
      drawEmboss(1.2, 1.2, '#2B2E33', 0.24)
      drawEmboss(-1.0, -1.0, '#FFFFFF', 0.82)
      layers.push({input: await toWorkingPng(c.toBuffer('image/png')), left: sealX, top: sealY})
    }
  }

  // 4) 左下安全留白：铅笔手写感版画限量编号 Ed. 1/1
  const edText = `Ed. 1/1  ·  A.P.  ·  NO. ${String(frameNo || '01A').toUpperCase()}`
  const botTop = l.text.y + l.text.height + 6
  const botH = l.height - botTop - 6
  if (botH >= 14) {
    const fSize = Math.max(8, Math.min(16, Math.round(l.width * 0.0055), Math.floor(botH * 0.50)))
    const cw = Math.min(l.width * 0.42, Math.max(160, Math.round(fSize * edText.length * 1.15)))
    const ch = Math.max(14, Math.min(botH, Math.round(fSize * 1.8)))
    const rect = {x: bx0 + 8, y: botTop + Math.round((botH - ch) / 2), width: cw, height: ch}
    if (!avoid.some(r => rectsOverlap(rect, r, 4))) {
      const c = createCanvas(cw, ch)
      const g = c.getContext('2d')
      g.font = fontSpec(`italic ${fSize}px FFSerif, FFSans`)
      g.fillStyle = '#4B5058'
      g.globalAlpha = 0.56
      g.textAlign = 'left'
      g.textBaseline = 'middle'
      g.fillText(edText, 0, ch / 2, cw - 4)
      layers.push({input: await toWorkingPng(c.toBuffer('image/png')), left: rect.x, top: rect.y})
    }
  }
}

// 3. 复古厚卡明信片典藏装饰
async function addPostcardDecor(layers, ctx) {
  const {layout: l, painting, bleed, info, typesetInfo, frameNo, decor, toWorkingPng} = ctx
  const rich = decor !== 'minimal'
  const paintBleed = {
    x: painting.x - bleed.left,
    y: painting.y - bleed.top,
    width: painting.width + bleed.left + bleed.right,
    height: painting.height + bleed.top + bleed.bottom
  }
  const avoid = [l.photo, paintBleed, l.text]

  // 典藏版：CARTE POSTALE 顶部抬眉
  if (rich) {
    await addTopHeaderLine(layers, l, 'CARTE POSTALE  ·  ARCHIVE EDITION', '#4A3F35', 0.52, toWorkingPng, true)
  }

  // 右上角纸边留白：锯齿邮票框（典藏模式内画山岳朝阳微型版画）+ 双环邮戳 + 5 道波纹销印
  const photoRight = l.photo.x + l.photo.width
  const rightMargin = l.width - photoRight
  const photoSafe = Math.max(8, Math.round(l.photo.width * 0.012))
  const edgePad = Math.max(10, Math.round(rightMargin * 0.14))
  const zoneX = photoRight + photoSafe
  const zoneW = l.width - edgePad - zoneX
  const maxBottomY = Math.min(l.photo.y + l.photo.height * 0.60, paintBleed.y - 12)
  const zoneY = Math.max(12, Math.round(l.photo.y * 0.36))
  const zoneH = maxBottomY - zoneY

  if (zoneW >= 32 && zoneH >= 40) {
    const stampW = Math.min(Math.round(zoneW * 0.62), Math.round(zoneH * 0.72))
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

      c.save()
      c.globalAlpha = rich ? 0.46 : 0.27
      const step = Math.max(5, Math.round(sw / 13))
      const notchR = step * 0.28
      c.lineWidth = Math.max(1, sw * 0.013)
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

      const in1 = Math.max(3, Math.round(sw * 0.085))
      c.lineWidth = Math.max(0.8, sw * 0.009)
      c.strokeRect(sx + in1, sy + in1, sw - 2 * in1, sh - 2 * in1)
      const in2 = in1 + Math.max(2, Math.round(sw * 0.035))
      c.lineWidth = Math.max(0.6, sw * 0.0065)
      c.strokeRect(sx + in2, sy + in2, sw - 2 * in2, sh - 2 * in2)

      // 邮票内幅微型版画风景（典藏版专属：远山 + 太阳 + 湖水横线）
      if (rich && sw >= 38) {
        const ix = sx + in2 + sw * 0.08, iy = sy + in2 + sh * 0.22
        const iw = sw - 2 * (in2 + sw * 0.08), ih = sh * 0.50
        c.save()
        c.globalAlpha = 0.34
        c.lineWidth = Math.max(0.7, sw * 0.008)
        c.beginPath()
        c.arc(ix + iw * 0.72, iy + ih * 0.24, Math.max(2, iw * 0.12), 0, Math.PI * 2)
        c.stroke()
        c.beginPath()
        c.moveTo(ix, iy + ih * 0.78)
        c.lineTo(ix + iw * 0.30, iy + ih * 0.28)
        c.lineTo(ix + iw * 0.54, iy + ih * 0.56)
        c.lineTo(ix + iw * 0.76, iy + ih * 0.34)
        c.lineTo(ix + iw, iy + ih * 0.78)
        c.stroke()
        for (let r = 0; r < 3; r++) {
          const ly = iy + ih * (0.85 + r * 0.08)
          c.beginPath(); c.moveTo(ix + iw * (0.1 + r * 0.1), ly); c.lineTo(ix + iw * (0.9 - r * 0.1), ly); c.stroke()
        }
        c.restore()
      }

      const stampFont = Math.max(6, Math.round(sw * 0.09))
      c.font = fontSpec(`${stampFont}px FFMono, FFSans`)
      c.textAlign = 'right'
      c.textBaseline = 'top'
      c.fillText('ARCHIVE', sx + sw - in2 - 3, sy + in2 + 3)
      c.textAlign = 'left'
      c.textBaseline = 'bottom'
      c.fillText(`№ ${String(frameNo || '01').slice(0, 4)}`, sx + in2 + 3, sy + sh - in2 - 3)
      c.restore()

      // 圆形邮戳微印
      c.save()
      c.globalAlpha = rich ? 0.44 : 0.26
      const pmR = Math.max(12, Math.round(sw * 0.35))
      const pmCx = Math.max(pmR + 4, sx - Math.round(sw * 0.14))
      const pmCy = Math.min(ch - pmR - 3, sy + sh - Math.round(sh * 0.04))
      c.strokeStyle = ink
      c.fillStyle = ink
      c.lineWidth = Math.max(0.8, sw * 0.012)
      c.beginPath(); c.arc(pmCx, pmCy, pmR, 0, Math.PI * 2); c.stroke()
      c.lineWidth = Math.max(0.6, sw * 0.008)
      c.beginPath(); c.arc(pmCx, pmCy, pmR * 0.68, 0, Math.PI * 2); c.stroke()

      const yearStr = (info.date && /^\d{4}/.test(info.date) ? info.date.slice(0, 4) : 'POST')
      const pmFont = Math.max(5, Math.round(pmR * 0.25))
      c.font = fontSpec(`${pmFont}px FFMono, FFSans`)
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(yearStr, pmCx, pmCy)

      const waves = rich ? [-2, -1, 0, 1, 2] : [-1, 0, 1]
      c.lineWidth = Math.max(0.7, sw * 0.0085)
      for (const wIdx of waves) {
        const wy = pmCy + wIdx * (pmR * (rich ? 0.22 : 0.30))
        const wxStart = Math.min(cw - 4, pmCx + pmR * 0.78)
        const wxEnd = Math.min(cw - 2, sx + sw * 0.78)
        if (wxEnd > wxStart + 6) {
          c.beginPath()
          for (let s = 0; s <= 14; s++) {
            const t = s / 14
            const px = wxStart + (wxEnd - wxStart) * t
            const py = wy + Math.sin(t * Math.PI * 3.2 + wIdx * 0.55) * (pmR * 0.08)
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

  // 典藏版左上留白：PAR AVION · AIR MAIL 微型航邮印记
  if (rich && l.photo.x >= 96) {
    const aw = Math.min(Math.round(l.photo.x * 0.62), 160)
    const ah = Math.round(aw * 0.42)
    const ax = Math.max(26, Math.round((l.photo.x - aw) * 0.5))
    const ay = Math.max(26, Math.round(l.photo.y * 0.48))
    const airRect = {x: ax, y: ay, width: aw, height: ah}
    if (!avoid.some(r => rectsOverlap(airRect, r, 6))) {
      const ac = createCanvas(aw, ah)
      const g = ac.getContext('2d')
      g.translate(aw / 2, ah / 2)
      g.rotate(-0.08)
      g.globalAlpha = 0.34
      g.strokeStyle = '#6D3E32'
      g.fillStyle = '#6D3E32'
      const rw = aw * 0.86, rh = ah * 0.68
      g.lineWidth = Math.max(1, rw * 0.018)
      g.strokeRect(-rw / 2, -rh / 2, rw, rh)
      g.lineWidth = Math.max(0.6, rw * 0.008)
      g.strokeRect(-rw / 2 + 3, -rh / 2 + 3, rw - 6, rh - 6)
      const fSize = Math.max(6, Math.round(rh * 0.34))
      g.font = fontSpec(`${fSize}px FFMono, FFSans`)
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText('PAR AVION', 0, 0, rw - 10)
      layers.push({input: await toWorkingPng(ac.toBuffer('image/png')), left: ax, top: ay})
    }
  }

  // 页脚分隔线与右侧手写横线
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
      const divW = Math.max(6, Math.round(tx.width * 0.006))
      const dc = createCanvas(divW, divH)
      const dctx = dc.getContext('2d')
      dctx.globalAlpha = rich ? 0.36 : 0.25
      dctx.strokeStyle = sepColor
      dctx.fillStyle = sepColor
      dctx.lineWidth = Math.max(1, Math.round(tx.width * 0.001))
      dctx.beginPath()
      dctx.moveTo(divW / 2, 0)
      dctx.lineTo(divW / 2, divH)
      dctx.stroke()
      if (rich) {
        const d = Math.max(2, divW * 0.35)
        dctx.beginPath()
        dctx.moveTo(divW / 2, divH / 2 - d)
        dctx.lineTo(divW / 2 + d, divH / 2)
        dctx.lineTo(divW / 2, divH / 2 + d)
        dctx.lineTo(divW / 2 - d, divH / 2)
        dctx.closePath(); dctx.fill()
      }
      layers.push({input: await toWorkingPng(dc.toBuffer('image/png')), left: divX - Math.floor(divW / 2), top: divTop})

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
          : l.height - Math.max(8, Math.round(bottomAvail * 0.24))
        const bandH = bandBot - bandTop
        if (bandH >= 14) {
          const lineCount = bandH >= 36 ? 3 : 2
          const rc = createCanvas(ruleW, bandH)
          const rctx = rc.getContext('2d')
          rctx.globalAlpha = rich ? 0.28 : 0.19
          rctx.strokeStyle = sepColor
          rctx.lineWidth = Math.max(1, Math.round(tx.width * 0.0008))
          if (rich) rctx.setLineDash([Math.max(4, Math.round(ruleW * 0.018)), Math.max(2, Math.round(ruleW * 0.008))])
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
      dctx.globalAlpha = rich ? 0.34 : 0.24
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
      rctx.globalAlpha = rich ? 0.30 : 0.21
      rctx.strokeStyle = sepColor
      rctx.lineWidth = 1
      rctx.beginPath(); rctx.moveTo(0, 1.5); rctx.lineTo(ruleW, 1.5); rctx.stroke()
      layers.push({input: await toWorkingPng(rc.toBuffer('image/png')), left: tx.x, top: sepY - 1})
    }
  }
}

// 4. 泛黄旧画册内页：古典相片插角 + 双线版心框 + 书眉 + 图录注脚
async function addAlbumDecor(layers, ctx) {
  const {layout: l, painting, bleed, frameNo, crop, decor, toWorkingPng} = ctx
  const rich = decor !== 'minimal'
  const paintBleed = {
    x: painting.x - bleed.left,
    y: painting.y - bleed.top,
    width: painting.width + bleed.left + bleed.right,
    height: painting.height + bleed.top + bleed.bottom
  }
  const bottomSpace = l.height - (l.text.y + l.text.height)
  const avoidRects = [paintBleed, l.photo, l.text]

  // 典藏版：顶部古籍图录书眉（加入避让列表令画栏柔化退让） + 照片四角古典三角相角贴（严格 0 侵入照片！）
  if (rich) {
    const headerRect = await addTopHeaderLine(layers, l, `MONOGRAPH ARCHIVE  ·  FOLIO ${String(frameNo || '01A').toUpperCase()}`, '#4E3F30', 0.56, toWorkingPng, true)
    if (headerRect) avoidRects.push(headerRect)

    const p = l.photo
    const arm = Math.max(14, Math.min(34, Math.round(Math.min(p.width, p.height) * 0.024)))
    const gap = crop ? 1 : Math.max(3, Math.round(p.width * 0.003))
    const thick = Math.max(5, Math.round(arm * 0.34))
    const corners = [
      {left: p.x - gap - thick, top: p.y - gap - thick, ox: 0, oy: 0, dx: 1, dy: 1},
      {left: p.x + p.width + gap - arm + thick, top: p.y - gap - thick, ox: arm + thick, oy: 0, dx: -1, dy: 1},
      {left: p.x - gap - thick, top: p.y + p.height + gap - arm + thick, ox: 0, oy: arm + thick, dx: 1, dy: -1},
      {left: p.x + p.width + gap - arm + thick, top: p.y + p.height + gap - arm + thick, ox: arm + thick, oy: arm + thick, dx: -1, dy: -1}
    ]
    for (const cPos of corners) {
      const sz = arm + thick
      if (cPos.left < 4 || cPos.top < 4 || cPos.left + sz > l.width - 4 || cPos.top + sz > l.height - 4) continue
      const cv = createCanvas(sz, sz)
      const g = cv.getContext('2d')
      // L 形外贴角带：仅绘制在 photo 轮廓外圈的 L 型边带，绝对不侵入 p 内部
      g.fillStyle = '#5C4A38'
      g.globalAlpha = 0.72
      g.beginPath()
      g.moveTo(cPos.ox, cPos.oy)
      g.lineTo(cPos.ox + cPos.dx * sz, cPos.oy)
      g.lineTo(cPos.ox + cPos.dx * sz, cPos.oy + cPos.dy * thick)
      g.lineTo(cPos.ox + cPos.dx * thick, cPos.oy + cPos.dy * thick)
      g.lineTo(cPos.ox + cPos.dx * thick, cPos.oy + cPos.dy * sz)
      g.lineTo(cPos.ox, cPos.oy + cPos.dy * sz)
      g.closePath()
      g.fill()
      g.strokeStyle = '#362A1E'
      g.globalAlpha = 0.45
      g.lineWidth = 1
      g.stroke()
      layers.push({input: await toWorkingPng(cv.toBuffer('image/png')), left: cPos.left, top: cPos.top})
    }
  }

  // 图录单线 / 双线版心框（遇油画及其外延区自动柔化退让）
  const bx0 = Math.min(l.photo.x - 10, Math.max(26, Math.round(l.width * 0.056)))
  const bx1 = Math.max(l.photo.x + l.photo.width + 10, l.width - Math.max(26, Math.round(l.width * 0.044)))
  const by0 = Math.min(l.photo.y - 10, Math.max(26, Math.round(l.photo.y * 0.34)))
  const by1 = Math.max(
    l.text.y + l.text.height + 6,
    l.height - Math.max(18, Math.round(bottomSpace * 0.46))
  )

  if (bx1 - bx0 > 40 && by1 - by0 > 40 && by1 < l.height - 10) {
    const borderW = Math.max(1, Math.min(3, Math.round(l.width * (rich ? 0.00095 : 0.0007))))
    await addSafeFolioBorder(layers, {bx0, by0, bx1, by1}, {
      rgb: [98, 84, 68],
      borderW,
      maxAlpha: rich ? 0.42 : 0.30,
      doubleGap: rich ? Math.max(3, Math.round(l.width * 0.0024)) : 0,
      innerW: 1,
      fret: rich
    }, avoidRects, toWorkingPng)
  }

  // 底缘极简图录编号微注（典藏版增补两侧出版装饰线）
  const plateBandTop = Math.max(by1 + 2, l.text.y + l.text.height + 2)
  const plateBandH = l.height - plateBandTop - 2
  if (plateBandH >= 12) {
    const label = `PLATE · ${String(frameNo || '01A').toUpperCase()}`
    const fSize = Math.max(8, Math.min(20, Math.round(l.width * 0.0068), Math.floor(plateBandH * 0.56)))
    const cw = Math.min(l.width - 20, Math.max(220, Math.round(fSize * label.length * 1.9)))
    const ch = Math.max(14, Math.min(plateBandH, Math.round(fSize * 2.1)))
    const canvas = createCanvas(cw, ch)
    const c = canvas.getContext('2d')
    c.font = fontSpec(`${fSize}px FFMono, FFSans`)
    c.letterSpacing = `${(fSize * 0.18).toFixed(2)}px`
    c.fillStyle = '#5D4E3D'
    c.strokeStyle = '#5D4E3D'
    c.globalAlpha = rich ? 0.78 : 0.72
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(label, cw / 2, ch / 2, cw * 0.68)
    if (rich) {
      const tw = Math.min(cw * 0.68, c.measureText(label).width)
      const gap = Math.max(8, fSize * 0.9)
      const rLen = Math.min(cw * 0.16, (cw - tw) / 2 - gap - 4)
      if (rLen > 12) {
        c.globalAlpha = 0.42
        c.lineWidth = Math.max(0.8, fSize * 0.08)
        c.beginPath()
        c.moveTo(cw / 2 - tw / 2 - gap, ch / 2); c.lineTo(cw / 2 - tw / 2 - gap - rLen, ch / 2)
        c.moveTo(cw / 2 + tw / 2 + gap, ch / 2); c.lineTo(cw / 2 + tw / 2 + gap + rLen, ch / 2)
        c.stroke()
      }
    }
    const left = Math.round((l.width - cw) / 2)
    const top = plateBandTop + Math.round((plateBandH - ch) / 2)
    layers.push({input: await toWorkingPng(canvas.toBuffer('image/png')), left, top})
  }
}

// 5. 东方手工宣纸：乌丝双线画栏 + 引首闲章 + 朱白双印
async function addXuanDecor(layers, ctx) {
  const {layout: l, painting, bleed, decor, toWorkingPng} = ctx
  const rich = decor !== 'minimal'
  const paintBleed = {
    x: painting.x - bleed.left,
    y: painting.y - bleed.top,
    width: painting.width + bleed.left + bleed.right,
    height: painting.height + bleed.top + bleed.bottom
  }
  const tx = l.text
  const avoid = [paintBleed, l.photo, tx]
  const cinnabar = '#9E3B33'

  // 典藏版：全页传统乌丝双线画栏（带中式折角，遇油画/照片/文字自动退让）
  if (rich) {
    const bx0 = Math.max(28, Math.round(l.width * 0.042))
    const bx1 = l.width - Math.max(28, Math.round(l.width * 0.042))
    const by0 = Math.max(26, Math.round(l.photo.y * 0.34))
    const by1 = l.height - Math.max(26, Math.round(l.height * 0.036))
    if (bx1 - bx0 > 80 && by1 - by0 > 80) {
      await addSafeFolioBorder(layers, {bx0, by0, bx1, by1}, {
        rgb: [72, 62, 50],
        borderW: Math.max(1, Math.round(l.width * 0.00085)),
        maxAlpha: 0.38,
        doubleGap: Math.max(3, Math.round(l.width * 0.0022)),
        innerW: 1,
        fret: true
      }, avoid, toWorkingPng)
    }

    // 右上安全留白处：椭圆形/腰圆朱文引首闲章
    const rightSpace = l.width - (l.photo.x + l.photo.width)
    const headW = Math.max(16, Math.min(32, Math.round(Math.min(l.width, l.height) * 0.016)))
    const headH = Math.round(headW * 1.95)
    const headX = l.photo.x + l.photo.width + Math.max(8, Math.round((rightSpace - headW) * 0.35))
    const headY = Math.max(28, l.photo.y + Math.round(l.photo.height * 0.06))
    if (headX + headW <= l.width - 28 && headY + headH <= l.photo.y + l.photo.height) {
      const hRect = {x: headX, y: headY, width: headW, height: headH}
      if (!avoid.some(r => rectsOverlap(hRect, r, 4))) {
        const hc = createCanvas(headW, headH)
        const g = hc.getContext('2d')
        g.save()
        g.globalAlpha = 0.84
        g.strokeStyle = cinnabar
        g.fillStyle = cinnabar
        g.lineWidth = Math.max(1.5, headW * 0.10)
        const r = headW * 0.45
        g.beginPath()
        g.roundRect(1.5, 1.5, headW - 3, headH - 3, r)
        g.stroke()
        // 引首古篆山水意象线
        g.lineWidth = Math.max(1.1, headW * 0.075)
        g.beginPath()
        g.moveTo(headW * 0.5, headH * 0.18); g.lineTo(headW * 0.5, headH * 0.82)
        g.moveTo(headW * 0.28, headH * 0.32); g.lineTo(headW * 0.72, headH * 0.32)
        g.moveTo(headW * 0.26, headH * 0.54); g.lineTo(headW * 0.50, headH * 0.44); g.lineTo(headW * 0.74, headH * 0.54)
        g.moveTo(headW * 0.30, headH * 0.70); g.lineTo(headW * 0.70, headH * 0.70)
        g.stroke()
        const hRand = rng(SEED + 467)
        g.globalCompositeOperation = 'destination-out'
        for (let k = 0; k < 10; k++) {
          g.globalAlpha = 0.28 + hRand() * 0.28
          g.beginPath()
          g.arc(hRand() * headW, hRand() * headH, Math.max(0.4, headW * 0.03), 0, Math.PI * 2)
          g.fill()
        }
        g.restore()
        layers.push({input: await toWorkingPng(hc.toBuffer('image/png')), left: headX, top: headY})
      }
    }
  }

  // 右下安全角：朱文方印 + 典藏白文阴刻方印（朱白双印）
  const rightMargin = l.width - (tx.x + tx.width)
  const edgePad = Math.max(6, Math.round(rightMargin * 0.14))
  const sealSize = Math.max(20, Math.min(rich ? 54 : 48, Math.round(Math.min(l.width, l.height) * (rich ? 0.025 : 0.022))))
  const sealX = Math.min(l.width - edgePad - sealSize, tx.x + tx.width + Math.max(8, Math.round(rightMargin * 0.20)))
  const sealY = Math.min(l.height - edgePad - sealSize, Math.max(tx.y, tx.y + tx.height - sealSize))

  if (sealX >= tx.x + tx.width + 6 && sealX + sealSize <= l.width - 4 && sealY >= tx.y) {
    const sealRect = {x: sealX, y: sealY, width: sealSize, height: sealSize}
    if (!avoid.some(r => rectsOverlap(sealRect, r, 2))) {
      // 主印：朱文阳刻方印
      const canvas = createCanvas(sealSize, sealSize)
      const c = canvas.getContext('2d')
      const pad = Math.max(1.5, sealSize * 0.06)
      const inner = sealSize - pad * 2
      const strokeW = Math.max(1.6, sealSize * 0.088)

      c.save()
      c.globalAlpha = 0.88
      c.strokeStyle = cinnabar
      c.fillStyle = cinnabar
      c.lineWidth = strokeW
      c.lineJoin = 'round'
      c.lineCap = 'round'

      const r = Math.max(1.5, sealSize * 0.08)
      c.beginPath()
      c.roundRect(pad, pad, inner, inner, r)
      c.stroke()

      const xA = pad + inner * 0.16, xB = pad + inner * 0.84
      const yA = pad + inner * 0.18, yB = pad + inner * 0.82
      const midX = pad + inner * 0.46
      const midY = pad + inner * 0.50
      c.lineWidth = Math.max(1.1, strokeW * 0.68)
      c.beginPath()
      c.moveTo(midX, yA); c.lineTo(midX, yB)
      c.moveTo(xA, yA + (yB - yA) * 0.16); c.lineTo(midX - inner * 0.08, yA + (yB - yA) * 0.16)
      c.moveTo(xA, midY); c.lineTo(midX - inner * 0.08, midY)
      c.moveTo(xA, yB - (yB - yA) * 0.16); c.lineTo(midX - inner * 0.08, yB - (yB - yA) * 0.16)
      c.moveTo((xA + midX - inner * 0.08) * 0.5, yA + (yB - yA) * 0.16)
      c.lineTo((xA + midX - inner * 0.08) * 0.5, yB - (yB - yA) * 0.16)
      const rx0 = midX + inner * 0.10, rx1 = xB
      c.moveTo(rx0, yA + (yB - yA) * 0.30); c.lineTo(rx1, yA + (yB - yA) * 0.30)
      c.moveTo(rx0, yB); c.lineTo(rx0, yA + (yB - yA) * 0.56)
      c.lineTo((rx0 + rx1) * 0.5, yA + (yB - yA) * 0.44); c.lineTo(rx1, yA + (yB - yA) * 0.56)
      c.lineTo(rx1, yB)
      c.stroke()
      const dotS = Math.max(1.4, strokeW * 0.95)
      c.fillRect((rx0 + rx1) * 0.5 - dotS * 0.5, yA + (yB - yA) * 0.05, dotS, dotS)

      const rand = rng(SEED + 455)
      c.globalCompositeOperation = 'destination-out'
      const specks = Math.max(8, Math.round(sealSize * 0.55))
      for (let k = 0; k < specks; k++) {
        c.globalAlpha = 0.22 + rand() * 0.28
        c.beginPath()
        c.arc(rand() * sealSize, rand() * sealSize, Math.max(0.4, sealSize * (0.015 + rand() * 0.02)), 0, Math.PI * 2)
        c.fill()
      }
      c.restore()
      layers.push({input: await toWorkingPng(canvas.toBuffer('image/png')), left: sealX, top: sealY})

      // 典藏副印：朱底白文阴刻方印（置主印正上方安全空隙）
      if (rich) {
        const s2 = Math.max(16, Math.round(sealSize * 0.86))
        const gap = Math.max(6, Math.round(sealSize * 0.24))
        const sx2 = sealX + Math.round((sealSize - s2) * 0.5)
        const sy2 = sealY - gap - s2
        const rect2 = {x: sx2, y: sy2, width: s2, height: s2}
        if (sy2 >= tx.y && !avoid.some(r => rectsOverlap(rect2, r, 2))) {
          const c2 = createCanvas(s2, s2)
          const g2 = c2.getContext('2d')
          g2.save()
          g2.globalAlpha = 0.84
          g2.fillStyle = cinnabar
          g2.beginPath()
          g2.roundRect(1, 1, s2 - 2, s2 - 2, Math.max(1.5, s2 * 0.08))
          g2.fill()
          // 阴刻白文双栏篆线
          g2.globalCompositeOperation = 'destination-out'
          g2.strokeStyle = '#000'
          g2.lineWidth = Math.max(1.2, s2 * 0.09)
          g2.lineCap = 'round'
          g2.beginPath()
          g2.moveTo(s2 * 0.5, s2 * 0.18); g2.lineTo(s2 * 0.5, s2 * 0.82)
          g2.moveTo(s2 * 0.22, s2 * 0.30); g2.lineTo(s2 * 0.42, s2 * 0.30)
          g2.moveTo(s2 * 0.22, s2 * 0.52); g2.lineTo(s2 * 0.42, s2 * 0.52)
          g2.moveTo(s2 * 0.22, s2 * 0.72); g2.lineTo(s2 * 0.42, s2 * 0.72)
          g2.moveTo(s2 * 0.58, s2 * 0.28); g2.lineTo(s2 * 0.78, s2 * 0.28)
          g2.moveTo(s2 * 0.68, s2 * 0.28); g2.lineTo(s2 * 0.68, s2 * 0.74)
          g2.moveTo(s2 * 0.58, s2 * 0.74); g2.lineTo(s2 * 0.78, s2 * 0.74)
          g2.stroke()
          const r2 = rng(SEED + 491)
          for (let k = 0; k < 10; k++) {
            g2.globalAlpha = 0.22 + r2() * 0.25
            g2.beginPath()
            g2.arc(r2() * s2, r2() * s2, Math.max(0.4, s2 * 0.025), 0, Math.PI * 2)
            g2.fill()
          }
          g2.restore()
          layers.push({input: await toWorkingPng(c2.toBuffer('image/png')), left: sx2, top: sy2})
        }
      }
    }
  }
}

export async function buildPaperDecorLayers(paperId = 'linen', ctx) {
  const spec = getPaperSpec(paperId)
  const {layout: l, crop, solid, decor = 'rich'} = ctx
  const layers = []
  const pw = l.photo.width
  const rich = decor !== 'minimal'

  // 1. 照片外圈协调收边（无胶片黑边时绘制，严格处于 l.photo 之外）
  if (!crop) {
    if (spec.id === 'linen') {
      const g1 = Math.max(1, Math.round(pw * 0.002)), w1 = Math.max(1, Math.round(pw * 0.00075))
      await addSolidFrame(layers, l.photo, g1, w1, [154, 134, 108], solid)
      if (rich) {
        await addSolidFrame(layers, l.photo, g1 + w1 + Math.max(2, Math.round(pw * 0.0024)), Math.max(1, Math.round(pw * 0.00055)), [192, 174, 148], solid)
      }
    } else if (spec.id === 'postcard') {
      const g1 = Math.max(2, Math.round(pw * 0.0022)), w1 = Math.max(1, Math.round(pw * 0.00075))
      const g2 = g1 + w1 + Math.max(2, Math.round(pw * 0.0026)), w2 = Math.max(1, Math.round(pw * 0.00055))
      await addSolidFrame(layers, l.photo, g1, w1, [158, 144, 126], solid)
      await addSolidFrame(layers, l.photo, g2, w2, [192, 180, 162], solid)
    } else if (spec.id === 'album') {
      const g1 = Math.max(1, Math.round(pw * 0.0022)), w1 = Math.max(1, Math.round(pw * 0.00065))
      await addSolidFrame(layers, l.photo, g1, w1, [142, 126, 106], solid)
    } else if (spec.id === 'cotton') {
      await addSolidFrame(layers, l.photo, Math.max(1, Math.round(pw * 0.002)), Math.max(1, Math.round(pw * 0.0006)), [170, 174, 178], solid)
    } else if (spec.id === 'xuan') {
      const g1 = Math.max(1, Math.round(pw * 0.002)), w1 = Math.max(1, Math.round(pw * 0.0007))
      await addSolidFrame(layers, l.photo, g1, w1, [98, 90, 78], solid)
      if (rich) {
        await addSolidFrame(layers, l.photo, g1 + w1 + Math.max(3, Math.round(pw * 0.003)), Math.max(1, Math.round(pw * 0.00055)), [178, 168, 146], solid)
      }
    }
  }

  // 2. 纸基专属载体细节（严格避让照片 1:1 区、油画及延展区、页脚文字与四色色卡）
  if (spec.id === 'linen') {
    await addLinenDecor(layers, ctx)
  } else if (spec.id === 'cotton') {
    await addCottonDecor(layers, ctx)
  } else if (spec.id === 'postcard') {
    await addPostcardDecor(layers, ctx)
  } else if (spec.id === 'album') {
    await addAlbumDecor(layers, ctx)
  } else if (spec.id === 'xuan') {
    await addXuanDecor(layers, ctx)
  }

  return layers
}
