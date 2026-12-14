// 浏览器安全的 art-5.2 档位定义与配方解析唯一真相源（无 Node/文件/渲染依赖）
export const ART_STYLE_LEVELS = Object.freeze([
  Object.freeze({
    value: 1,
    id: 'realistic',
    label: '写实罩染',
    hint: '细笔保结构 · 微浮雕薄罩染 · 严格防串色',
    brushScale: 0.74,
    abstraction: 12,
    impasto: 32,
    chroma: 42
  }),
  Object.freeze({
    value: 2,
    id: 'delicate',
    label: '细腻画意',
    hint: '保留五层建模 · 轻度色块归纳 · 柔和笔触',
    brushScale: 0.90,
    abstraction: 26,
    impasto: 46,
    chroma: 48
  }),
  Object.freeze({
    value: 3,
    id: 'impasto',
    label: '经典厚涂',
    hint: '均衡刮刀厚涂 · 保留识别度与生动刀痕',
    brushScale: 1.05,
    abstraction: 42,
    impasto: 60,
    chroma: 54
  }),
  Object.freeze({
    value: 4,
    id: 'impressionist',
    label: '印象奔放',
    hint: '阔笔湿画交融 · 流动笔势 · 冷暖色彩跳动',
    brushScale: 1.42,
    abstraction: 68,
    impasto: 78,
    chroma: 68
  }),
  Object.freeze({
    value: 5,
    id: 'expressive',
    label: '大刀写意',
    hint: '巨幅刮刀重构 · 卷曲流场 · 干笔飞白写意',
    brushScale: 1.88,
    abstraction: 90,
    impasto: 92,
    chroma: 80
  })
])

export const ART_EXTEND_LEVELS = Object.freeze([
  Object.freeze({value: 0, id: 'contained', label: '收束框内', hint: '禁用框外续画，仅框内有机消融'}),
  Object.freeze({value: 1, id: 'subtle', label: '含蓄微溢', hint: '约 8% 纸边外扩，保留最显著微溢'}),
  Object.freeze({value: 2, id: 'natural', label: '自然舒展', hint: '约 16% 水平 / 14% 垂直，山脉河流自然延展'}),
  Object.freeze({value: 3, id: 'bold', label: '大胆延展', hint: '约 24% 水平 / 20% 垂直，绵延余脉与多弯河流'}),
  Object.freeze({value: 4, id: 'unbound', label: '破界漫游', hint: '约 32% 水平 / 26% 垂直，最大幅度破界融入纸底'})
])

export const ART_DECOR_MODES = Object.freeze([
  Object.freeze({
    id: 'rich',
    label: '典藏丰富',
    shortLabel: '典藏丰富',
    hint: '完整纸基装帧工艺装饰（画室角标、雕花邮票、相册角贴、盲压钢印、洒金双印）'
  }),
  Object.freeze({
    id: 'minimal',
    label: '克制雅致',
    shortLabel: '克制雅致',
    hint: '保留纸面肌理与极简收边线，突出纯净留白呼吸感'
  })
])

export const ART_DECOR_IDS = Object.freeze(ART_DECOR_MODES.map(d => d.id))

export const ART_PAPER_PRESETS = Object.freeze([
  Object.freeze({
    id: 'linen',
    label: '老旧亚麻油画布',
    shortLabel: '亚麻布',
    hint: '暖亚麻底料 · 内画框压痕、古铜角标与画室抬眉',
    baseHex: '#F5EAD4',
    inkHex: '#3E2B1D',
    mutedHex: '#69523D',
    swatchAccent: '#C8B08A'
  }),
  Object.freeze({
    id: 'postcard',
    label: '复古厚卡明信片',
    shortLabel: '明信片',
    hint: '高克重暖棉卡 · 内画邮票、双环邮戳与航邮微印',
    baseHex: '#F3EDE2',
    inkHex: '#332B24',
    mutedHex: '#6B5F53',
    swatchAccent: '#B59B7B'
  }),
  Object.freeze({
    id: 'album',
    label: '泛黄旧画册内页',
    shortLabel: '旧画册',
    hint: '氧化道林纸 · 相片角贴、装订中缝与古典双线版心',
    baseHex: '#EEE2C8',
    inkHex: '#2F261D',
    mutedHex: '#6D5E4C',
    swatchAccent: '#BFA77A'
  }),
  Object.freeze({
    id: 'cotton',
    label: '美术馆冷白棉绒纸',
    shortLabel: '冷白棉',
    hint: 'Arches 冷压棉纸 · 双层压凹槽、干印钢印与铅笔编号',
    baseHex: '#F1F2EE',
    inkHex: '#23262B',
    mutedHex: '#646971',
    swatchAccent: '#AEB3BA'
  }),
  Object.freeze({
    id: 'xuan',
    label: '东方手工宣纸',
    shortLabel: '宣纸',
    hint: '云龙麻纤维与细洒金箔 · 乌丝画栏、引首闲章与朱白双印',
    baseHex: '#F2EAD7',
    inkHex: '#2B2520',
    mutedHex: '#6A5E52',
    swatchAccent: '#9E3B33'
  })
])

export const ART_PAPER_IDS = Object.freeze(ART_PAPER_PRESETS.map(p => p.id))

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
const hasExplicit = v => v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))

export function resolveArtRecipe(options = {}) {
  const rawStyle = hasExplicit(options.artStyle) ? Math.round(Number(options.artStyle)) : 3
  const style = clamp(rawStyle, 1, 5)
  const rawExtend = hasExplicit(options.artExtend) ? Math.round(Number(options.artExtend)) : 2
  const extend = clamp(rawExtend, 0, 4)
  const paper = ART_PAPER_IDS.includes(options.artPaper) ? options.artPaper : 'linen'
  const decor = ART_DECOR_IDS.includes(options.artDecor) ? options.artDecor : 'rich'
  const base = ART_STYLE_LEVELS[style - 1] || ART_STYLE_LEVELS[2]

  const overBrush = hasExplicit(options.artBrushScale)
  const overAbs = hasExplicit(options.artAbstraction)
  const overImp = hasExplicit(options.artImpasto)
  const overChr = hasExplicit(options.artChroma)

  const brushScale = Number((overBrush ? clamp(Number(options.artBrushScale), 0.5, 2.0) : base.brushScale).toFixed(2))
  const abstraction = Math.round(overAbs ? clamp(Number(options.artAbstraction), 0, 100) : base.abstraction)
  const impasto = Math.round(overImp ? clamp(Number(options.artImpasto), 0, 100) : base.impasto)
  const chroma = Math.round(overChr ? clamp(Number(options.artChroma), 0, 100) : base.chroma)

  return {
    style,
    extend,
    paper,
    decor,
    brushScale,
    abstraction,
    impasto,
    chroma,
    overrides: {
      artBrushScale: overBrush,
      artAbstraction: overAbs,
      artImpasto: overImp,
      artChroma: overChr
    }
  }
}
