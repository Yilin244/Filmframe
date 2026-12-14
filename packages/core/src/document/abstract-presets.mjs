// 浏览器安全的 abstract-1.0 独立离线抽象画档预设与配方解析唯一真相源（无 Node/文件/渲染依赖）
export const ABSTRACT_STYLES = Object.freeze([
  Object.freeze({
    id: 'woodblock',
    label: '套色版画',
    shortLabel: '版画',
    enLabel: 'WOODBLOCK',
    hint: '不规则刻版画心 · 硬朗刀刻色层 · 经典套印微错位露白'
  }),
  Object.freeze({
    id: 'swiss',
    label: '瑞士构成',
    shortLabel: '构成',
    enLabel: 'SWISS GRID',
    hint: '去具象比例网格 · 几何色域切分 · 发丝构造线与现代留白'
  }),
  Object.freeze({
    id: 'topo',
    label: '地形等高线',
    shortLabel: '等高线',
    enLabel: 'TOPOGRAPHIC',
    hint: '山脊深浅等值线簇 · 矿物晕块底衬 · 博物科考比例标尺'
  }),
  Object.freeze({
    id: 'mineral',
    label: '矿石淡彩',
    shortLabel: '淡彩',
    enLabel: 'MINERAL WASH',
    hint: '大片呼吸留白 · 透明水彩叠色 · 湿边色素沉积水痕'
  })
])

export const ABSTRACT_LAYOUTS = Object.freeze([
  Object.freeze({
    id: 'asymmetric',
    label: '非对称画册',
    shortLabel: '非对称',
    enLabel: 'ASYMMETRIC MONOGRAPH',
    hint: '左侧抽象画心与右侧优雅题铭、四色细标跨栏对齐'
  }),
  Object.freeze({
    id: 'monograph',
    label: '博物图录',
    shortLabel: '图录',
    enLabel: 'ARCHIVE PLATE',
    hint: '极细图录版心框 · 居中作品与底栏三段式编号题记'
  }),
  Object.freeze({
    id: 'gallery',
    label: '经典居中',
    shortLabel: '居中',
    enLabel: 'GALLERY FOLIO',
    hint: '居中抽象图形配合宽字距衬线题名，兼容旧版插画过渡'
  })
])

export const ABSTRACT_DENSITY_LEVELS = Object.freeze([
  Object.freeze({value: 1, id: 'minimal', label: '极简留白', hint: '最克制色层与大量留白呼吸'}),
  Object.freeze({value: 2, id: 'restrained', label: '清雅克制', hint: '简练主结构与清晰节奏'}),
  Object.freeze({value: 3, id: 'balanced', label: '均衡构成', hint: '标准画册出版密度与层次均衡'}),
  Object.freeze({value: 4, id: 'rich', label: '丰润层叠', hint: '更丰富的色层分割与次级笔理'}),
  Object.freeze({value: 5, id: 'intricate', label: '细密织构', hint: '精细多级轮廓与致密印刷质感'})
])

export const ABSTRACT_PALETTES = Object.freeze([
  Object.freeze({
    id: 'faithful',
    label: '忠实原色',
    shortLabel: '原色',
    hint: '直接提纯原片 OKLab 主色相与冷暖关系'
  }),
  Object.freeze({
    id: 'muted',
    label: '莫兰迪克制',
    shortLabel: '莫兰迪',
    hint: '柔降饱和与明度均衡，偏向欧洲摄影画册调性'
  }),
  Object.freeze({
    id: 'mineral',
    label: '矿物雅调',
    shortLabel: '矿物',
    hint: '向石青、赭石、松烟与胡粉倾向的高雅艺术提纯'
  })
])

export const ABSTRACT_PAPERS = Object.freeze([
  Object.freeze({
    id: 'chalk',
    label: '柔白画册纸',
    shortLabel: '柔白',
    hint: '纯净柔白哑光画册纸（#F3F2EE）',
    baseHex: '#F3F2EE',
    inkHex: '#1D2228',
    mutedHex: '#5E656E',
    ruleHex: 'rgba(29,34,40,0.16)'
  }),
  Object.freeze({
    id: 'warm_cotton',
    label: '暖白棉纸',
    shortLabel: '暖棉',
    hint: '温润微暖高克重美术馆棉纸（#F5F0E6）',
    baseHex: '#F5F0E6',
    inkHex: '#28231E',
    mutedHex: '#6B6054',
    ruleHex: 'rgba(40,35,30,0.16)'
  }),
  Object.freeze({
    id: 'gallery_grey',
    label: '美术馆浅灰纸',
    shortLabel: '浅灰',
    hint: '冷峻展墙浅灰卡纸（#E8E8E5）',
    baseHex: '#E8E8E5',
    inkHex: '#1B1D20',
    mutedHex: '#595E65',
    ruleHex: 'rgba(27,29,32,0.18)'
  })
])

export const ABSTRACT_STYLE_IDS = Object.freeze(ABSTRACT_STYLES.map(s => s.id))
export const ABSTRACT_LAYOUT_IDS = Object.freeze(ABSTRACT_LAYOUTS.map(l => l.id))
export const ABSTRACT_PALETTE_IDS = Object.freeze(ABSTRACT_PALETTES.map(p => p.id))
export const ABSTRACT_PAPER_IDS = Object.freeze(ABSTRACT_PAPERS.map(p => p.id))

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
const hasExplicit = v => v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))

export function resolveAbstractRecipe(options = {}) {
  const style = ABSTRACT_STYLE_IDS.includes(options.abstractStyle) ? options.abstractStyle : 'woodblock'
  const layout = ABSTRACT_LAYOUT_IDS.includes(options.abstractLayout) ? options.abstractLayout : 'asymmetric'
  const rawDensity = hasExplicit(options.abstractDensity) ? Math.round(Number(options.abstractDensity)) : 3
  const density = clamp(rawDensity, 1, 5)
  const palette = ABSTRACT_PALETTE_IDS.includes(options.abstractPalette) ? options.abstractPalette : 'faithful'
  const paper = ABSTRACT_PAPER_IDS.includes(options.abstractPaper) ? options.abstractPaper : 'chalk'
  const showPalette = typeof options.abstractShowPalette === 'boolean' ? options.abstractShowPalette : true
  return {style, layout, density, palette, paper, showPalette}
}
