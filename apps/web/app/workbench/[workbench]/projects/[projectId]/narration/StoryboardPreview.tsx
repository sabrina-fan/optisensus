'use client'

import { useEffect, useState, type ReactNode } from 'react'
import type { SegmentDraft } from './use-narration-segmentation.ts'
import { ToolButton } from './StudioTool.tsx'
import css from './stage.module.css'
import { FilmSlot } from './StudioFilm.tsx'
import studio from './studio.module.css'

type Props = {
  script: string
  savedScript: string | undefined
  drafts: readonly SegmentDraft[]
  tour: boolean
  disabled: boolean
  onChange: (index: number, field: keyof SegmentDraft, value: string) => void
  onSave: () => void
  speed: number
  children: ReactNode
}

function useReading(props: Props) {
  const planned = props.script === props.savedScript && props.drafts.length > 0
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
  return { active, text, playing, planned, lines, select, toggle: () => setPlaying((value) => !value) }
}

function Frame({ reading, tour }: { reading: ReturnType<typeof useReading>; tour: boolean }) {
  const { playing, text, active, lines, toggle } = reading
  return (
    <section aria-label="分镜预览" className={css.stage}>
      <FilmSlot />
      <div className={css.frame} hidden={!lines.length}>
        <small>{tour ? '场景带看' : '连续口播'} · 台词预览</small>
        <p key={active} aria-live="polite" data-testid="jm-preview-line">
          {text || '空白台词'}
        </p>
        <footer>
          <span>
            第 {active + 1} 段 · 共 {lines.length} 段
          </span>
          {lines.length > 0 && (
            <button type="button" onClick={toggle} aria-label={playing ? '暂停分镜台词' : '播放分镜台词'}>
              <span aria-hidden="true">{playing ? 'Ⅱ' : '▶'}</span> {playing ? '暂停试读' : '按时长试读'}
            </button>
          )}
        </footer>
      </div>
    </section>
  )
}

function Cues({ props, reading }: { props: Props; reading: ReturnType<typeof useReading> }) {
  const { lines, active, select, planned } = reading
  return (
    <div className={css.cues} role="group" aria-label="分段台词">
      {lines.map((text, index) => {
        const number = String(index + 1).padStart(2, '0')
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
              {!draft && <span>{text}</span>}
            </button>
            {draft && (
              <textarea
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
  const { lines, active, planned } = reading
  return (
    <>
      {planned && (
        <div className={css.current}>
          <label>
            当前段
            <select
              value={active}
              aria-label="当前分镜"
              onChange={(e) => reading.select(Number(e.target.value))}
            >
              {lines.map((text, i) => (
                <option key={i} value={i}>
                  {i + 1} · {text.slice(0, 24)}
                </option>
              ))}
            </select>
          </label>
          <ToolButton tool="generation" index={active + 1}>
            第 {active + 1} 段回执与重做
          </ToolButton>
        </div>
      )}
      <section className={css.sheet} hidden={!lines.length}>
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
        <Cues props={props} reading={reading} />
      </section>
      <aside className={css.inspector}>
        <Frame reading={reading} tour={props.tour} />
        {props.children}
      </aside>
    </>
  )
}
