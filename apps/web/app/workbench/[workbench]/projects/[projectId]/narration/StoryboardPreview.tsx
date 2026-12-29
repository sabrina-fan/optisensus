'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { SegmentDraft } from './use-narration-segmentation.ts'
import { ToolButton } from './StudioTool.tsx'
import css from './stage.module.css'
import { CAMERA_OPTIONS, optionLabel } from '../../../../../../lib/narration-tour-form.ts'
import type { TourSegmentSummary } from '../../../../../../lib/narration-tour-types.ts'
import { FilmSlot, SegmentSlot } from './StudioFilm.tsx'
import studio from './studio.module.css'

type Props = {
  scenes: TourSegmentSummary[] | undefined
  person: string | undefined
  script: string
  planned: boolean
  drafts: readonly SegmentDraft[]
  tour: boolean
  disabled: boolean
  onChange: (index: number, field: keyof SegmentDraft, value: string) => void
  onSave: () => void
  speed: number
  children: ReactNode
}

function useReading(props: Props) {
  const { planned } = props
  const lines = planned
    ? props.drafts.map((row) => row.text.trim())
    : props.script
        .split(/\n/u)
        .map((line) => line.trim())
        .filter(Boolean)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    setPlaying(false)
    if (!props.script.trim()) setIndex(0)
  }, [props.script, props.tour])
  const active = index < lines.length ? index : 0
  const text = lines[active] ?? ''
  const duration = planned ? Number(props.drafts[active]?.duration) : 0
  const seconds = duration > 0 ? duration : Math.max(1.5, text.length / (props.speed || 6.3))
  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => {
      if (active + 1 < lines.length) setIndex(active + 1)
      else setPlaying(false)
    }, seconds * 1000)
    return () => clearTimeout(timer)
  }, [playing, active, lines.length, seconds, text])
  function select(next: number) {
    setPlaying(false)
    setIndex(next)
  }
  return { active, playing, planned, lines, select, toggle: () => setPlaying((value) => !value) }
}

type Reading = ReturnType<typeof useReading>
function CurrentSegment({ reading, drafts }: { reading: Reading; drafts: Props['drafts'] }) {
  const { active, lines, planned, select } = reading
  return planned ? (
    <label>
      当前段
      <select value={active} aria-label="当前分镜" onChange={(e) => select(Number(e.target.value))}>
        {lines.map((text, i) => (
          <option key={i} value={i}>
            第 {i + 1} 段 · {drafts[i]?.duration} 秒 · {text.slice(0, 24)}
          </option>
        ))}
      </select>
    </label>
  ) : (
    <strong>
      第 {active + 1} 段 · 共 {lines.length} 段
    </strong>
  )
}
function usePreviewDisclosure() {
  const [expanded, expand] = useState(false)
  const stage = useRef<HTMLElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  // 播放器从复核面板通过 portal 挂载，原生键盘事件沿画面所在的 DOM 冒泡。
  useEffect(() => {
    const node = stage.current
    if (!expanded || !node) return
    function close(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || !trigger.current?.getClientRects().length)
        return
      expand(false)
      trigger.current.focus()
    }
    node.addEventListener('keydown', close)
    return () => node.removeEventListener('keydown', close)
  }, [expanded])
  return { stage, trigger, expanded, expand }
}
function Frame({ reading, props }: { reading: Reading; props: Props }) {
  const { playing, active, lines, toggle, planned } = reading
  const { stage, trigger, expanded, expand } = usePreviewDisclosure()
  const scene = props.scenes?.[active]
  return (
    <section ref={stage} aria-label="分镜预览" className={css.stage} data-open={expanded}>
      {lines.length > 0 && (
        <>
          <header className={css.current}>
            <CurrentSegment reading={reading} drafts={props.drafts} />
            {planned && (
              <button
                className={css.expand}
                ref={trigger}
                type="button"
                aria-expanded={expanded}
                aria-controls="jm-scene"
                onClick={() => expand(!expanded)}
              >
                {expanded ? '收起试看' : '试看本段'}
              </button>
            )}
          </header>
          {planned && (
            <div id="jm-scene" className={css.scene}>
              {scene && (
                <strong>
                  {scene.area_title} · {optionLabel(CAMERA_OPTIONS, scene.camera)}
                </strong>
              )}
              <SegmentSlot key={String(expanded)} index={active} person={props.person} />
            </div>
          )}
          <footer className={css.actions}>
            <button type="button" onClick={toggle} aria-label={playing ? '暂停分镜台词' : '播放分镜台词'}>
              {playing ? 'Ⅱ 暂停试读' : '▷ 按时长试读'}
            </button>
            {planned && (
              <ToolButton tool="generation" index={active + 1}>
                第 {active + 1} 段回执与重做
              </ToolButton>
            )}
          </footer>
        </>
      )}
      <FilmSlot />
    </section>
  )
}

function Cues({ props, reading }: { props: Props; reading: ReturnType<typeof useReading> }) {
  const { lines, active, select, planned } = reading
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = list.current
    const row = node?.children[active]
    if (!node || !(row instanceof HTMLElement)) return
    const center = () => {
      node.scrollTop =
        row.getBoundingClientRect().top -
        node.getBoundingClientRect().top +
        node.scrollTop -
        (node.clientHeight - row.clientHeight) / 2
    }
    const observer = new ResizeObserver(center)
    observer.observe(node)
    observer.observe(row)
    return () => observer.disconnect()
  }, [active, planned])
  return (
    <div ref={list} className={css.cues} role="group" aria-label="分段台词">
      {lines.map((text, index) => {
        const number = String(index + 1).padStart(2, '0')
        const preview = index === active ? 'jm-preview-line' : undefined
        const draft = planned ? props.drafts[index] : null
        return (
          <div key={index} className={css.cue}>
            <button
              type="button"
              id={index === 0 ? 'jm-first-line' : undefined}
              aria-label={`预览第 ${index + 1} 段：${number} ${text || '空白台词'}`}
              aria-pressed={index === active}
              onClick={() => select(index)}
            >
              <b>{number}</b>
              {!draft && <span data-testid={preview}>{text}</span>}
            </button>
            {draft && (
              <textarea
                data-testid={preview}
                rows={1}
                aria-label={`分镜 ${number} 台词`}
                value={draft.text}
                disabled={props.disabled}
                onFocus={() => select(index)}
                onChange={(event) => props.onChange(index, 'text', event.target.value)}
              />
            )}
            <small>{draft ? draft.duration + ' 秒' : text.length + ' 字'}</small>
          </div>
        )
      })}
    </div>
  )
}

export function StoryboardPreview(props: Props) {
  const reading = useReading(props)
  const { lines, planned } = reading
  return (
    <>
      <section className={css.sheet}>
        <header>
          <h2>
            分镜{' '}
            <small>
              {lines.length} 段{planned ? ' · 编辑稿' : ''}
            </small>
          </h2>
          <div className={studio.row}>
            {planned && (
              <button type="button" className={css.save} disabled={props.disabled} onClick={props.onSave}>
                保存分镜
              </button>
            )}
            {planned && <ToolButton tool="segments">编辑分段与时长</ToolButton>}
          </div>
        </header>
        {lines.length ? (
          <Cues props={props} reading={reading} />
        ) : (
          <small data-testid="jm-preview-line">输入主稿后，每行会在这里显示为一段。</small>
        )}
      </section>
      <aside className={css.inspector}>
        <Frame reading={reading} props={props} />
        {props.children}
      </aside>
    </>
  )
}
