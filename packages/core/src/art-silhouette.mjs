// 内容感知自由轮廓引擎（art-5.0）：
// 1. 高内容留存的自由有机主体（~85–90% 画面完整饱满，拒绝向内过度挖空，同时彻底消除椭圆/圆角框）；
// 2. 独立水平走向的宽阔淡薄天空底色（严禁贴着山脊描蓝边），让高耸山尖干干净净破出淡天；
// 3. 识别左右山脉余脉（mountainExits）、蜿蜒河流/公路（featureExits）、云带（cloudExits）与前景草树（foliageExits），支持 0–4 档大幅自然延展。
import sharp from 'sharp'

const LINEAR = Array.from({length: 256}, (_, n) => n <= 10 ? n / 3294.6 : ((n / 255 + 0.055) / 1.055) ** 2.4)

function rgbToOklab(R, G, B) {
  const r = LINEAR[R], g = LINEAR[G], b = LINEAR[B]
  const l = Math.cbrt(0.41222147 * r + 0.53633254 * g + 0.05144599 * b)
  const m = Math.cbrt(0.2119035 * r + 0.6806995 * g + 0.107397 * b)
  const s = Math.cbrt(0.08830246 * r + 0.28171884 * g + 0.6299787 * b)
  return [
    0.210454 * l + 0.793618 * m - 0.004072 * s,
    1.977998 * l - 2.428592 * m + 0.450594 * s,
    0.025904 * l + 0.782772 * m - 0.808676 * s
  ]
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
  const a = hash2(x0 + s, y0), b = hash2(x1 + s, y0), c = hash2(x0 + s, y1), d = hash2(x1 + s, y1)
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v }
function smoothstep(e0, e1, x) {
  const d = e1 - e0
  const t = clamp01(Math.abs(d) < 1e-6 ? (x >= e1 ? 1 : 0) : (x - e0) / d)
  return t * t * (3 - 2 * t)
}

function median1D(arr, radius) {
  const n = arr.length, out = new Float32Array(n), r = Math.max(1, radius | 0)
  for (let i = 0; i < n; i++) {
    const win = []
    for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) win.push(arr[k])
    win.sort((a, b) => a - b)
    out[i] = win[win.length >> 1]
  }
  return out
}

function smooth1D(arr, radius) {
  const n = arr.length, out = new Float32Array(n), r = Math.max(1, radius | 0)
  let sum = 0, cnt = 0
  for (let i = 0; i <= Math.min(n - 1, r); i++) { sum += arr[i]; cnt++ }
  for (let i = 0; i < n; i++) {
    out[i] = sum / cnt
    if (i + r + 1 < n) { sum += arr[i + r + 1]; cnt++ }
    if (i - r >= 0) { sum -= arr[i - r]; cnt-- }
  }
  return out
}

function blur2D(src, w, h, radius) {
  const r = Math.max(1, radius | 0)
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const row = y * w
    let s = 0, c = 0
    for (let x = 0; x <= Math.min(w - 1, r); x++) { s += src[row + x]; c++ }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = s / c
      if (x + r + 1 < w) { s += src[row + x + r + 1]; c++ }
      if (x - r >= 0) { s -= src[row + x - r]; c-- }
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0, c = 0
    for (let y = 0; y <= Math.min(h - 1, r); y++) { s += tmp[y * w + x]; c++ }
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / c
      if (y + r + 1 < h) { s += tmp[(y + r + 1) * w + x]; c++ }
      if (y - r >= 0) { s -= tmp[(y - r) * w + x]; c-- }
    }
  }
  return out
}

function quantile(arr, q) {
  if (!arr.length) return 0
  const copy = Float32Array.from(arr).sort()
  return copy[Math.min(copy.length - 1, Math.max(0, Math.floor(copy.length * q)))]
}

/**
 * 构建高内容留存的自由有机轮廓控制场与创意向外延展出口。
 * 输入：原图取景区 RGB 原始缓冲 src(w×h)、可选 guide 提示、确定性 seed。
 * 输出：低分辨率控制网格(gw×gh)、双线性采样器与聚合后的特征延展出口 featureExits。
 */
export async function buildOrganicField(src, w, h, guide = [], seed = 1, extend = 2) {
  const maxGrid = 240
  const scale = Math.min(1, maxGrid / Math.max(w, h))
  const gw = Math.max(24, Math.round(w * scale))
  const gh = Math.max(24, Math.round(h * scale))
  const small = await sharp(src, {raw: {width: w, height: h, channels: 3}})
    .resize(gw, gh, {fit: 'fill', kernel: 'cubic'}).raw().toBuffer()

  const N = gw * gh
  const L = new Float32Array(N), A = new Float32Array(N), B = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    const [l, a, b] = rgbToOklab(small[i * 3], small[i * 3 + 1], small[i * 3 + 2])
    L[i] = l; A[i] = a; B[i] = b
  }

  const Ls = blur2D(L, gw, gh, 1), As = blur2D(A, gw, gh, 1), Bs = blur2D(B, gw, gh, 1)
  const L5 = blur2D(L, gw, gh, 2)
  const grad = new Float32Array(N), texRaw = new Float32Array(N)
  const ang = new Float32Array(N), coh = new Float32Array(N)

  for (let y = 0; y < gh; y++) {
    const ym = y > 0 ? y - 1 : 0, yp = y < gh - 1 ? y + 1 : gh - 1
    for (let x = 0; x < gw; x++) {
      const xm = x > 0 ? x - 1 : 0, xp = x < gw - 1 ? x + 1 : gw - 1
      const i = y * gw + x
      const dLx = Ls[y * gw + xp] - Ls[y * gw + xm], dLy = Ls[yp * gw + x] - Ls[ym * gw + x]
      const dax = As[y * gw + xp] - As[y * gw + xm], day = As[yp * gw + x] - As[ym * gw + x]
      const dbx = Bs[y * gw + xp] - Bs[y * gw + xm], dby = Bs[yp * gw + x] - Bs[ym * gw + x]
      grad[i] = Math.hypot(dLx, dLy) + 2.0 * Math.hypot(dax, day) + 2.0 * Math.hypot(dbx, dby)
      texRaw[i] = Math.abs(L[i] - L5[i])
    }
  }
  const tex = blur2D(texRaw, gw, gh, 2)

  // 低分辨率结构张量：提供山脊/河道/公路切线方向与线性一致度
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      let xx = 0, xy = 0, yy = 0
      for (let dy = -2; dy <= 2; dy += 2) {
        const yy0 = Math.max(1, Math.min(gh - 2, y + dy))
        for (let dx = -2; dx <= 2; dx += 2) {
          const xx0 = Math.max(1, Math.min(gw - 2, x + dx))
          const p = yy0 * gw + xx0
          const gxL = Ls[p + 1] - Ls[p - 1], gyL = Ls[p + gw] - Ls[p - gw]
          const gxA = (As[p + 1] - As[p - 1]) * 2.1, gyA = (As[p + gw] - As[p - gw]) * 2.1
          const gxB = (Bs[p + 1] - Bs[p - 1]) * 2.1, gyB = (Bs[p + gw] - Bs[p - gw]) * 2.1
          xx += gxL * gxL + gxA * gxA + gxB * gxB
          xy += gxL * gyL + gxA * gyA + gxB * gyB
          yy += gyL * gyL + gyA * gyA + gyB * gyB
        }
      }
      const i = y * gw + x, tr = xx + yy
      ang[i] = 0.5 * Math.atan2(-2 * xy, yy - xx)
      coh[i] = Math.hypot(xx - yy, 2 * xy) / (1e-4 + tr)
    }
  }

  // 解析可选 guide 提示（仅作结构倍率先验，不产生矩形块）
  const gSky = new Uint8Array(N), gFocus = new Uint8Array(N), gWater = new Uint8Array(N), gTrees = new Uint8Array(N)
  for (const {box: [l, t, r, b], kind} of guide || []) {
    const x0 = Math.max(0, Math.floor(l * gw)), x1 = Math.min(gw - 1, Math.ceil(r * gw))
    const y0 = Math.max(0, Math.floor(t * gh)), y1 = Math.min(gh - 1, Math.ceil(b * gh))
    const target = kind === 'sky' ? gSky : kind === 'focus' ? gFocus : kind === 'water' ? gWater : kind === 'trees' ? gTrees : null
    if (!target) continue
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) target[y * gw + x] = 1
  }

  // ---- 步骤 1：死区最小势垒测地线天空/山脊分离 ----
  const safeMargin = Math.max(3, Math.round(gw * 0.024))
  const safeTop = Math.max(2, Math.round(gh * 0.02))
  const g90 = quantile(grad, 0.90)
  const distTop = new Float32Array(N).fill(9.9)
  let topTexSum = 0, topGradSum = 0, topCount = 0
  for (let y = safeTop; y < Math.min(gh, safeTop + Math.max(2, Math.round(gh * 0.045))); y++) {
    for (let x = safeMargin; x < gw - safeMargin; x++) {
      const i = y * gw + x
      topTexSum += tex[i]; topGradSum += grad[i]; topCount++
    }
  }
  const topTexMean = topTexSum / Math.max(1, topCount)
  const topGradMean = topGradSum / Math.max(1, topCount)
  const hasRealContent = g90 > 0.035
  const topSmooth = hasRealContent && topTexMean < 0.068
  const adaptTexWall = Math.min(0.017, Math.max(0.0125, topTexMean * 2.2 + 0.0055))
  const adaptGradWall = Math.min(0.040, Math.max(0.035, topGradMean * 2.4 + 0.018))

  if (topSmooth) {
    for (let y = 0; y <= safeTop; y++) {
      for (let x = 0; x < gw; x++) {
        const sx = Math.max(safeMargin, Math.min(gw - 1 - safeMargin, x))
        const i0 = safeTop * gw + sx
        distTop[y * gw + x] = (!gFocus[i0] && !gTrees[i0] && tex[i0] < 0.055) ? 0 : 0.35
      }
    }
    const relax = (p, q, dy) => {
      const dp = distTop[p]
      if (dp >= 1.8) return
      const dcRaw = Math.hypot((Ls[q] - Ls[p]) * 1.15, (As[q] - As[p]) * 2.4, (Bs[q] - Bs[p]) * 2.4)
      let dc = Math.max(0, dcRaw - 0.028)
      const qSoftCloud = Ls[q] > 0.72 && tex[q] < 0.019 && As[q] < 0.024 && Bs[q] < 0.026 && grad[q] < 0.052
      const qBlueSky = Bs[q] < -0.040 && tex[q] < 0.026 && grad[q] < 0.068 && Ls[q] > 0.34
      const pSkyLike = Ls[p] > 0.34 && tex[p] < 0.028 && As[p] < 0.045 && Bs[p] < 0.042
      if ((qSoftCloud || qBlueSky) && pSkyLike) dc *= 0.18
      const blueSuppress = (Bs[q] < -0.052 && Ls[q] > 0.35 && grad[q] < 0.055) ? 0.25 : 1
      const de = 2.55 * Math.max(0, grad[q] - adaptGradWall) * blueSuppress
      const dt = 5.4 * Math.max(0, tex[q] - adaptTexWall) * blueSuppress
      const darkWall = (Ls[q] < 0.34 && Ls[p] > 0.40) ? 0.65 : (Ls[q] < 0.24 ? 0.28 : 0)
      const warmWall = (Bs[p] < 0.026 && (Bs[q] > 0.044 || (As[q] > 0.032 && Bs[q] > 0.022))) ? 0.34 : 0
      const guideWall = (gFocus[q] && (tex[q] > 0.015 || grad[q] > 0.032) ? 0.42 : 0) +
        (gTrees[q] && (Ls[q] < 0.44 || tex[q] > 0.018) ? 0.45 : 0) +
        (gWater[q] && (tex[q] > 0.015 || grad[q] > 0.032) ? 0.35 : 0)
      const stepV = dy > 0 ? (gSky[q] ? 0.0004 : 0.0014) : (dy < 0 ? 0.020 : 0.0008)
      const cand = dp + dc + de + dt + darkWall + warmWall + guideWall + stepV
      if (cand < distTop[q]) distTop[q] = cand
    }
    for (let pass = 0; pass < 8; pass++) {
      for (let y = safeTop; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          const i = y * gw + x
          if (x > 0) relax(i - 1, i, 0)
          if (y > 0) relax(i - gw, i, 1)
        }
        for (let x = gw - 1; x >= 0; x--) {
          const i = y * gw + x
          if (x + 1 < gw) relax(i + 1, i, 0)
          if (y > 0) relax(i - gw, i, 1)
        }
      }
      for (let y = gh - 2; y >= safeTop; y--) {
        for (let x = 0; x < gw; x++) {
          const i = y * gw + x
          relax(i + gw, i, -1)
          if (x > 0) relax(i - 1, i, 0)
          if (x + 1 < gw) relax(i + 1, i, 0)
        }
      }
    }
  }

  // 自下而上连通性校验：剔除浮空云岛
  const skyTau = 0.26
  const terrainSeed = new Uint8Array(N)
  const maxSkyY = Math.round(gh * 0.72)
  if (topSmooth) {
    for (let i = 0; i < N; i++) {
      const y = (i / gw) | 0
      if (y >= maxSkyY || distTop[i] > skyTau) terrainSeed[i] = 1
    }
    const connected = new Uint8Array(N)
    const queue = new Int32Array(N)
    let head = 0, tail = 0
    for (let x = safeMargin; x < gw - safeMargin; x++) {
      const i = (gh - 1) * gw + x
      connected[i] = 1; queue[tail++] = i
    }
    while (head < tail) {
      const p = queue[head++]
      const px = p % gw, py = (p - px) / gw
      if (py > safeTop && !connected[p - gw] && terrainSeed[p - gw]) { connected[p - gw] = 1; queue[tail++] = p - gw }
      if (py + 1 < gh && !connected[p + gw] && terrainSeed[p + gw]) { connected[p + gw] = 1; queue[tail++] = p + gw }
      if (px > safeMargin && !connected[p - 1] && terrainSeed[p - 1]) { connected[p - 1] = 1; queue[tail++] = p - 1 }
      if (px + 1 < gw - safeMargin && !connected[p + 1] && terrainSeed[p + 1]) { connected[p + 1] = 1; queue[tail++] = p + 1 }
    }
    for (let i = 0; i < N; i++) terrainSeed[i] = connected[i]
  } else {
    terrainSeed.fill(1)
  }

  const skylineRaw = new Float32Array(gw)
  for (let x = safeMargin; x < gw - safeMargin; x++) {
    let sy = maxSkyY
    if (topSmooth) {
      let run = 0
      for (let y = safeTop; y < maxSkyY; y++) {
        if (terrainSeed[y * gw + x]) {
          run++
          if (run >= 2) { sy = y - 1; break }
        } else {
          run = 0
        }
      }
    } else {
      sy = 0
    }
    skylineRaw[x] = sy / gh
  }
  for (let x = 0; x < safeMargin; x++) skylineRaw[x] = skylineRaw[safeMargin]
  for (let x = gw - safeMargin; x < gw; x++) skylineRaw[x] = skylineRaw[gw - 1 - safeMargin]

  const skylineMed = median1D(skylineRaw, Math.max(1, Math.round(gw * 0.012)))
  const skyline = smooth1D(skylineMed, Math.max(1, Math.round(gw * 0.008)))

  let skyPixelCount = 0, skyTexSum = 0, terrainTexSum = 0, terrainCount = 0
  let skyWarmChromaSum = 0, skyGradSum = 0, skyCloudSpan = 0
  for (let x = safeMargin; x < gw - safeMargin; x++) {
    const sy = Math.round(skyline[x] * gh)
    for (let y = safeTop; y < gh; y++) {
      const i = y * gw + x
      if (y < sy) {
        skyPixelCount++; skyTexSum += tex[i]; skyGradSum += grad[i]
        skyWarmChromaSum += Math.max(0, As[i] * 1.4 + Bs[i] * 1.1)
        if (Ls[i] > 0.68 && Math.abs(Bs[i]) < 0.045) skyCloudSpan++
      } else {
        terrainCount++; terrainTexSum += tex[i]
      }
    }
  }
  const innerN = Math.max(1, (gw - 2 * safeMargin) * (gh - safeTop))
  const meanSkyFrac = skyPixelCount / innerN
  const skyTexMean = skyTexSum / Math.max(1, skyPixelCount)
  const terTexMean = terrainTexSum / Math.max(1, terrainCount)
  const skyConfidence = topSmooth && meanSkyFrac > 0.055 && meanSkyFrac < 0.72
    ? clamp01(((terTexMean - skyTexMean) * 18 + 0.58) * smoothstep(0.05, 0.14, meanSkyFrac))
    : 0

  const skyWarmAvg = skyWarmChromaSum / Math.max(1, skyPixelCount)
  const skyGradAvg = skyGradSum / Math.max(1, skyPixelCount)
  const bigCloudHero = smoothstep(0.35, 0.52, meanSkyFrac) * smoothstep(0.22, 0.52, skyCloudSpan / Math.max(1, skyPixelCount))
  const skyDrama = clamp01(
    smoothstep(0.032, 0.095, skyWarmAvg) * 0.95 +
    smoothstep(0.034, 0.078, skyGradAvg) * 0.35 +
    bigCloudHero * 0.78
  )
  const effectiveSkyConf = skyWarmAvg > 0.055 ? skyConfidence * (1 - smoothstep(0.055, 0.095, skyWarmAvg)) : skyConfidence

  const skySorted = Float32Array.from(skyline).sort()
  const horizonBase = skySorted[Math.min(gw - 1, Math.floor(gw * 0.76))]
  const minSkyline = skySorted[Math.max(0, Math.floor(gw * 0.05))]
  const smoothSky = smooth1D(skyline, Math.max(6, Math.round(gw * 0.24)))
  const peakProm = new Float32Array(gw)
  let maxProm = 0
  for (let x = 0; x < gw; x++) {
    const refY = Math.max(horizonBase, smoothSky[x])
    const prom = Math.max(0, refY - skyline[x])
    peakProm[x] = prom
    if (prom > maxProm) maxProm = prom
  }

  // ---- 关键升级：完全独立于山脊锯齿的宽阔淡薄天空顶界（彻底消灭贴着山脊走的难看蓝边！）----
  // 淡天顶界只做柔和的大跨度倾斜与云纹起伏，不再跟着山峰描边：
  // 高山尖直接干干净净穿破这条宽阔柔和的天际带进入暖白纸；山谷/平缓处则自然保留大片透气的淡薄天空。
  const skyWashTop = new Float32Array(gw)
  const phaseSky = (hash2(seed, 17) - 0.5) * 8
  const skyTilt = (hash2(seed, 29) - 0.5) * 0.075
  const hasTallPeaks = maxProm > 0.055
  let flatHorizonTop
  if (skyDrama >= 0.52) {
    flatHorizonTop = Math.max(0.05, minSkyline - 0.22)
  } else if (hasTallPeaks) {
    // 落在最高峰尖下方约 32% 峰高处：宽阔自然地托在山肩与山谷后，峰尖无蓝边干脆冲出！
    flatHorizonTop = Math.max(0.08, minSkyline + maxProm * 0.32)
  } else {
    // 平缓山脊留足宽阔柔软的淡蓝/暖云天空（约 22% 高度），绝不扣成细窄蓝条
    flatHorizonTop = Math.max(0.08, horizonBase - 0.24)
  }
  for (let x = 0; x < gw; x++) {
    const u = x / gw
    const sideLift = smoothstep(0.24, 0.0, u) * 0.07 + smoothstep(0.76, 1.0, u) * 0.07
    const wave = (vnoise(u * 2.6 + phaseSky, 1.3, 32, seed + 11) - 0.5) * 0.085 +
      (vnoise(u * 6.5 + phaseSky, 3.7, 32, seed + 19) - 0.5) * 0.032
    skyWashTop[x] = clamp01(flatHorizonTop + skyTilt * (u - 0.5) + sideLift + wave)
  }

  // ---- 步骤 2：上/中/下三带边缘背景模型 + 视觉显著性 ----
  const isSky = new Uint8Array(N)
  for (let x = 0; x < gw; x++) {
    const sy = Math.round(skyline[x] * gh)
    if (effectiveSkyConf > 0.25) {
      for (let y = 0; y < sy; y++) isSky[y * gw + x] = 1
      // 关键：清除平滑天际线在山脊边残留的 1–3px 深蓝天空像素，彻底消灭白雪山体边缘的脏蓝描边！
      for (let y = sy; y < Math.min(gh, sy + 4); y++) {
        const i = y * gw + x
        const strayBlue = Bs[i] < -0.040 && Ls[i] < 0.78 && tex[i] < 0.034
        const strayCloud = Ls[i] > 0.78 && Bs[i] < 0.015 && As[i] < 0.018 && tex[i] < 0.016
        if (strayBlue || strayCloud) isSky[i] = 1
        else break
      }
    }
  }

  const terTop = effectiveSkyConf > 0.25 ? Math.max(0.06, minSkyline * 0.92) : 0.0
  const terSpan = Math.max(0.2, 1 - terTop)
  const stripOf = v => Math.min(2, Math.max(0, Math.floor(((v - terTop) / terSpan) * 3)))
  const stripBins = [new Map(), new Map(), new Map()]
  for (let y = 0; y < gh; y++) {
    const v = y / gh
    const sb = stripBins[stripOf(v)]
    for (let x = safeMargin; x < gw - safeMargin; x++) {
      const i = y * gw + x
      if (isSky[i]) continue
      const u = x / gw
      const nearEdge = u < 0.24 || u > 0.76 || v > 0.76 || (v < 0.22 && effectiveSkyConf < 0.25)
      if (!nearEdge || grad[i] > 0.095) continue
      const k = ((Math.round(Ls[i] * 10) + 16) << 10) | ((Math.round((As[i] + 0.35) * 18)) << 5) | Math.round((Bs[i] + 0.35) * 18)
      let bin = sb.get(k)
      if (!bin) { bin = {n: 0, l: 0, a: 0, b: 0}; sb.set(k, bin) }
      bin.n++; bin.l += Ls[i]; bin.a += As[i]; bin.b += Bs[i]
    }
  }
  const stripProtos = stripBins.map(sb =>
    [...sb.values()].sort((p, q) => q.n - p.n).slice(0, 2).map(c => [c.l / c.n, c.a / c.n, c.b / c.n])
  )

  const sal = new Float32Array(N)
  const bgDistArr = new Float32Array(N)
  let sumW = 0, sumX = 0, sumY = 0
  for (let y = 0; y < gh; y++) {
    const v = y / gh
    const protos = stripProtos[stripOf(v)]
    for (let x = 0; x < gw; x++) {
      const i = y * gw + x
      if (isSky[i]) continue
      let bgDist = 0
      if (protos.length) {
        let best = 9
        for (const [bl, ba, bb] of protos) {
          const d = Math.hypot((Ls[i] - bl) * 0.95, (As[i] - ba) * 2.8, (Bs[i] - bb) * 2.8)
          if (d < best) best = d
        }
        bgDist = best
      }
      bgDistArr[i] = bgDist
      const struct = grad[i] * (0.48 + 0.85 * coh[i])
      let s = clamp01(bgDist * 2.55 + struct * 2.15)
      if (gFocus[i]) s = clamp01(s * 1.45 + Math.max(0, s - 0.18) * 0.40)
      if (gWater[i]) {
        const isTrueWater = bgDist > 0.090 || (Bs[i] < 0.015 && bgDist > 0.045)
        if (isTrueWater) s = clamp01(s + 0.44)
      }
      if (gTrees[i] && grad[i] > 0.045) s = clamp01(s + 0.22)
      if (x < safeMargin || x >= gw - safeMargin || y >= gh - 2) s *= 0.25
      sal[i] = s
      const u = x / gw
      const wgt = 0.12 + s * s
      sumW += wgt; sumX += u * wgt; sumY += v * wgt
    }
  }

  // ---- 步骤 3：高内容留存的饱满有机主体（保住 ~85–90% 画面丰富度，彻底摆脱椭圆又不挖空）----
  const cx = sumW > 0 ? Math.max(0.45, Math.min(0.55, sumX / sumW)) : 0.5
  const cyDef = terTop + terSpan * 0.50
  const cy = sumW > 0 ? Math.max(terTop + 0.10, Math.min(0.72, sumY / sumW * 0.35 + cyDef * 0.65)) : cyDef
  // 宽裕的水平与纵向半轴 + 超有机幂次 (2.45)，既非矩形亦非椭圆，完整保住雪坡、草滩与群山肩线
  const rxBase = 0.445, ryBase = terSpan * 0.47
  const corePresence = new Float32Array(N)
  const rMap = new Float32Array(N)
  const pA = hash2(seed, 41) * 6.283, pB = hash2(seed, 53) * 6.283

  for (let y = 0; y < gh; y++) {
    const v = y / gh
    for (let x = 0; x < gw; x++) {
      const u = x / gw, i = y * gw + x
      const dx = (u - cx) / rxBase
      const dy = (v - cy) / Math.max(0.20, ryBase)
      const th = Math.atan2(dy, dx)
      const warp = 1 + 0.08 * Math.sin(th * 2 + pA) + 0.065 * Math.cos(th * 3 + pB) +
        (vnoise(u * 3.8, v * 3.8, 32, seed + 23) - 0.5) * 0.22 +
        (vnoise(u * 9.0, v * 9.0, 64, seed + 31) - 0.5) * 0.10
      const pNorm = Math.pow(Math.pow(Math.abs(dx), 2.45) + Math.pow(Math.abs(dy), 2.45), 1 / 2.45)
      const r = pNorm / Math.max(0.58, warp)
      rMap[i] = r
      const outer = hasRealContent ? 1.08 : 1.24
      const inner = hasRealContent ? 0.78 : 0.90
      corePresence[i] = 1 - smoothstep(inner, outer, r)
    }
  }

  // ---- 步骤 4：8 邻域测地线特征流追踪（识别触及外缘的蜿蜒河流、蓝色护栏公路、水带）----
  const ribbon = new Float32Array(N)
  const ribSeedR = extend >= 3 ? 0.90 : 0.86
  const ribSeedSal = extend >= 3 ? 0.30 : 0.36
  const ribSeedBg = extend >= 3 ? 0.060 : 0.072
  for (let y = 0; y < gh; y++) {
    for (let x = safeMargin; x < gw - safeMargin; x++) {
      const i = y * gw + x
      if (isSky[i]) continue
      if (rMap[i] < ribSeedR && sal[i] > ribSeedSal && bgDistArr[i] > ribSeedBg) {
        ribbon[i] = smoothstep(ribSeedSal - 0.02, 0.72, sal[i])
      }
    }
  }
  const propRibbon = (p, q, dx, dy) => {
    const rp = ribbon[p]
    if (rp <= 0.04 || isSky[q]) return
    const stepLen = dx && dy ? 1.414 : 1.0
    const dcRaw = Math.hypot((Ls[q] - Ls[p]) * 1.05, (As[q] - As[p]) * 2.6, (Bs[q] - Bs[p]) * 2.6)
    const dc = Math.max(0, dcRaw - 0.016)
    const inv = 1 / stepLen
    const align = Math.abs(dx * inv * Math.cos(ang[q]) + dy * inv * Math.sin(ang[q]))
    const flowBonus = coh[q] > 0.28 ? 0.44 + 0.56 * (1 - align) : 1.0
    const bgPenalty = Math.max(0, (extend >= 3 ? 0.24 : 0.29) - sal[q]) * 0.72 + Math.max(0, ribSeedBg - bgDistArr[q]) * 2.5
    const decay = (extend >= 3 ? 0.0025 : 0.0030) * stepLen + dc * 1.26 * flowBonus + bgPenalty * stepLen
    const cand = rp - decay
    if (cand > ribbon[q]) ribbon[q] = cand
  }
  for (let pass = 0; pass < 12; pass++) {
    for (let y = 0; y < gh; y++) {
      for (let x = safeMargin; x < gw - safeMargin; x++) {
        const i = y * gw + x
        if (x > safeMargin) propRibbon(i - 1, i, 1, 0)
        if (y > 0) {
          propRibbon(i - gw, i, 0, 1)
          if (x > safeMargin) propRibbon(i - gw - 1, i, 1, 1)
          if (x + 1 < gw - safeMargin) propRibbon(i - gw + 1, i, -1, 1)
        }
      }
      for (let x = gw - 1 - safeMargin; x >= safeMargin; x--) {
        const i = y * gw + x
        if (x + 1 < gw - safeMargin) propRibbon(i + 1, i, -1, 0)
        if (y > 0) propRibbon(i - gw, i, 0, 1)
      }
    }
    for (let y = gh - 1; y >= 0; y--) {
      for (let x = safeMargin; x < gw - safeMargin; x++) {
        const i = y * gw + x
        if (y + 1 < gh) {
          propRibbon(i + gw, i, 0, -1)
          if (x > safeMargin) propRibbon(i + gw - 1, i, 1, -1)
          if (x + 1 < gw - safeMargin) propRibbon(i + gw + 1, i, -1, -1)
        }
        if (x > safeMargin) propRibbon(i - 1, i, 1, 0)
        if (x + 1 < gw - safeMargin) propRibbon(i + 1, i, -1, 0)
      }
    }
  }
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < safeMargin; x++) ribbon[y * gw + x] = ribbon[y * gw + safeMargin] * 0.90
    for (let x = gw - safeMargin; x < gw; x++) ribbon[y * gw + x] = ribbon[y * gw + gw - 1 - safeMargin] * 0.90
  }

  const ribbonSoft = blur2D(ribbon, gw, gh, Math.max(2, Math.round(Math.min(gw, gh) * 0.024)))
  const ribbonGrid = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    if (isSky[i]) continue
    ribbonGrid[i] = clamp01(Math.max(ribbon[i], ribbonSoft[i] * 1.42))
  }

  // ---- 步骤 5：合成最终控制场（饱满地景 + 无蓝边宽阔淡天 + 山尖破出）----
  const presenceGrid = new Float32Array(N)
  const skyWashGrid = new Float32Array(N)
  const protrudeGrid = new Float32Array(N)

  for (let y = 0; y < gh; y++) {
    const v = y / gh
    // 温和自然的波浪边收（4%–10% 起伏），既保住饱满画面又消灭侧边直切
    const leftRecess = 0.038 + 0.062 * vnoise(v * 4.1, 1.7, 32, seed + 101) + 0.024 * vnoise(v * 10.5, 2.3, 64, seed + 107)
    const rightRecess = 0.038 + 0.062 * vnoise(v * 4.1, 5.1, 32, seed + 109) + 0.024 * vnoise(v * 10.5, 6.7, 64, seed + 113)
    for (let x = 0; x < gw; x++) {
      const u = x / gw, i = y * gw + x
      const sy = skyline[x]
      const botRecess = 0.026 + 0.060 * vnoise(u * 4.0, 8.3, 32, seed + 127) + 0.022 * vnoise(u * 10, 9.1, 64, seed + 131)
      const topRecess = 0.036 + 0.065 * vnoise(u * 4.0, 3.3, 32, seed + 137)

      const ca = Math.cos(ang[i]), sa = Math.sin(ang[i])
      const su = u * ca + v * sa, sv = -u * sa + v * ca
      const dryBreak = (vnoise(su * 16, sv * 42, 128, seed + 61) - 0.5) * 0.24 +
        (vnoise(u * 29, v * 29, 128, seed + 73) - 0.5) * 0.10

      const envLR = smoothstep(leftRecess * 0.32, leftRecess * 1.48, u) *
        smoothstep(rightRecess * 0.32, rightRecess * 1.48, 1 - u)
      const envBot = smoothstep(botRecess * 0.28, botRecess * 1.42, 1 - v)
      const envTop = smoothstep(topRecess * 0.28, topRecess * 1.45, v)

      if (isSky[i]) {
        // 宽阔独立淡薄天空底色：完全按水平/云纹自由消散，绝不贴着山脊画窄蓝边！
        const topCut = skyWashTop[x]
        const refBottom = Math.max(horizonBase, topCut + 0.16)
        const t = (v - topCut) / Math.max(0.14, refBottom - topCut)
        const cloudNoise = (vnoise(u * 3.6, v * 11.5, 64, seed + 83) - 0.5) * 0.36 +
          (vnoise(u * 9.5, v * 22, 128, seed + 97) - 0.5) * 0.14
        const skySideFade = smoothstep(leftRecess * 0.55, leftRecess * 2.45, u) *
          smoothstep(rightRecess * 0.55, rightRecess * 2.45, 1 - u)
        const skyTopFade = smoothstep(topRecess * 0.50, topRecess * 2.15, v)
        const localDrama = clamp01(Math.max(0, As[i] * 2.2 + Bs[i] * 1.6) + grad[i] * 1.8)
        // 普通淡蓝天空保持轻盈柔透（最高 0.62），让厚涂山峰稳稳压住且无蓝框感；火烧云/巨云可到 0.90
        const baseMax = 0.60 + 0.30 * Math.max(skyDrama, localDrama * 0.42)
        // 在高耸山尖附近主动提前散淡天空，彻底避免雪峰轮廓外粘着一圈暗蓝边
        const peakClean = hasTallPeaks && skyDrama < 0.52
          ? (1 - smoothstep(0.04, 0.15, peakProm[x]) * 0.55 * (1 - clamp01(t)))
          : 1
        const sp = smoothstep(-0.22, 0.78, t + cloudNoise) * baseMax * skySideFade * skyTopFade * peakClean
        presenceGrid[i] = clamp01(sp)
        skyWashGrid[i] = clamp01(effectiveSkyConf * (1 - skyDrama * 1.25))
        protrudeGrid[i] = skyDrama > 0.52 ? clamp01(sp * localDrama * 0.80) : 0
      } else {
        // 山体/树冠饱满厚涂，山尖直接冲破上方独立淡天，左右两翼自然留白不生硬裁切
        let peakBoost = 0
        if (effectiveSkyConf > 0.25) {
          const distBelowRidge = v - sy
          const promFactor = smoothstep(0.012, 0.10, peakProm[x])
          const ridgeBand = 1 - smoothstep(0.14, 0.50, distBelowRidge)
          peakBoost = ridgeBand * (0.78 + 0.22 * promFactor) * envLR * envTop
        }
        const organicCore = corePresence[i] * envLR * envBot * (effectiveSkyConf > 0.25 ? 1 : envTop)
        // 火烧云无天空分割场景（如 04）上方两角仍保持自然柔收，不让晚霞顶缘拉直
        const ribMask = effectiveSkyConf < 0.25 && skyDrama > 0.60 && v < 0.30 ? envLR * envTop : 1
        const rib = ribbonGrid[i] * ribMask
        protrudeGrid[i] = clamp01(Math.max(peakBoost * 0.95, rib))
        const rawP = Math.max(organicCore, peakBoost, rib)
        const breakWeight = (1 - smoothstep(0.76, 0.96, rawP)) * smoothstep(0.02, 0.22, rawP)
        presenceGrid[i] = clamp01(rawP + dryBreak * breakWeight)
        skyWashGrid[i] = 0
      }
    }
  }

  const presenceSmooth = blur2D(presenceGrid, gw, gh, 1)
  const skyWashSmooth = blur2D(skyWashGrid, gw, gh, 2)
  for (let i = 0; i < N; i++) {
    const sharp = protrudeGrid[i] > 0.52 ? 0.68 : 0.34
    presenceGrid[i] = clamp01(presenceGrid[i] * sharp + presenceSmooth[i] * (1 - sharp))
    if (isSky[i]) skyWashGrid[i] = clamp01(skyWashGrid[i] * 0.45 + skyWashSmooth[i] * 0.55)
  }

  // ---- 步骤 6：提取并聚类“画幅外延展特征出口”（featureExits / mountainExits / cloudExits / foliageExits）----
  const edgeScan = Math.max(2, safeMargin)
  const ribMin = extend >= 3 ? 0.36 : 0.48
  const presMin = extend >= 3 ? 0.38 : 0.48
  const bgMin = extend >= 3 ? 0.068 : 0.095
  const rawExits = []
  const scanExit = (x, y, nx, ny, side) => {
    if (extend <= 0) return
    const i = y * gw + x
    const v = y / gh
    if (isSky[i]) return
    const rib = ribbonGrid[i]
    const pres = presenceGrid[i]
    // 仅在下半区前景或显式水体/焦点区提取延展河口与路口，避免半山腰岩壁乱生杂须
    if (side !== 'bottom' && v < 0.54 && !gWater[i] && !gFocus[i]) return
    if (rib < ribMin || pres < presMin || bgDistArr[i] < bgMin) return
    if (side === 'top' && effectiveSkyConf < 0.25) return
    const isWaterLike = gWater[i] === 1 || ((Bs[i] < 0.012 || As[i] < -0.028) && bgDistArr[i] > (extend >= 3 ? 0.072 : 0.115))
    if (!isWaterLike && coh[i] < (extend >= 3 ? 0.34 : 0.38)) return
    let a = ang[i]
    let dx = Math.cos(a), dy = Math.sin(a)
    let dot = dx * nx + dy * ny
    if (dot < 0) { a += Math.PI; dx = -dx; dy = -dy; dot = -dot }
    if (dot < 0.30) {
      const outA = Math.atan2(ny, nx)
      const mix = 0.50
      a = Math.atan2(Math.sin(a) * (1 - mix) + Math.sin(outA) * mix, Math.cos(a) * (1 - mix) + Math.cos(outA) * mix)
    }
    rawExits.push({
      side, x, y, u: (x + 0.5) / gw, v: (y + 0.5) / gh, nx, ny,
      angle: a, strength: rib, coherence: coh[i],
      kind: isWaterLike ? 'river' : (coh[i] > 0.46 ? 'road' : 'ridge')
    })
  }
  if (extend > 0) {
    for (let x = edgeScan; x < gw - edgeScan; x++) {
      scanExit(x, gh - 1 - edgeScan, 0, 1, 'bottom')
    }
    for (let y = edgeScan; y < gh - edgeScan; y++) {
      scanExit(edgeScan, y, -1, 0, 'left')
      scanExit(gw - 1 - edgeScan, y, 1, 0, 'right')
    }
  }

  // 把相邻连续出口像素聚合成干净独立的延展河口/路口
  const featureExits = []
  const bySide = {bottom: [], left: [], right: []}
  for (const e of rawExits) bySide[e.side].push(e)
  for (const side of ['bottom', 'left', 'right']) {
    const list = bySide[side]
    if (!list.length) continue
    const clusters = []
    let cur = [list[0]]
    for (let k = 1; k < list.length; k++) {
      const prev = cur[cur.length - 1], next = list[k]
      const dist = side === 'bottom' ? Math.abs(next.x - prev.x) : Math.abs(next.y - prev.y)
      if (dist <= 4) cur.push(next)
      else { clusters.push(cur); cur = [next] }
    }
    clusters.push(cur)
    const spanAxis = side === 'bottom' ? gw : gh
    for (const cl of clusters) {
      if (cl.length < 3 || cl.length > spanAxis * 0.44) continue
      const best = cl.reduce((a, b) => b.strength > a.strength ? b : a)
      let sx = 0, sy = 0, sw = 0, scos = 0, ssin = 0, scoh = 0, waterVotes = 0
      for (const p of cl) {
        const w0 = p.strength
        sx += p.u * w0; sy += p.v * w0; sw += w0
        scos += Math.cos(p.angle) * w0; ssin += Math.sin(p.angle) * w0
        scoh += p.coherence * w0
        if (p.kind === 'river') waterVotes++
      }
      featureExits.push({
        side,
        u: sx / sw, v: sy / sw,
        nx: best.nx, ny: best.ny,
        angle: Math.atan2(ssin, scos),
        widthFrac: Math.min(0.14, Math.max(0.028, cl.length / spanAxis)),
        strength: clamp01((best.strength - (ribMin - 0.10)) * 1.45),
        coherence: scoh / sw,
        kind: waterVotes >= cl.length * 0.45 ? 'river' : best.kind
      })
    }
  }
  const maxFeatureExits = extend >= 4 ? 5 : extend === 3 ? 4 : extend === 2 ? 3 : 2
  const minFeatureSep = extend >= 3 ? 0.12 : 0.16
  featureExits.sort((a, b) => (b.strength * (b.kind === 'river' ? 1.45 : b.kind === 'road' ? 1.15 : 0.7)) -
    (a.strength * (a.kind === 'river' ? 1.45 : a.kind === 'road' ? 1.15 : 0.7)))
  const selectedExits = []
  for (const ex of featureExits) {
    if (selectedExits.length >= maxFeatureExits) break
    if (ex.kind === 'ridge' && ex.strength < (extend >= 3 ? 0.58 : 0.75)) continue
    if (selectedExits.some(o => Math.hypot(o.u - ex.u, o.v - ex.v) < minFeatureSep)) continue
    selectedExits.push(ex)
  }

  // ---- 左右山脉余脉检测（mountainExits）----
  const mountainExits = []
  if (extend >= 1 && topSmooth && skyConfidence > 0.12) {
    const stripW = Math.max(4, Math.round(gw * 0.065))
    for (const side of ['left', 'right']) {
      const x0 = side === 'left' ? edgeScan : Math.max(edgeScan, gw - 1 - edgeScan - stripW)
      const x1 = side === 'left' ? Math.min(gw - 1 - edgeScan, edgeScan + stripW) : gw - 1 - edgeScan
      if (x1 <= x0) continue
      const skyArr = []
      for (let x = x0; x <= x1; x++) skyArr.push(skyline[x])
      const skyTop = quantile(skyArr, 0.5)
      if (skyTop < 0.095 || skyTop > 0.80) continue
      const yTop = Math.max(safeTop + 1, Math.round(skyTop * gh))
      const yScanStart = yTop + Math.max(4, Math.round(gh * 0.10))
      let yBase = Math.min(gh - 1 - edgeScan, Math.round(gh * 0.78))
      let waterStreak = 0, flatStreak = 0
      for (let y = yScanStart; y < gh - edgeScan; y++) {
        let rowB = 0, rowL = 0, rowTex = 0, rowGrad = 0, rowWater = 0, cnt = 0
        for (let x = x0; x <= x1; x++) {
          const i = y * gw + x
          rowB += Bs[i]; rowL += Ls[i]; rowTex += tex[i]; rowGrad += grad[i]; rowWater += gWater[i]; cnt++
        }
        rowB /= cnt; rowL /= cnt; rowTex /= cnt; rowGrad /= cnt
        const isCalmWater = (rowB < -0.020 && rowL > 0.25 && rowL < 0.72 && rowTex < 0.015 && rowGrad < 0.036) ||
          (rowB < 0.008 && rowL < 0.60 && rowTex < 0.011 && rowGrad < 0.026) || (rowWater / cnt > 0.65)
        const isFlatValley = (y / gh > 0.46) && (rowTex < 0.013 && rowGrad < 0.030)
        if (isCalmWater) {
          waterStreak++
          if (waterStreak >= 4) { yBase = y - 3; break }
        } else waterStreak = 0
        if (isFlatValley) {
          flatStreak++
          if (flatStreak >= 6) { yBase = y - 4; break }
        } else flatStreak = 0
      }
      const baseV = yBase / gh
      const terrainHeight = baseV - skyTop
      if (terrainHeight < 0.10) continue

      const lumPts = [], pxList = []
      let sumGrad = 0, maxGrad = 0, sumTex = 0
      for (let y = yTop; y <= yBase; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * gw + x
          lumPts.push(Ls[i])
          pxList.push({lum: Ls[i], y, r: small[i * 3], g: small[i * 3 + 1], b: small[i * 3 + 2]})
          sumGrad += grad[i]; sumTex += tex[i]
          if (grad[i] > maxGrad) maxGrad = grad[i]
        }
      }
      if (!pxList.length) continue
      const meanGrad = sumGrad / pxList.length, meanTex = sumTex / pxList.length
      const lumSpan = quantile(lumPts, 0.90) - quantile(lumPts, 0.10)
      const outerX = side === 'left' ? x0 : x1
      const innerX = side === 'left' ? x1 : x0
      const dxNorm = Math.max(0.02, Math.abs(innerX - outerX) / gw)
      const slopeOut = (skyline[outerX] - skyline[innerX]) / dxNorm
      const hasRelief = meanGrad > 0.016 || maxGrad > 0.060 || meanTex > 0.012 || lumSpan > 0.055 || Math.abs(slopeOut) > 0.12
      if (!hasRelief) continue

      pxList.sort((a, b) => a.lum - b.lum)
      const avgRgb = slice => {
        if (!slice.length) return [128, 128, 128]
        let r = 0, g = 0, b = 0
        for (const p of slice) { r += p.r; g += p.g; b += p.b }
        return [Math.round(r / slice.length), Math.round(g / slice.length), Math.round(b / slice.length)]
      }
      const litColor = avgRgb(pxList.slice(Math.floor(pxList.length * 0.68), Math.max(1, Math.floor(pxList.length * 0.94))))
      const shadowColor = avgRgb(pxList.slice(Math.floor(pxList.length * 0.10), Math.max(1, Math.floor(pxList.length * 0.36))))
      const footRows = pxList.filter(p => p.y >= yTop + Math.round((yBase - yTop) * 0.72))
      const footColor = avgRgb(footRows.length ? footRows : pxList.slice(Math.floor(pxList.length * 0.35), Math.floor(pxList.length * 0.65)))
      const strength = clamp01(0.42 + terrainHeight * 1.1 + lumSpan * 0.8 + Math.min(0.25, meanGrad * 3.0))

      mountainExits.push({
        side, nx: side === 'left' ? -1 : 1, ny: 0,
        skyTop, baseV,
        slope: Math.max(-1.2, Math.min(1.2, slopeOut)),
        strength, litColor, shadowColor, footColor
      })
    }
  }

  // ---- 若检测到左右山脉余脉，则在山体通道内将边界内侧的 presenceGrid 衔接至画框边缘，消除内部白带断层 ----
  if (extend >= 1 && mountainExits.length) {
    const bridgeSpan = Math.round(gw * 0.16)
    for (const m of mountainExits) {
      for (let y = 0; y < gh; y++) {
        const v = y / gh
        if (v < m.skyTop - 0.03 || v > m.baseV + 0.06) continue
        const vFade = smoothstep(m.skyTop - 0.03, m.skyTop + 0.03, v) * (1 - smoothstep(m.baseV - 0.02, m.baseV + 0.06, v))
        if (vFade <= 0.01) continue
        for (let dx = 0; dx < bridgeSpan; dx++) {
          const x = m.side === 'left' ? dx : gw - 1 - dx
          const tEdge = 1 - smoothstep(0, bridgeSpan, dx)
          const i = y * gw + x
          const target = Math.max(presenceGrid[i], vFade * (0.78 + 0.16 * tEdge))
          presenceGrid[i] = presenceGrid[i] + (target - presenceGrid[i]) * tEdge
          protrudeGrid[i] = Math.max(protrudeGrid[i], vFade * tEdge * 0.85)
        }
      }
    }
  }

  // ---- 云海与霞光出口（cloudExits，extend >= 2，严禁在空白退让天顶悬浮起笔）----
  const cloudExits = []
  if (extend >= 2) {
    const rawClouds = []
    const scanCloud = (x, y, nx, ny, side) => {
      const i = y * gw + x, v = y / gh
      if (presenceGrid[i] < 0.36) return
      if (!isSky[i] && !(v < 0.34 && skyDrama >= 0.38)) return
      const cloudSig = clamp01(Math.max(0, As[i] * 2.4 + Bs[i] * 1.5) + grad[i] * 1.9 + (Ls[i] > 0.70 && tex[i] < 0.028 ? 0.34 : 0))
      if (skyDrama < 0.38 && cloudSig < 0.42) return
      if (cloudSig < 0.28) return
      rawClouds.push({
        side, x, y, u: (x + 0.5) / gw, v: (y + 0.5) / gh, nx, ny,
        sig: cloudSig, r: small[i * 3], g: small[i * 3 + 1], b: small[i * 3 + 2]
      })
    }
    const maxCloudY = Math.round(gh * 0.45)
    for (let y = edgeScan; y < maxCloudY; y++) {
      // 向内采样至 8% 处确认实画云体，避免外缘退让导致漏检或悬空
      const lx = Math.min(gw - 1, Math.round(gw * 0.08))
      const rx = Math.max(0, Math.round(gw * 0.92))
      scanCloud(lx, y, -1, 0, 'left')
      scanCloud(rx, y, 1, 0, 'right')
    }
    const cBySide = {top: [], left: [], right: []}
    for (const c of rawClouds) cBySide[c.side].push(c)
    const cloudCand = []
    for (const side of ['left', 'right', 'top']) {
      const list = cBySide[side]
      if (!list.length) continue
      const clusters = []
      let cur = [list[0]]
      for (let k = 1; k < list.length; k++) {
        const prev = cur[cur.length - 1], next = list[k]
        const dist = side === 'top' ? Math.abs(next.x - prev.x) : Math.abs(next.y - prev.y)
        if (dist <= 5) cur.push(next)
        else { clusters.push(cur); cur = [next] }
      }
      clusters.push(cur)
      const spanAxis = side === 'top' ? gw : gh
      for (const cl of clusters) {
        if (cl.length < 4 || cl.length > spanAxis * 0.52) continue
        let sx = 0, sy = 0, sw = 0, sr = 0, sg = 0, sb = 0, peak = 0
        for (const p of cl) {
          sx += p.u * p.sig; sy += p.v * p.sig; sr += p.r * p.sig; sg += p.g * p.sig; sb += p.b * p.sig; sw += p.sig
          if (p.sig > peak) peak = p.sig
        }
        const first = cl[0]
        cloudCand.push({
          side, u: sx / sw, v: sy / sw, nx: first.nx, ny: first.ny,
          angle: Math.atan2(first.ny, first.nx),
          widthFrac: Math.min(0.24, Math.max(0.05, cl.length / spanAxis)),
          strength: clamp01(peak * 0.85 + (skyDrama >= 0.38 ? 0.18 : 0)),
          color: [Math.round(sr / sw), Math.round(sg / sw), Math.round(sb / sw)]
        })
      }
    }
    cloudCand.sort((a, b) => (b.strength * (b.side === 'top' ? 0.72 : 1.0)) - (a.strength * (a.side === 'top' ? 0.72 : 1.0)))
    const maxClouds = extend >= 3 ? 3 : 2
    for (const c of cloudCand) {
      if (cloudExits.length >= maxClouds) break
      if (cloudExits.some(o => Math.hypot(o.u - c.u, o.v - c.v) < 0.22)) continue
      cloudExits.push(c)
    }
  }

  // ---- 前景树冠/草滩散笔出口（foliageExits，extend >= 2）----
  const foliageExits = []
  if (extend >= 2) {
    const rawFol = []
    const scanFol = (x, y, nx, ny, side) => {
      const i = y * gw + x, v = y / gh
      if (isSky[i] || presenceGrid[i] < 0.44) return
      const isWater = gWater[i] === 1 || (Bs[i] < -0.015 && tex[i] < 0.025)
      if (isWater) return
      const folSig = clamp01((gTrees[i] ? 0.45 : 0) + tex[i] * 14 + grad[i] * 3.5)
      if (folSig < 0.36) return
      const u = (x + 0.5) / gw, vv = (y + 0.5) / gh
      if (selectedExits.some(ex => Math.hypot(ex.u - u, ex.v - vv) < 0.14)) return
      rawFol.push({
        side, x, y, u, v: vv, nx, ny,
        angle: Math.atan2(ny, nx),
        sig: folSig, r: small[i * 3], g: small[i * 3 + 1], b: small[i * 3 + 2]
      })
    }
    for (let x = edgeScan; x < gw - edgeScan; x++) scanFol(x, gh - 1 - edgeScan, 0, 1, 'bottom')
    const folMinY = Math.round(gh * 0.56), folMaxY = Math.round(gh * 0.94)
    for (let y = folMinY; y < folMaxY; y++) {
      scanFol(edgeScan, y, -1, 0, 'left')
      scanFol(gw - 1 - edgeScan, y, 1, 0, 'right')
    }
    const fBySide = {bottom: [], left: [], right: []}
    for (const f of rawFol) fBySide[f.side].push(f)
    const folCand = []
    for (const side of ['bottom', 'left', 'right']) {
      const list = fBySide[side]
      if (!list.length) continue
      const clusters = []
      let cur = [list[0]]
      for (let k = 1; k < list.length; k++) {
        const prev = cur[cur.length - 1], next = list[k]
        const dist = side === 'bottom' ? Math.abs(next.x - prev.x) : Math.abs(next.y - prev.y)
        if (dist <= 4) cur.push(next)
        else { clusters.push(cur); cur = [next] }
      }
      clusters.push(cur)
      const spanAxis = side === 'bottom' ? gw : gh
      for (const cl of clusters) {
        if (cl.length < 3 || cl.length > spanAxis * 0.42) continue
        let sx = 0, sy = 0, sw = 0, sr = 0, sg = 0, sb = 0, peak = 0
        for (const p of cl) {
          sx += p.u * p.sig; sy += p.v * p.sig; sr += p.r * p.sig; sg += p.g * p.sig; sb += p.b * p.sig; sw += p.sig
          if (p.sig > peak) peak = p.sig
        }
        const first = cl[0]
        folCand.push({
          side, u: sx / sw, v: sy / sw, nx: first.nx, ny: first.ny,
          angle: Math.atan2(first.ny, first.nx),
          widthFrac: Math.min(0.18, Math.max(0.04, cl.length / spanAxis)),
          strength: clamp01(peak),
          color: [Math.round(sr / sw), Math.round(sg / sw), Math.round(sb / sw)]
        })
      }
    }
    folCand.sort((a, b) => b.strength - a.strength)
    const maxFol = extend >= 3 ? 3 : 2
    for (const f of folCand) {
      if (foliageExits.length >= maxFol) break
      if (foliageExits.some(o => Math.hypot(o.u - f.u, o.v - f.v) < 0.18)) continue
      foliageExits.push(f)
    }
  }

  const sampleGrid = (grid, u, v) => {
    const fx = clamp01(u) * (gw - 1), fy = clamp01(v) * (gh - 1)
    const x0 = fx | 0, y0 = fy | 0
    const x1 = x0 + 1 < gw ? x0 + 1 : x0, y1 = y0 + 1 < gh ? y0 + 1 : y0
    const tx = fx - x0, ty = fy - y0
    const a = grid[y0 * gw + x0] * (1 - tx) + grid[y0 * gw + x1] * tx
    const b = grid[y1 * gw + x0] * (1 - tx) + grid[y1 * gw + x1] * tx
    return a * (1 - ty) + b * ty
  }

  return {
    gw, gh,
    presenceGrid, skyWashGrid, protrudeGrid, ribbonGrid, skyline, skyConfidence: effectiveSkyConf, skyDrama,
    featureExits: selectedExits, mountainExits, cloudExits, foliageExits,
    presenceAt: (u, v) => sampleGrid(presenceGrid, u, v),
    skyWashAt: (u, v) => sampleGrid(skyWashGrid, u, v),
    protrudeAt: (u, v) => sampleGrid(protrudeGrid, u, v),
    ribbonAt: (u, v) => sampleGrid(ribbonGrid, u, v),
    skylineAt: u => skyline[Math.min(gw - 1, Math.max(0, Math.round(clamp01(u) * (gw - 1))))]
  }
}
