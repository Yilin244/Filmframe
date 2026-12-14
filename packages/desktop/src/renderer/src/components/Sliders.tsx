import { useEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { zh } from '../i18n/zh-CN'

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

export interface StepOption {
  value: number
  label: string
  hint?: string
}

export interface SteppedIntensitySliderProps {
  fieldKey: string
  label: string
  value: number
  defaultValue: number
  options: readonly StepOption[]
  anchors: readonly [string, string]
  icon?: React.ReactNode
  isOverridden?: boolean
  canReset?: boolean
  onChange: (value: number) => void
  onReset: () => void
}

export function SteppedIntensitySlider({
  fieldKey,
  label,
  value,
  defaultValue,
  options,
  anchors,
  isOverridden = false,
  canReset,
  onChange,
  onReset
}: SteppedIntensitySliderProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)

  const currentIdx = Math.max(
    0,
    options.findIndex(o => o.value === value)
  )
  const current = options[currentIdx] ?? options[0]
  const count = options.length
  const pct = count > 1 ? currentIdx / (count - 1) : 0
  const resetEnabled = canReset ?? (value !== defaultValue || isOverridden)
  const minVal = options[0]?.value ?? 0
  const maxVal = options[count - 1]?.value ?? 0
  const pad = 4

  function pickFromClientX(clientX: number) {
    const el = trackRef.current
    if (!el || count <= 1) return
    const rect = el.getBoundingClientRect()
    const span = Math.max(1, rect.width - pad * 2)
    const ratio = clamp((clientX - (rect.left + pad)) / span, 0, 1)
    const nextIdx = Math.round(ratio * (count - 1))
    const next = options[nextIdx]
    if (next && next.value !== value) onChange(next.value)
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.focus()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    const tickEl = (e.target as HTMLElement).closest<HTMLElement>('[data-step-tick]')
    if (tickEl) {
      const tickVal = Number(tickEl.dataset.stepTick)
      if (Number.isFinite(tickVal) && tickVal !== value) {
        onChange(tickVal)
        return
      }
    }
    pickFromClientX(e.clientX)
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return
    pickFromClientX(e.clientX)
  }

  function stopDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return
    setDragging(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    let nextIdx = currentIdx
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') nextIdx = Math.min(count - 1, currentIdx + 1)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') nextIdx = Math.max(0, currentIdx - 1)
    else if (e.key === 'Home') nextIdx = 0
    else if (e.key === 'End') nextIdx = count - 1
    else return
    e.preventDefault()
    const next = options[nextIdx]
    if (next && next.value !== value) onChange(next.value)
  }

  const posCss = `calc(${pct * 100}% + ${pad - pct * pad * 2}px)`

  return (
    <div
      className="stepRow"
      data-step-slider={fieldKey}
      data-step-value={String(current.value)}
    >
      <div className="stepTop">
        <span className="stepLabel" title={current.hint}>
          {label}
        </span>
        <span className="stepCurrent" title={current.hint}>
          {current.label}
          <span className="stepCount">
            {' '}
            · {current.value} / {maxVal}
          </span>
        </span>
        <button
          type="button"
          className={'inherit stepReset ' + (resetEnabled ? 'set active' : '')}
          disabled={!resetEnabled}
          title={isOverridden ? zh.override : zh.reset}
          aria-label={`${zh.reset}${label}`}
          onClick={onReset}
        >
          <RotateCcw size={11} />
        </button>
      </div>

      <div
        ref={trackRef}
        className={'stepTrack ' + (dragging ? 'dragging' : '')}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={minVal}
        aria-valuemax={maxVal}
        aria-valuenow={current.value}
        aria-valuetext={`${current.label} (${current.value} / ${maxVal} ${zh.stepUnit})`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        onKeyDown={onKeyDown}
      >
        <div className="stepRail">
          <div
            className={'stepFill ' + (currentIdx === count - 1 ? 'full' : '')}
            style={{ width: currentIdx === count - 1 ? '100%' : posCss }}
          />
        </div>
        {options.map((opt, i) => {
          const tickPct = count > 1 ? i / (count - 1) : 0
          return (
            <span
              key={opt.value}
              data-step-tick={String(opt.value)}
              aria-hidden="true"
              title={`${opt.label}${opt.hint ? ' · ' + opt.hint : ''}`}
              className={
                'stepTick ' +
                (i < currentIdx ? 'passed' : i === currentIdx ? 'active' : 'upcoming')
              }
              style={{ left: `calc(${tickPct * 100}% + ${pad - tickPct * pad * 2}px)` }}
            />
          )
        })}
        <div
          className={'stepThumb ' + (dragging ? 'dragging' : '')}
          style={{ left: posCss }}
          aria-hidden="true"
        />
      </div>

      <div className="stepAnchors">
        <span>{anchors[0]}</span>
        <span>{anchors[1]}</span>
      </div>
    </div>
  )
}

export interface DarkroomSliderProps {
  fieldKey: string
  label: string
  value: number
  defaultValue: number
  min: number
  max: number
  step: number
  precision?: number
  unit?: string
  isOverridden?: boolean
  canReset?: boolean
  isLinked?: boolean
  logarithmic?: boolean
  compact?: boolean
  inputMin?: number
  inputMax?: number
  onChange: (value: number) => void
  onReset?: () => void
}

export function DarkroomSlider({
  fieldKey,
  label,
  value,
  defaultValue,
  min,
  max,
  step,
  precision = 0,
  unit = '',
  isOverridden = false,
  canReset: canResetProp,
  isLinked = false,
  logarithmic = false,
  compact = false,
  inputMin,
  inputMax,
  onChange,
  onReset
}: DarkroomSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const pad = 3

  const formatValue = (v: number) => {
    const num = precision > 0 ? v.toFixed(precision) : String(Math.round(v))
    return unit ? `${num}${unit}` : num
  }

  const quantize = (raw: number) => {
    const clamped = clamp(raw, min, max)
    const snapped = min + Math.round((clamped - min) / step) * step
    const bounded = clamp(snapped, min, max)
    return precision > 0 ? Number(bounded.toFixed(precision)) : Math.round(bounded)
  }

  const toRatio = (v: number) => {
    if (logarithmic && min > 0 && max > min) {
      return clamp(Math.log(clamp(v, min, max) / min) / Math.log(max / min), 0, 1)
    }
    return clamp((v - min) / Math.max(1e-9, max - min), 0, 1)
  }

  const fromRatio = (r: number) => {
    const clampedR = clamp(r, 0, 1)
    if (logarithmic && min > 0 && max > min) {
      return min * Math.pow(max / min, clampedR)
    }
    return min + clampedR * (max - min)
  }

  useEffect(() => {
    if (!editing) return
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
  }, [editing])

  const ratio = toRatio(value)
  const canReset =
    !!onReset && (canResetProp ?? (compact ? Math.abs(value - defaultValue) > 1e-6 : isOverridden))
  const posCss = `calc(${ratio * 100}% + ${pad - ratio * pad * 2}px)`

  function updateFromClientX(clientX: number) {
    const el = trackRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const span = Math.max(1, rect.width - pad * 2)
    const r = clamp((clientX - (rect.left + pad)) / span, 0, 1)
    const next = quantize(fromRatio(r))
    if (Math.abs(next - value) > 1e-9) onChange(next)
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.focus()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    updateFromClientX(e.clientX)
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return
    updateFromClientX(e.clientX)
  }

  function stopDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return
    setDragging(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  function onTrackKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const delta = logarithmic
      ? Math.max(step, Math.round(value * (e.shiftKey ? 0.25 : 0.1)))
      : step * (e.shiftKey ? 5 : 1)
    let next = value
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = quantize(value + delta)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = quantize(value - delta)
    else if (e.key === 'PageUp') next = quantize(value + step * 5)
    else if (e.key === 'PageDown') next = quantize(value - step * 5)
    else if (e.key === 'Home') next = min
    else if (e.key === 'End') next = max
    else return
    e.preventDefault()
    if (Math.abs(next - value) > 1e-9) onChange(next)
  }

  function startEditing() {
    const initial = precision > 0 ? Number(value.toFixed(precision)) : Math.round(value)
    setDraft(String(initial))
    setEditing(true)
  }

  function commitEdit() {
    const raw = draft.trim()
    setEditing(false)
    if (!raw) return
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) return
    const lo = inputMin ?? min
    const hi = inputMax ?? max
    const bounded = clamp(parsed, lo, hi)
    const next = precision > 0 ? Number(bounded.toFixed(precision)) : Math.round(bounded)
    onChange(next)
  }

  const fillClass = 'dkFill ' + (isLinked && !isOverridden ? 'linked' : 'active')

  const valueSlot = (
    <div className="dkValSlot" data-slider-value={fieldKey}>
      {editing ? (
        <input
          ref={inputRef}
          id={'f-' + fieldKey}
          type="number"
          className="dkInput"
          min={inputMin ?? min}
          max={inputMax ?? max}
          step={step}
          value={draft}
          aria-label={label}
          onChange={e => setDraft(e.target.value)}
          onBlur={commitEdit}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commitEdit()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              setEditing(false)
            }
          }}
        />
      ) : (
        <button
          type="button"
          className={'dkValue ' + (isOverridden ? 'overridden' : '')}
          title={zh.clickToEdit}
          onClick={startEditing}
        >
          {formatValue(value)}
        </button>
      )}
    </div>
  )

  const trackNode = (
    <div
      ref={trackRef}
      className={'dkTrack ' + (dragging ? 'dragging' : '')}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={precision > 0 ? Number(value.toFixed(precision)) : Math.round(value)}
      aria-valuetext={formatValue(value)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stopDrag}
      onPointerCancel={stopDrag}
      onDoubleClick={canReset ? onReset : undefined}
      onKeyDown={onTrackKeyDown}
    >
      <div className="dkRail">
        <div className={fillClass} style={{ width: ratio >= 1 ? '100%' : posCss }} />
      </div>
      <div
        className={'dkThumb ' + (dragging ? 'dragging' : '')}
        style={{ left: posCss }}
        aria-hidden="true"
      />
    </div>
  )

  if (compact) {
    return (
      <div className="dkSlider compact" data-slider={fieldKey}>
        {trackNode}
        {valueSlot}
      </div>
    )
  }

  return (
    <div
      className="dkSlider"
      data-slider={fieldKey}
      data-overridden={isOverridden ? 'true' : 'false'}
    >
      <div className="dkTop">
        <span
          className="dkLabel"
          title={canReset ? zh.doubleClickReset : undefined}
          onDoubleClick={canReset ? onReset : undefined}
        >
          {label}
        </span>
        {valueSlot}
        <button
          type="button"
          className={'inherit ' + (canReset ? 'set' : '')}
          disabled={!canReset}
          title={isOverridden ? zh.override : zh.reset}
          aria-label={`${zh.reset}${label}`}
          onClick={onReset}
        >
          <RotateCcw size={11} />
        </button>
      </div>
      {trackNode}
    </div>
  )
}

export interface SegOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SegmentedBarProps {
  fieldKey: string
  label: string
  value: string
  options: readonly SegOption[]
  isOverridden?: boolean
  onChange: (value: string) => void
  onReset?: () => void
}

export function SegmentedBar({
  fieldKey,
  label,
  value,
  options,
  isOverridden = false,
  onChange,
  onReset
}: SegmentedBarProps) {
  return (
    <div className="field fieldSeg" data-field={fieldKey}>
      <label id={'lbl-' + fieldKey}>{label}</label>
      <nav
        className="seg segBar"
        id={'f-' + fieldKey}
        role="group"
        aria-labelledby={'lbl-' + fieldKey}
      >
        {options.map(opt => (
          <button
            key={opt.value}
            type="button"
            data-seg-value={opt.value}
            aria-pressed={value === opt.value}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </nav>
      <button
        type="button"
        title={zh.override}
        className={'inherit ' + (isOverridden ? 'set' : '')}
        disabled={!isOverridden || !onReset}
        onClick={onReset}
      >
        <RotateCcw size={11} />
      </button>
    </div>
  )
}
