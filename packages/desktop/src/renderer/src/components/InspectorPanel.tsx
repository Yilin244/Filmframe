import {
  ART_STYLE_LEVELS,
  ART_EXTEND_LEVELS,
  ART_PAPER_PRESETS,
  ART_DECOR_MODES,
  ART_DECOR_IDS,
  resolveArtRecipe,
  ABSTRACT_STYLES,
  ABSTRACT_LAYOUTS,
  ABSTRACT_DENSITY_LEVELS,
  ABSTRACT_FIDELITY_LEVELS,
  ABSTRACT_PALETTES,
  ABSTRACT_PAPERS,
  resolveAbstractRecipe,
  DELIVER_PROFILE_ORDER,
  deliveryProfiles,
  scenarios,
  cleanField
} from '@filmframe/core/document'
import { AbstractStatus, GearPanel } from './GearPanel'
import { FontStatus, Logos, ResourceDir } from './Resources'
import { useEffect, useRef, useState } from 'react'
import {
  SlidersHorizontal,
  RotateCcw,
  ChevronDown,
  GripVertical,
  ArrowLeft,
  ArrowRight,
  FileInput,
  Save,
  ImagePlus,
  Frame,
  Paintbrush,
  Shapes,
  Layers,
  Wrench,
  Check
} from 'lucide-react'
import { actions, active, effective, mapEntry, run, usePlanStore } from '../store/planStore'
import { usePreviewStore, preview, type InspectorTab } from '../store/previewStore'
import { handleError } from '../store/queueStore'
import { zh, valueLabel, fieldLabel, basename } from '../i18n/zh-CN'
import { PaletteCard } from './PaletteCard'
import { GuideList } from './ArtAnnotationCanvas'
import { DarkroomSlider, SegmentedBar, SteppedIntensitySlider } from './Sliders'
import type { DeliverProfile, Options, Profile } from '../../../shared/types'

const api = window.filmframe
const num = new Set('frameStart videoMaxLongEdge'.split(' '))
const bool = new Set(
  'withExif preserveIcc rawBorder wideAlsoLetterbox tallAlsoLetterbox transparentOuter editorialGear progressive artColorLabels abstractShowPalette force selectedGallery'.split(
    ' '
  )
)
const styleIds = ['cinema_gate', 'floating_mat', 'museum_mat', 'editorial_frame', 'minimal']
const mountScenes = ['gate', 'raw'] as const
type MountScene = (typeof mountScenes)[number]

const fallbackChoices: Record<string, string[]> = {
  profile: ['both', 'video', 'master', 'art', 'abstract'],
  theme: ['obsidian', 'chalk'],
  bg: ['solid', 'blur'],
  masterCanvas: ['auto', '16:9'],
  showMeta: ['auto', 'true', 'false'],
  logoTone: ['silver', 'dark', 'original'],
  flashFit: ['contain', 'cover'],
  artEdge: ['organic', 'vignette'],
  artPaper: ART_PAPER_PRESETS.map(p => p.id),
  artDecor: [...ART_DECOR_IDS],
  abstractStyle: ABSTRACT_STYLES.map(s => s.id),
  abstractLayout: ABSTRACT_LAYOUTS.map(l => l.id),
  abstractPalette: ABSTRACT_PALETTES.map(p => p.id),
  abstractPaper: ABSTRACT_PAPERS.map(p => p.id)
}

const artDecorMap = Object.fromEntries(ART_DECOR_MODES.map(d => [d.id, d.shortLabel]))
const abstractLayoutMap = Object.fromEntries(ABSTRACT_LAYOUTS.map(l => [l.id, l.shortLabel]))
const abstractPaletteMap = Object.fromEntries(ABSTRACT_PALETTES.map(p => [p.id, p.shortLabel]))

function segLabel(k: string, val: string) {
  if (k === 'artDecor') return artDecorMap[val] || valueLabel(val)
  if (k === 'abstractLayout') return abstractLayoutMap[val] || valueLabel(val)
  if (k === 'abstractPalette') return abstractPaletteMap[val] || valueLabel(val)
  return valueLabel(val)
}

const toolTabs: Array<{ id: InspectorTab; label: string; icon: React.ReactNode }> = [
  { id: 'mount', label: zh.tabs.mount, icon: <Frame size={15} /> },
  { id: 'oil', label: zh.tabs.oil, icon: <Paintbrush size={15} /> },
  { id: 'abstract', label: zh.tabs.abstract, icon: <Shapes size={15} /> },
  { id: 'delivery', label: zh.tabs.delivery, icon: <Layers size={15} /> },
  { id: 'advanced', label: zh.tabs.advanced, icon: <Wrench size={15} /> }
]

function PaperSwatchIcon({ paper }: { paper: (typeof ART_PAPER_PRESETS)[number] }) {
  return (
    <svg viewBox="0 0 44 26" aria-hidden="true" className="paperSwatchSvg">
      <rect x="0.5" y="0.5" width="43" height="25" rx="1" fill={paper.baseHex} stroke="rgba(255,255,255,0.12)" />
      {paper.id === 'linen' && (
        <g stroke={paper.swatchAccent} strokeWidth="0.6" opacity="0.55">
          <path d="M2 6h40M2 12h40M2 18h40M2 22h40" />
          <path d="M8 2v22M17 2v22M26 2v22M35 2v22" />
        </g>
      )}
      {paper.id === 'postcard' && (
        <g stroke={paper.mutedHex} fill="none" opacity="0.55">
          <line x1="22" y1="4" x2="22" y2="22" strokeWidth="0.7" />
          <rect x="31" y="4" width="8" height="9" strokeWidth="0.7" strokeDasharray="1.5 1" />
          <path d="M5 17h12M5 20h9" strokeWidth="0.6" />
        </g>
      )}
      {paper.id === 'album' && (
        <g>
          <defs>
            <linearGradient id="alb-spine" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={paper.inkHex} stopOpacity="0.22" />
              <stop offset="100%" stopColor={paper.inkHex} stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect x="1" y="1" width="9" height="24" fill="url(#alb-spine)" />
          <rect x="6" y="4" width="33" height="18" fill="none" stroke={paper.swatchAccent} strokeWidth="0.7" opacity="0.7" />
        </g>
      )}
      {paper.id === 'cotton' && (
        <g fill="none">
          <rect x="5" y="4" width="34" height="18" stroke="rgba(35,38,43,0.22)" strokeWidth="0.8" />
          <path d="M6 21.5H38.5V5" stroke="#FFFFFF" strokeWidth="0.7" opacity="0.8" />
        </g>
      )}
      {paper.id === 'xuan' && (
        <g>
          <path
            d="M4 9c7-2 11 2 18 0s10-2 17 1M6 17c8 2 14-3 21 0s7 1 11-1"
            fill="none"
            stroke={paper.mutedHex}
            strokeWidth="0.55"
            opacity="0.48"
          />
          <rect x="34" y="18" width="4.5" height="4.5" fill={paper.swatchAccent} opacity="0.88" />
        </g>
      )}
    </svg>
  )
}

function AbstractStyleIcon({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 44 26" aria-hidden="true" className="abstractStyleSvg">
      <rect x="0.5" y="0.5" width="43" height="25" rx="1" fill="#181715" stroke="#2D2B27" />
      {id === 'woodblock' && (
        <g>
          <polygon points="5,21 5,11 16,6 24,12 24,21" fill="#46433E" />
          <polygon points="15,21 20,10 31,5 39,13 39,21" fill="#8C8375" opacity="0.88" />
          <polygon points="8,21 15,15 28,15 36,21" fill="#C9A97D" opacity="0.88" />
          <path d="M5 11L16 6L24 12M20 10L31 5L39 13" stroke="#EDE9E0" strokeWidth="0.8" fill="none" />
        </g>
      )}
      {id === 'swiss' && (
        <g>
          <rect x="6" y="4" width="13" height="10" fill="#B5AFA4" />
          <polygon points="21,4 38,4 38,14 25,14" fill="#5D5952" />
          <polygon points="6,16 19,16 19,22 6,22" fill="#46433E" />
          <polygon points="21,16 38,16 38,22 28,22" fill="#C9A97D" opacity="0.9" />
          <path d="M4 15h36M20 2v22" stroke="#7A756D" strokeWidth="0.6" />
        </g>
      )}
      {id === 'topo' && (
        <g fill="none">
          <path d="M4 21 Q14 14 22 17 T40 13" stroke="#5D5952" strokeWidth="0.7" />
          <path d="M4 17 Q13 10 23 13 T40 9" stroke="#9A948A" strokeWidth="0.8" />
          <path d="M5 13 Q14 5 24 9 T39 6" stroke="#C9A97D" strokeWidth="1.05" />
          <path d="M12 22 Q20 17 28 20 T39 18" stroke="#746F67" strokeWidth="0.65" />
          <path d="M5 23h8M5 21.5v1.5M9 21.5v1.5M13 21.5v1.5" stroke="#928E85" strokeWidth="0.6" />
        </g>
      )}
      {id === 'mineral' && (
        <g>
          <polygon
            points="6,18 11,8 22,7 26,15 16,20"
            fill="#6E6A63"
            fillOpacity="0.45"
            stroke="#A8A195"
            strokeWidth="0.85"
          />
          <polygon
            points="18,19 24,10 36,11 38,19 27,21"
            fill="#C9A97D"
            fillOpacity="0.34"
            stroke="#EDE9E0"
            strokeWidth="0.85"
          />
        </g>
      )}
    </svg>
  )
}

function Block({
  name,
  children,
  open = true,
  highlight = false,
  onToggle
}: {
  name: string
  children: React.ReactNode
  open?: boolean
  highlight?: boolean
  onToggle?: (open: boolean) => void
}) {
  return (
    <details
      data-section={name}
      className={highlight ? 'highlight' : ''}
      open={open || highlight}
      onToggle={onToggle ? e => onToggle(e.currentTarget.open) : undefined}
    >
      <summary>
        {name}
        <ChevronDown />
      </summary>
      <section>{children}</section>
    </details>
  )
}

export function InspectorPanel() {
  const s = usePlanStore()
  const job = active(s)
  const p = usePreviewStore()
  const [tweakOpen, setTweakOpen] = useState(false)
  const [assetOpen, setAssetOpen] = useState(false)
  const [dropActive, setDropActive] = useState(false)
  useEffect(() => {
    setAssetOpen(false)
  }, [job?.id])

  const global = p.scopeGlobal || !job
  const local = global ? s.options : job!
  const o = global ? { ...s.caps?.schema.defaults, ...s.options } : effective(s)
  const choices = s.caps?.schema.choices || {}
  const ranges = s.caps?.schema.ranges || {}
  const rangeOf = (k: string, fb: [number, number]): [number, number] => ranges[k] || fb

  const spread = !!job && job.sources.length > 1
  const multiDeliver = Array.isArray(o.deliverProfiles) && o.deliverProfiles.length > 0
  const source = job?.sources[0]
  const entry = source && mapEntry(s, source)
  const panels = useRef<HTMLDivElement>(null)
  const dates = useRef(new Map<string, string>())
  const dateKey = global ? 'global' : job?.id || ''
  const hidden = o.artDate === ''
  const actual = effective(s)
  const change = (values: Options) => actions.change(values, global)
  const scene: MountScene | undefined = actual.rawBorder
    ? 'raw'
    : actual.style === 'cinema_gate'
      ? 'gate'
      : undefined
  const tab = p.inspectorTab

  function selectTab(nextTab: InspectorTab) {
    if (nextTab === 'mount') {
      const nextProfile: Profile = p.activeProfile === 'video' ? 'video' : 'master'
      if (!multiDeliver && o.profile !== nextProfile) {
        actions.change({ profile: nextProfile }, global)
      }
      preview({
        inspectorTab: 'mount',
        activeProfile: nextProfile,
        viewMode: 'preview',
        letterbox: false
      })
      return
    }
    if (nextTab === 'oil' || nextTab === 'abstract') {
      if (spread) {
        preview({ inspectorTab: nextTab })
        return
      }
      const targetProfile: Profile = nextTab === 'oil' ? 'art' : 'abstract'
      if (!multiDeliver && o.profile !== targetProfile) {
        actions.change({ profile: targetProfile }, global)
      }
      preview({
        inspectorTab: nextTab,
        activeProfile: targetProfile,
        viewMode: 'preview',
        letterbox: false
      })
      return
    }
    preview({ inspectorTab: nextTab })
  }

  function applyScene(id: MountScene) {
    const config: Options = { ...scenarios[id] } as Options
    if (
      !spread &&
      job &&
      id !== 'raw' &&
      (s.photos[job.sources[0]].rawBorder || actual.preset === 'flash_montage')
    ) {
      config.preset = 'gallery_card'
    }
    change(config)
  }

  function seg(k: string) {
    const allowed = choices[k] || fallbackChoices[k] || []
    return (
      <SegmentedBar
        key={k}
        fieldKey={k}
        label={fieldLabel(k)}
        value={String(o[k] ?? allowed[0] ?? '')}
        options={allowed.map(x => ({
          value: x,
          label: segLabel(k, x),
          disabled: k === 'profile' && (x === 'art' || x === 'abstract') && spread && !global
        }))}
        isOverridden={Object.hasOwn(local, k)}
        onChange={v => change({ [k]: v })}
        onReset={() => change({ [k]: undefined })}
      />
    )
  }

  function field(k: string, id = 'f-' + k) {
    const v = o[k]
    const allowed = choices[k]
    const override = Object.hasOwn(local, k)
    const write = (value: unknown) => change({ [k]: value })
    const name = fieldLabel(k)
    const unset = (
      <button
        type="button"
        title={zh.override}
        className={'inherit ' + (override ? 'set' : '')}
        disabled={!override}
        onClick={() => write(undefined)}
      >
        <RotateCcw size={11} />
      </button>
    )
    return (
      <div key={k} className={'field ' + (bool.has(k) ? 'toggle' : '')} data-field={k}>
        <label htmlFor={id}>{name}</label>
        {allowed ? (
          <select id={id} value={String(v)} onChange={e => write(e.target.value)}>
            {allowed
              .filter(
                x => k !== 'preset' || (spread && !global ? x === 'spread_pair' : x !== 'spread_pair')
              )
              .map(x => (
                <option key={x} value={x}>
                  {valueLabel(x)}
                </option>
              ))}
          </select>
        ) : bool.has(k) ? (
          <input
            type="checkbox"
            role="switch"
            id={id}
            checked={!!v}
            onChange={e => write(e.target.checked)}
          />
        ) : k === 'artNotes' ? (
          <textarea
            id={id}
            rows={3}
            value={String(v ?? '')}
            onChange={e => write(e.target.value)}
          />
        ) : (
          <input
            disabled={k === 'artDate' && hidden}
            type={num.has(k) ? 'number' : 'text'}
            id={id}
            min={k === 'frameStart' ? 0 : 0.001}
            step="any"
            value={String(v ?? '')}
            placeholder={
              k === 'artDate'
                ? hidden
                  ? zh.values.none
                  : zh.autoDate
                : k === 'frameNo' || k === 'tag'
                  ? zh.frameAuto
                  : k === 'workTitle' && entry
                    ? entry.workTitle
                    : zh.defaultValue
            }
            onChange={e => {
              const value = e.target.value
              write(num.has(k) ? (value === '' ? undefined : Number(value)) : cleanField(k, value))
            }}
          />
        )}
        {unset}
      </div>
    )
  }

  function dateFields() {
    return (
      <>
        {field('artDate')}
        <label className="hideDate">
          {zh.hideDate}
          <input
            id="hideDate"
            type="checkbox"
            role="switch"
            checked={hidden}
            onChange={e => {
              if (e.target.checked) {
                if (o.artDate) dates.current.set(dateKey, o.artDate)
                else dates.current.delete(dateKey)
                change({ artDate: '' })
              } else {
                change({ artDate: dates.current.get(dateKey) })
              }
            }}
          />
        </label>
      </>
    )
  }

  function insert(variable: string) {
    const el = document.getElementById('f-caption') as HTMLInputElement | null
    if (!el) return
    const a = el.selectionStart ?? el.value.length
    const b = el.selectionEnd ?? a
    change({ caption: el.value.slice(0, a) + variable + el.value.slice(b) })
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(a + variable.length, a + variable.length)
    })
  }

  const bindDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDropActive(false)
    const files = await api.drop([...e.dataTransfer.files], true)
    if (files.length !== 1) throw Error(zh.badAsset)
    await actions.bind(files[0])
  }

  const recipe = resolveArtRecipe(o)
  const baseRecipe = ART_STYLE_LEVELS[recipe.style - 1] || ART_STYLE_LEVELS[2]
  const activePaper = ART_PAPER_PRESETS.find(item => item.id === recipe.paper) || ART_PAPER_PRESETS[0]
  const anyArtOverride =
    recipe.overrides.artBrushScale ||
    recipe.overrides.artAbstraction ||
    recipe.overrides.artImpasto ||
    recipe.overrides.artChroma
  const hasLocalArtTweaks = (
    ['artBrushScale', 'artAbstraction', 'artImpasto', 'artChroma'] as const
  ).some(k => Object.hasOwn(local, k))

  const abstractRecipe = resolveAbstractRecipe(o)
  const activeAbstractPaper =
    ABSTRACT_PAPERS.find(item => item.id === abstractRecipe.paper) || ABSTRACT_PAPERS[0]

  const deliverList = deliveryProfiles(o)
  const deliverSet = new Set(deliverList)
  const selectedDeliver = Array.isArray(o.deliverProfiles) ? o.deliverProfiles : []

  function toggleDeliverProfile(k: DeliverProfile) {
    const nextSet = new Set<DeliverProfile>(selectedDeliver)
    if (nextSet.has(k)) {
      if (nextSet.size <= 1) return
      nextSet.delete(k)
    } else {
      nextSet.add(k)
    }
    const next = DELIVER_PROFILE_ORDER.filter(x =>
      nextSet.has(x as DeliverProfile)
    ) as DeliverProfile[]
    change({ deliverProfiles: next })
  }

  const rBrush = rangeOf('artBrushScale', [0.5, 2.0])
  const rAbs = rangeOf('artAbstraction', [0, 100])
  const rImp = rangeOf('artImpasto', [0, 100])
  const rChr = rangeOf('artChroma', [0, 100])
  const rVScale = rangeOf('videoScale', [0.5, 3.0])
  const rQual = rangeOf('quality', [1, 100])
  const rWide = rangeOf('wideThreshold', [1.3, 3.5])
  const rTall = rangeOf('tallThreshold', [0.3, 0.9])
  const rMaxUp = rangeOf('maxVideoUpscale', [1.0, 4.0])
  const rConc = rangeOf('concurrency', [1, 12])

  return (
    <aside className="inspector">
      <h2>
        <SlidersHorizontal />
        {zh.inspector}
        <button
          type="button"
          className="ml-auto"
          title={global ? zh.resetGlobal : zh.resetLocal}
          onClick={() => actions.reset(global)}
        >
          <RotateCcw />
          {zh.reset}
        </button>
      </h2>

      <div className="scopeBar">
        <nav className="seg filters">
          <button
            type="button"
            aria-pressed={global}
            onClick={() => preview({ scopeGlobal: true })}
          >
            {zh.global}
          </button>
          <button
            type="button"
            disabled={!job}
            aria-pressed={!global}
            onClick={() => preview({ scopeGlobal: false })}
          >
            {zh.local}
          </button>
        </nav>
      </div>

      <nav className="toolTabs" role="tablist" aria-label={zh.inspector}>
        {toolTabs.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            data-tool-tab={t.id}
            onClick={() => selectTab(t.id)}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      <div className="panels flex-1 overflow-auto" key={job?.id} ref={panels}>
        {tab === 'mount' && (
          <div className="tabPane" data-tab-pane="mount">
            <div className="paneBlock">
              <div className="paneLabel">{zh.sceneBar}</div>
              <nav className="scenes" aria-label={zh.sceneBar}>
                {mountScenes.map(id => (
                  <button
                    key={id}
                    type="button"
                    data-scene={id}
                    aria-pressed={scene === id}
                    onClick={() => applyScene(id)}
                  >
                    {zh.scenes[id]}
                  </button>
                ))}
              </nav>
            </div>

            {spread && job && (
              <Block name={zh.sequence} highlight>
                <div className="members">
                  {job.sources.map((src, i) => (
                    <div
                      key={i}
                      draggable
                      data-testid="member"
                      onDragStart={e => e.dataTransfer.setData('application/x-filmframe', String(i))}
                      onDragOver={e => e.preventDefault()}
                      onDrop={e => {
                        e.stopPropagation()
                        e.preventDefault()
                        const from = e.dataTransfer.getData('application/x-filmframe')
                        if (from !== '') actions.reorder(Number(from), i)
                      }}
                    >
                      <GripVertical />
                      <img src={s.photos[src].thumb} draggable={false} />
                      <span className="truncate flex-1">{basename(src)}</span>
                      <button
                        type="button"
                        disabled={!i}
                        onClick={() => actions.reorder(i, i - 1)}
                      >
                        <ArrowLeft />
                      </button>
                      <button
                        type="button"
                        disabled={i === job.sources.length - 1}
                        onClick={() => actions.reorder(i, i + 1)}
                      >
                        <ArrowRight />
                      </button>
                    </div>
                  ))}
                </div>
                {field('progressive')}
              </Block>
            )}

            <Block name={zh.mount} open>
              <div className="styles">
                {styleIds.map(k => (
                  <button
                    type="button"
                    data-style={k}
                    key={k}
                    aria-pressed={o.style === k}
                    onClick={() => change({ style: k })}
                  >
                    <svg viewBox="0 0 48 34" aria-hidden="true">
                      <rect
                        x="1"
                        y="1"
                        width="46"
                        height="32"
                        fill={
                          k === 'floating_mat'
                            ? '#BFBAB2'
                            : k === 'minimal'
                              ? '#383838'
                              : k === 'museum_mat'
                                ? '#6E6E6E'
                                : '#181818'
                        }
                      />
                      <rect
                        x="5"
                        y="4"
                        width="38"
                        height="23"
                        fill="none"
                        stroke={k === 'museum_mat' ? '#D4D4D4' : 'transparent'}
                        strokeWidth="3"
                      />
                      <path d="M7 6H41V24H7Z" fill="#707070" />
                      <path d="M7 21L19 10L27 19L32 14L41 21V24H7Z" fill="#424242" />
                      {k === 'cinema_gate' && (
                        <path d="M7 28h7m19 0h8" stroke="#8C8C8C" strokeWidth="2" />
                      )}
                      {k === 'editorial_frame' && (
                        <path d="M7 28h18m5 0h11" stroke="#B0B0B0" />
                      )}
                    </svg>
                    {valueLabel(k)}
                  </button>
                ))}
              </div>
              {seg('theme')}
              {o.style !== 'minimal' && (
                <p className="hint">
                  {zh.themeNote}
                  <button type="button" className="link" onClick={() => change({ style: 'minimal' })}>
                    {zh.minimal}
                  </button>
                </p>
              )}
              {seg('bg')}
              {o.bg === 'blur' && o.style === 'museum_mat' && (
                <p className="hint">{zh.museumNote}</p>
              )}
              {field('rawBorder')}
              {field('transparentOuter')}
              {!!o.transparentOuter && o.preset !== 'native_frame' && (
                <p className="hint">{zh.transparentNote}</p>
              )}
            </Block>

            <Block name={zh.editorialInfoBlock} open={false}>
              {field('workTitle', 'f-workTitle')}
              {field('caption')}
              <nav className="variables" aria-label={zh.variables}>
                {['camera', 'lens', 'location', 'date', 'exif', 'filmStock'].map(k => (
                  <button
                    type="button"
                    key={k}
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => insert('{' + k + '}')}
                  >
                    {'{' + k + '}'}
                  </button>
                ))}
              </nav>
              {field('frameNo')}
              {global && field('frameStart')}
              {field('tag')}
              {seg('showMeta')}
              {field('withExif')}
              {field('filmStock')}
              {field('filmCameraLabel')}
              {seg('logoTone')}
              <Logos options={o} change={change} />
            </Block>
          </div>
        )}

        {tab === 'oil' && (
          <div className="tabPane oilPane" data-tab-pane="oil">
            {spread ? (
              <div className="singleOnlyHint" role="status">
                {zh.singleOnlyHint}
              </div>
            ) : (
              <>
                <div className="paneBlock">
                  <div className="paneHead">
                    <span className="paneLabel">{zh.artPaperBlock}</span>
                    <span className="paneMeta">{activePaper.label}</span>
                    <button
                      type="button"
                      title={zh.override}
                      className={'inherit ' + (Object.hasOwn(local, 'artPaper') ? 'set' : '')}
                      disabled={!Object.hasOwn(local, 'artPaper')}
                      onClick={() => change({ artPaper: undefined })}
                    >
                      <RotateCcw size={11} />
                    </button>
                  </div>
                  <div className="paperSwatches" role="group" aria-label={zh.artPaperBlock}>
                    {ART_PAPER_PRESETS.map(paper => (
                      <button
                        key={paper.id}
                        type="button"
                        data-art-paper={paper.id}
                        aria-pressed={recipe.paper === paper.id}
                        title={`${paper.label} · ${paper.hint}`}
                        onClick={() => change({ artPaper: paper.id })}
                      >
                        <PaperSwatchIcon paper={paper} />
                        <span>{paper.shortLabel}</span>
                      </button>
                    ))}
                  </div>
                  <div className="mt-2">{seg('artDecor')}</div>
                </div>

                <div className="oilSteppedStack">
                  <SteppedIntensitySlider
                    fieldKey="artStyle"
                    label={fieldLabel('artStyle')}
                    value={recipe.style}
                    defaultValue={3}
                    options={ART_STYLE_LEVELS}
                    anchors={zh.styleAnchors}
                    isOverridden={Object.hasOwn(local, 'artStyle')}
                    canReset={Object.hasOwn(local, 'artStyle')}
                    onChange={v => change({ artStyle: v })}
                    onReset={() => change({ artStyle: undefined })}
                  />

                  <SteppedIntensitySlider
                    fieldKey="artExtend"
                    label={fieldLabel('artExtend')}
                    value={recipe.extend}
                    defaultValue={2}
                    options={ART_EXTEND_LEVELS}
                    anchors={zh.extendAnchors}
                    isOverridden={Object.hasOwn(local, 'artExtend')}
                    canReset={Object.hasOwn(local, 'artExtend')}
                    onChange={v => change({ artExtend: v })}
                    onReset={() => change({ artExtend: undefined })}
                  />
                </div>

                <details
                  className="tweakBlock"
                  data-section={zh.brushTweak}
                  open={tweakOpen}
                  onToggle={e => setTweakOpen(e.currentTarget.open)}
                >
                  <summary>
                    <span className="tweakTitle">
                      <ChevronDown />
                      {zh.brushTweak}
                    </span>
                    <span className="tweakActions">
                      <span className={'tweakBadge ' + (anyArtOverride ? 'custom' : '')}>
                        {anyArtOverride ? zh.tweakCustom : zh.tweakLinked}
                      </span>
                      <button
                        type="button"
                        className={'inherit ' + (hasLocalArtTweaks ? 'set' : '')}
                        disabled={!hasLocalArtTweaks}
                        title={zh.resetTweaks}
                        aria-label={zh.resetTweaks}
                        onClick={e => {
                          e.preventDefault()
                          e.stopPropagation()
                          change({
                            artBrushScale: undefined,
                            artAbstraction: undefined,
                            artImpasto: undefined,
                            artChroma: undefined
                          })
                        }}
                      >
                        <RotateCcw size={11} />
                      </button>
                    </span>
                  </summary>
                  <section className="sliderGroup">
                    <DarkroomSlider
                      fieldKey="artBrushScale"
                      label={fieldLabel('artBrushScale')}
                      value={recipe.brushScale}
                      defaultValue={baseRecipe.brushScale}
                      min={rBrush[0]}
                      max={rBrush[1]}
                      step={0.05}
                      precision={2}
                      unit="×"
                      isLinked={!recipe.overrides.artBrushScale}
                      isOverridden={recipe.overrides.artBrushScale}
                      canReset={Object.hasOwn(local, 'artBrushScale')}
                      onChange={v => change({ artBrushScale: v })}
                      onReset={() => change({ artBrushScale: undefined })}
                    />
                    <DarkroomSlider
                      fieldKey="artAbstraction"
                      label={fieldLabel('artAbstraction')}
                      value={recipe.abstraction}
                      defaultValue={baseRecipe.abstraction}
                      min={rAbs[0]}
                      max={rAbs[1]}
                      step={1}
                      precision={0}
                      isLinked={!recipe.overrides.artAbstraction}
                      isOverridden={recipe.overrides.artAbstraction}
                      canReset={Object.hasOwn(local, 'artAbstraction')}
                      onChange={v => change({ artAbstraction: v })}
                      onReset={() => change({ artAbstraction: undefined })}
                    />
                    <DarkroomSlider
                      fieldKey="artImpasto"
                      label={fieldLabel('artImpasto')}
                      value={recipe.impasto}
                      defaultValue={baseRecipe.impasto}
                      min={rImp[0]}
                      max={rImp[1]}
                      step={1}
                      precision={0}
                      isLinked={!recipe.overrides.artImpasto}
                      isOverridden={recipe.overrides.artImpasto}
                      canReset={Object.hasOwn(local, 'artImpasto')}
                      onChange={v => change({ artImpasto: v })}
                      onReset={() => change({ artImpasto: undefined })}
                    />
                    <DarkroomSlider
                      fieldKey="artChroma"
                      label={fieldLabel('artChroma')}
                      value={recipe.chroma}
                      defaultValue={baseRecipe.chroma}
                      min={rChr[0]}
                      max={rChr[1]}
                      step={1}
                      precision={0}
                      isLinked={!recipe.overrides.artChroma}
                      isOverridden={recipe.overrides.artChroma}
                      canReset={Object.hasOwn(local, 'artChroma')}
                      onChange={v => change({ artChroma: v })}
                      onReset={() => change({ artChroma: undefined })}
                    />
                  </section>
                </details>

                <Block name={zh.oilNotesBlock} open>
                  {field('workTitle')}
                  {field('artNotes')}
                  {field('artLocation')}
                  {dateFields()}
                </Block>

                <Block name={zh.oilCanvasBlock} open={p.viewMode === 'annotate'}>
                  {seg('artEdge')}
                  {field('artColorLabels')}
                  {job && (
                    <>
                      <PaletteCard />
                      <GuideList />
                    </>
                  )}
                </Block>
              </>
            )}
          </div>
        )}

        {tab === 'abstract' && (
          <div className="tabPane" data-tab-pane="abstract">
            {spread ? (
              <div className="singleOnlyHint" role="status">
                {zh.singleOnlyHint}
              </div>
            ) : (
              <>
                <div className="paneBlock">
                  <div className="paneHead">
                    <span className="paneLabel">{zh.abstractStyleBlock}</span>
                    <button
                      type="button"
                      title={zh.override}
                      className={'inherit ' + (Object.hasOwn(local, 'abstractStyle') ? 'set' : '')}
                      disabled={!Object.hasOwn(local, 'abstractStyle')}
                      onClick={() => change({ abstractStyle: undefined })}
                    >
                      <RotateCcw size={11} />
                    </button>
                  </div>
                  <div className="abstractStyles" role="group" aria-label={zh.abstractStyleBlock}>
                    {ABSTRACT_STYLES.map(st => (
                      <button
                        key={st.id}
                        type="button"
                        data-abstract-style={st.id}
                        aria-pressed={abstractRecipe.style === st.id}
                        title={`${st.label} · ${st.hint}`}
                        onClick={() => change({ abstractStyle: st.id })}
                      >
                        <AbstractStyleIcon id={st.id} />
                        <span>{st.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="oilSteppedStack">
                  <SteppedIntensitySlider
                    fieldKey="abstractFidelity"
                    label={fieldLabel('abstractFidelity')}
                    value={abstractRecipe.fidelity}
                    defaultValue={3}
                    options={ABSTRACT_FIDELITY_LEVELS}
                    anchors={zh.abstractFidelityAnchors}
                    isOverridden={Object.hasOwn(local, 'abstractFidelity')}
                    canReset={Object.hasOwn(local, 'abstractFidelity')}
                    onChange={v => change({ abstractFidelity: v })}
                    onReset={() => change({ abstractFidelity: undefined })}
                  />
                  <SteppedIntensitySlider
                    fieldKey="abstractDensity"
                    label={fieldLabel('abstractDensity')}
                    value={abstractRecipe.density}
                    defaultValue={3}
                    options={ABSTRACT_DENSITY_LEVELS}
                    anchors={zh.abstractDensityAnchors}
                    isOverridden={Object.hasOwn(local, 'abstractDensity')}
                    canReset={Object.hasOwn(local, 'abstractDensity')}
                    onChange={v => change({ abstractDensity: v })}
                    onReset={() => change({ abstractDensity: undefined })}
                  />
                </div>

                <Block name={zh.abstractLayoutBlock} open>
                  {seg('abstractLayout')}
                  {seg('abstractPalette')}
                  <div className="paneHead mt-1">
                    <span className="paneLabel">{zh.abstractPaperBlock}</span>
                    <span className="paneMeta">{activeAbstractPaper.label}</span>
                    <button
                      type="button"
                      title={zh.override}
                      className={'inherit ' + (Object.hasOwn(local, 'abstractPaper') ? 'set' : '')}
                      disabled={!Object.hasOwn(local, 'abstractPaper')}
                      onClick={() => change({ abstractPaper: undefined })}
                    >
                      <RotateCcw size={11} />
                    </button>
                  </div>
                  <div className="abstractPapers" role="group" aria-label={zh.abstractPaperBlock}>
                    {ABSTRACT_PAPERS.map(paper => (
                      <button
                        key={paper.id}
                        type="button"
                        data-abstract-paper={paper.id}
                        aria-pressed={abstractRecipe.paper === paper.id}
                        title={paper.hint}
                        onClick={() => change({ abstractPaper: paper.id })}
                      >
                        <span
                          className="paperChip"
                          style={{
                            background: paper.baseHex,
                            borderColor: paper.ruleHex
                          }}
                        />
                        <span>{paper.shortLabel}</span>
                      </button>
                    ))}
                  </div>
                </Block>

                <Block name={zh.abstractInfoBlock} open>
                  {field('workTitle', 'f-workTitle')}
                  {field('abstractShowPalette')}
                </Block>

                <Block
                  name={zh.abstractAssetBlock}
                  open={assetOpen || !!(o.editorialGear || (entry && entry.abstract?.image))}
                  onToggle={setAssetOpen}
                >
                  {field('editorialGear')}
                  {job && <GearPanel />}

                  {job && (
                    <div
                      className={'overrideRow ' + (dropActive ? 'dragOver' : '')}
                      onDrop={e => bindDrop(e).catch(handleError)}
                      onDragOver={e => {
                        e.preventDefault()
                        setDropActive(true)
                      }}
                      onDragLeave={() => setDropActive(false)}
                    >
                      <div className="overrideHead">
                        <span>{zh.abstractOverrideTitle}</span>
                        <button
                          type="button"
                          className="outlineBtn"
                          onClick={run(async () => {
                            const f = await api.pickAbstractImage()
                            if (f) await actions.bind(f)
                          })}
                        >
                          <ImagePlus />
                          {zh.chooseAbstractAsset}
                        </button>
                      </div>
                      <AbstractStatus />
                    </div>
                  )}

                  <div className="flex justify-between gap-2 mt-2">
                    <button
                      type="button"
                      className="outlineBtn flex-1"
                      onClick={run(actions.loadMap)}
                    >
                      <FileInput />
                      {zh.loadMap}
                    </button>
                    <button
                      type="button"
                      disabled={!s.editorialMap}
                      className="outlineBtn flex-1"
                      onClick={run(actions.saveMap)}
                    >
                      <Save />
                      {zh.saveMap}
                    </button>
                  </div>
                </Block>
              </>
            )}
          </div>
        )}

        {tab === 'delivery' && (
          <div className="tabPane" data-tab-pane="delivery">
            <Block name={zh.delivery} open>
              <div className="field fieldSeg" data-field="deliveryMode">
                <label id="lbl-deliveryMode">{zh.deliveryMode}</label>
                <nav
                  className="seg segBar"
                  id="f-deliveryMode"
                  role="group"
                  aria-labelledby="lbl-deliveryMode"
                >
                  <button
                    type="button"
                    data-seg-value="follow"
                    aria-pressed={!multiDeliver}
                    onClick={() => {
                      const nextProfile: Profile =
                        spread && (p.activeProfile === 'art' || p.activeProfile === 'abstract')
                          ? 'video'
                          : p.activeProfile
                      change({ deliverProfiles: undefined, profile: nextProfile })
                    }}
                  >
                    {zh.deliveryFollow}
                  </button>
                  <button
                    type="button"
                    data-seg-value="multi"
                    aria-pressed={multiDeliver}
                    onClick={() => {
                      const seed = deliverList.filter(
                        k => !(spread && !global && (k === 'art' || k === 'abstract'))
                      )
                      change({
                        deliverProfiles: (seed.length ? seed : ['master']) as DeliverProfile[]
                      })
                    }}
                  >
                    {zh.deliveryMulti}
                  </button>
                </nav>
                <button
                  type="button"
                  title={zh.override}
                  className={'inherit ' + (Object.hasOwn(local, 'deliverProfiles') ? 'set' : '')}
                  disabled={!Object.hasOwn(local, 'deliverProfiles')}
                  onClick={() => change({ deliverProfiles: undefined })}
                >
                  <RotateCcw size={11} />
                </button>
              </div>

              {multiDeliver ? (
                <div className="deliverBlock">
                  <div className="deliverGrid" role="group" aria-label={fieldLabel('deliverProfiles')}>
                    {(DELIVER_PROFILE_ORDER as DeliverProfile[]).map(k => {
                      const checked = selectedDeliver.includes(k)
                      const isSingleOnly = (k === 'art' || k === 'abstract') && spread && !global
                      return (
                        <button
                          key={k}
                          type="button"
                          data-deliver-profile={k}
                          aria-pressed={checked}
                          disabled={isSingleOnly}
                          title={checked && selectedDeliver.length <= 1 ? zh.deliveryMinOne : undefined}
                          onClick={() => toggleDeliverProfile(k)}
                        >
                          <span className="deliverCheck" aria-hidden="true">
                            {checked && <Check size={10} strokeWidth={2.5} />}
                          </span>
                          <span>{valueLabel(k)}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : (
                seg('profile')
              )}

              {field('preset')}

              {deliverSet.has('video') && (
                <>
                  {field('videoBase')}
                  <DarkroomSlider
                    fieldKey="videoScale"
                    label={fieldLabel('videoScale')}
                    value={Number(o.videoScale ?? 1.5)}
                    defaultValue={1.5}
                    min={rVScale[0]}
                    max={rVScale[1]}
                    step={0.1}
                    precision={1}
                    unit="×"
                    isOverridden={Object.hasOwn(local, 'videoScale')}
                    canReset={Object.hasOwn(local, 'videoScale')}
                    onChange={v => change({ videoScale: v })}
                    onReset={() => change({ videoScale: undefined })}
                  />
                </>
              )}
              {deliverSet.has('master') && (
                <>
                  {seg('masterCanvas')}
                  {field('masterMaxEdge')}
                </>
              )}
              <DarkroomSlider
                fieldKey="quality"
                label={fieldLabel('quality')}
                value={o.quality !== undefined ? Number(o.quality) : 95}
                defaultValue={95}
                min={Math.max(50, rQual[0])}
                max={rQual[1]}
                inputMin={rQual[0]}
                inputMax={rQual[1]}
                step={1}
                precision={0}
                isOverridden={Object.hasOwn(local, 'quality')}
                canReset={Object.hasOwn(local, 'quality')}
                onChange={v => change({ quality: v })}
                onReset={() => change({ quality: undefined })}
              />
              {field('preserveIcc')}
            </Block>
          </div>
        )}

        {tab === 'advanced' && (
          <div className="tabPane" data-tab-pane="advanced">
            <Block name={zh.more} open>
              <ResourceDir options={o} change={change} name="fontDir" />
              {global && (
                <div className="sliderGroup">
                  <DarkroomSlider
                    fieldKey="concurrency"
                    label={fieldLabel('concurrency')}
                    value={Number(o.concurrency ?? 4)}
                    defaultValue={4}
                    min={rConc[0]}
                    max={rConc[1]}
                    step={1}
                    precision={0}
                    isOverridden={Object.hasOwn(local, 'concurrency')}
                    canReset={Object.hasOwn(local, 'concurrency')}
                    onChange={v => change({ concurrency: v })}
                    onReset={() => change({ concurrency: undefined })}
                  />
                </div>
              )}
              {field('force')}
              {global && (
                <div className="field toggle">
                  <label htmlFor="overlays">{fieldLabel('overlays')}</label>
                  <input
                    type="checkbox"
                    role="switch"
                    id="overlays"
                    checked={!!s.extra.overlays}
                    onChange={e => actions.overlays(e.target.checked)}
                  />
                </div>
              )}
              <FontStatus open={!!o.fontDir} />
            </Block>

            <Block name={zh.videoThresholdsBlock} open={false}>
              <div className="sliderGroup">
                <DarkroomSlider
                  fieldKey="wideThreshold"
                  label={fieldLabel('wideThreshold')}
                  value={Number(o.wideThreshold ?? 2.0)}
                  defaultValue={2.0}
                  min={rWide[0]}
                  max={rWide[1]}
                  step={0.05}
                  precision={2}
                  isOverridden={Object.hasOwn(local, 'wideThreshold')}
                  canReset={Object.hasOwn(local, 'wideThreshold')}
                  onChange={v => change({ wideThreshold: v })}
                  onReset={() => change({ wideThreshold: undefined })}
                />
                <DarkroomSlider
                  fieldKey="tallThreshold"
                  label={fieldLabel('tallThreshold')}
                  value={Number(o.tallThreshold ?? 0.5625)}
                  defaultValue={0.5625}
                  min={rTall[0]}
                  max={rTall[1]}
                  step={0.025}
                  precision={3}
                  isOverridden={Object.hasOwn(local, 'tallThreshold')}
                  canReset={Object.hasOwn(local, 'tallThreshold')}
                  onChange={v => change({ tallThreshold: v })}
                  onReset={() => change({ tallThreshold: undefined })}
                />
              </div>
              {field('wideAlsoLetterbox')}
              {field('tallAlsoLetterbox')}
              <div className="sliderGroup">
                <DarkroomSlider
                  fieldKey="maxVideoUpscale"
                  label={fieldLabel('maxVideoUpscale')}
                  value={Number(o.maxVideoUpscale ?? 1.5)}
                  defaultValue={1.5}
                  min={rMaxUp[0]}
                  max={rMaxUp[1]}
                  step={0.1}
                  precision={1}
                  unit="×"
                  isOverridden={Object.hasOwn(local, 'maxVideoUpscale')}
                  canReset={Object.hasOwn(local, 'maxVideoUpscale')}
                  onChange={v => change({ maxVideoUpscale: v })}
                  onReset={() => change({ maxVideoUpscale: undefined })}
                />
              </div>
              {field('videoMaxLongEdge')}
              {seg('flashFit')}
            </Block>
          </div>
        )}
      </div>
    </aside>
  )
}
