import {
  ART_STYLE_LEVELS,
  ART_EXTEND_LEVELS,
  resolveArtRecipe,
  scenarios,
  cleanField
} from '@filmframe/core/document'
import { AbstractStatus, GearPanel } from './GearPanel'
import { FontStatus, Logos, ResourceDir } from './Resources'
import { useRef, useState } from 'react'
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
  BookOpen,
  Layers,
  Wrench,
  Mountain
} from 'lucide-react'
import { actions, active, effective, mapEntry, run, usePlanStore } from '../store/planStore'
import { usePreviewStore, preview, type InspectorTab } from '../store/previewStore'
import { handleError } from '../store/queueStore'
import { zh, valueLabel, fieldLabel, basename } from '../i18n/zh-CN'
import { PaletteCard } from './PaletteCard'
import { GuideList } from './ArtAnnotationCanvas'
import { DarkroomSlider, SegmentedBar, SteppedIntensitySlider } from './Sliders'
import type { Options } from '../../../shared/types'

const api = window.filmframe
const num = new Set('frameStart videoMaxLongEdge'.split(' '))
const bool = new Set(
  'withExif preserveIcc rawBorder wideAlsoLetterbox tallAlsoLetterbox transparentOuter editorialGear progressive artColorLabels force selectedGallery'.split(
    ' '
  )
)
const styleIds = ['cinema_gate', 'floating_mat', 'museum_mat', 'editorial_frame', 'minimal']
const fallbackChoices: Record<string, string[]> = {
  profile: ['both', 'video', 'master', 'art'],
  theme: ['obsidian', 'chalk'],
  bg: ['solid', 'blur'],
  masterCanvas: ['auto', '16:9'],
  showMeta: ['auto', 'true', 'false'],
  logoTone: ['silver', 'dark', 'original'],
  flashFit: ['contain', 'cover'],
  artEdge: ['organic', 'vignette']
}

const toolTabs: Array<{ id: InspectorTab; label: string; icon: React.ReactNode }> = [
  { id: 'mount', label: zh.tabs.mount, icon: <Frame size={15} /> },
  { id: 'oil', label: zh.tabs.oil, icon: <Paintbrush size={15} /> },
  { id: 'editorial', label: zh.tabs.editorial, icon: <BookOpen size={15} /> },
  { id: 'delivery', label: zh.tabs.delivery, icon: <Layers size={15} /> },
  { id: 'advanced', label: zh.tabs.advanced, icon: <Wrench size={15} /> }
]

type Scene = keyof typeof scenarios

function Block({
  name,
  children,
  open = true,
  highlight = false
}: {
  name: string
  children: React.ReactNode
  open?: boolean
  highlight?: boolean
}) {
  return (
    <details data-section={name} className={highlight ? 'highlight' : ''} open={open || highlight}>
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
  const [scope, scopeSet] = useState(false)
  const [tweakOpen, setTweakOpen] = useState(false)

  const global = scope || !job
  const local = global ? s.options : job!
  const o = global ? { ...s.caps?.schema.defaults, ...s.options } : effective(s)
  const choices = s.caps?.schema.choices || {}
  const ranges = s.caps?.schema.ranges || {}
  const rangeOf = (k: string, fb: [number, number]): [number, number] => ranges[k] || fb

  const spread = !!job && job.sources.length > 1
  const art = p.activeProfile === 'art'
  const source = job?.sources[0]
  const entry = source && mapEntry(s, source)
  const panels = useRef<HTMLDivElement>(null)
  const dates = useRef(new Map<string, string>())
  const dateKey = global ? 'global' : job?.id || ''
  const hidden = o.artDate === ''
  const actual = effective(s)
  const chalk =
    actual.style === 'minimal' &&
    actual.theme === 'chalk' &&
    actual.bg === 'solid' &&
    !actual.rawBorder
  const change = (values: Options) => actions.change(values, global)
  const scene: Scene | undefined = art
    ? 'oil'
    : actual.rawBorder
      ? 'raw'
      : chalk
        ? 'album'
        : actual.style === 'cinema_gate'
          ? 'gate'
          : undefined
  const tab = p.inspectorTab

  function applyScene(id: Scene) {
    const config: Options = { ...scenarios[id] } as Options
    if (
      !spread &&
      job &&
      id !== 'oil' &&
      id !== 'raw' &&
      (s.photos[job.sources[0]].rawBorder || actual.preset === 'flash_montage')
    ) {
      config.preset = 'gallery_card'
    }
    change(config)
    const nextTab: InspectorTab = id === 'oil' ? 'oil' : id === 'album' ? 'editorial' : 'mount'
    if (job) {
      if (id === 'oil') preview({ activeProfile: 'art', viewMode: 'preview', inspectorTab: nextTab })
      else if (art) preview({ activeProfile: 'master', viewMode: 'preview', inspectorTab: nextTab })
      else preview({ inspectorTab: nextTab })
    } else {
      preview({ inspectorTab: nextTab })
    }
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
          label: valueLabel(x),
          disabled: k === 'profile' && x === 'art' && spread && !global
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
    const files = await api.drop([...e.dataTransfer.files], true)
    if (files.length !== 1) throw Error(zh.badAsset)
    await actions.bind(files[0])
  }

  const recipe = resolveArtRecipe(o)
  const baseRecipe = ART_STYLE_LEVELS[recipe.style - 1] || ART_STYLE_LEVELS[2]
  const anyArtOverride =
    recipe.overrides.artBrushScale ||
    recipe.overrides.artAbstraction ||
    recipe.overrides.artImpasto ||
    recipe.overrides.artChroma
  const hasLocalArtTweaks = (
    ['artBrushScale', 'artAbstraction', 'artImpasto', 'artChroma'] as const
  ).some(k => Object.hasOwn(local, k))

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
          <button type="button" aria-pressed={global} onClick={() => scopeSet(true)}>
            {zh.global}
          </button>
          <button
            type="button"
            disabled={!job}
            aria-pressed={!global}
            onClick={() => scopeSet(false)}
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
            onClick={() => preview({ inspectorTab: t.id })}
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
                {(Object.keys(scenarios) as Scene[]).map(id => (
                  <button
                    key={id}
                    type="button"
                    data-scene={id}
                    disabled={spread && id === 'oil'}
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
                <p>{zh.reorder}</p>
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
          </div>
        )}

        {tab === 'oil' && (
          <div className="tabPane oilPane" data-tab-pane="oil">
            {job && !spread && !art && (
              <div className="oilNotice">
                <span>{zh.nonOilPreviewHint}</span>
                <button
                  type="button"
                  className="link"
                  onClick={() => preview({ activeProfile: 'art', viewMode: 'preview' })}
                >
                  {zh.switchToOilPreview}
                </button>
              </div>
            )}

            {spread && <div className="oilNotice warn">{zh.oilSingleOnlyHint}</div>}

            <div className="oilSteppedStack">
              <SteppedIntensitySlider
                fieldKey="artStyle"
                label={fieldLabel('artStyle')}
                value={recipe.style}
                defaultValue={3}
                options={ART_STYLE_LEVELS}
                anchors={zh.styleAnchors}
                icon={<Paintbrush size={14} />}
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
                icon={<Mountain size={14} />}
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

            <Block name={zh.oilLayoutBlock} open>
              {seg('artEdge')}
              {field('artColorLabels')}
            </Block>

            <Block name={zh.oilNotesBlock} open>
              {field('workTitle')}
              {field('artNotes')}
              {field('artLocation')}
              {dateFields()}
              {job && !spread && (
                <>
                  <PaletteCard />
                  <GuideList />
                </>
              )}
            </Block>
          </div>
        )}

        {tab === 'editorial' && (
          <div className="tabPane" data-tab-pane="editorial">
            <Block name={zh.album} highlight={chalk} open>
              {field('workTitle', 'album-title')}
              <p className="hint">{zh.titleHint}</p>
              {!chalk && (
                <button
                  type="button"
                  className="outlineBtn w-full"
                  onClick={() => applyScene('album')}
                >
                  {zh.activate}
                </button>
              )}
              {job && !spread && (
                <div
                  className="asset"
                  onDrop={e => bindDrop(e).catch(handleError)}
                  onDragOver={e => e.preventDefault()}
                >
                  <p>{zh.mapHint}</p>
                  <button
                    type="button"
                    onClick={run(async () => {
                      const f = await api.pickAbstractImage()
                      if (f) await actions.bind(f)
                    })}
                  >
                    <ImagePlus />
                    {zh.chooseAsset}
                  </button>
                  <AbstractStatus />
                </div>
              )}
              {field('editorialGear')}
              {job && !spread && <GearPanel />}
              <div className="flex justify-between gap-2 mt-2">
                <button type="button" className="outlineBtn flex-1" onClick={run(actions.loadMap)}>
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

            <Block name={zh.editorialInfoBlock} open>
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

        {tab === 'delivery' && (
          <div className="tabPane" data-tab-pane="delivery">
            <Block name={zh.delivery} open>
              {seg('profile')}
              {field('preset')}
              {o.profile === 'art' && <p className="hint">{zh.exportInfo}</p>}
              {(o.profile === 'video' || o.profile === 'both') && (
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
              {o.profile !== 'video' && (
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
              <FontStatus />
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
            </Block>
          </div>
        )}
      </div>
    </aside>
  )
}
