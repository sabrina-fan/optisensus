'use client'

import { useEffect, useState, type ReactNode } from 'react'
import type { SegmentDraft } from './use-narration-segmentation.ts'
import { ToolButton } from './StudioTool.tsx'
import css from './stage.module.css'
import studio from './studio.module.css'

type Props = {
  script: string
  savedScript: string | undefined
  drafts: readonly SegmentDraft[]
  tour: boolean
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
      <small className={studio.overline}>Preview</small>
      <header>
        <h2>分镜预览</h2>
        <small>{tour ? '场景带看' : '连续口播'} · 台词示意</small>
      </header>
      <div className={css.frame}>
        <span className={css.framing} aria-hidden="true" />
        <button
          type="button"
          disabled={!lines.length}
          className={css.play}
          onClick={toggle}
          aria-label={playing ? '暂停分镜台词' : '播放分镜台词'}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <path fill="currentColor" d={playing ? 'M4 3h3v12H4zM11 3h3v12h-3z' : 'M5 2L16 9L5 16Z'} />
          </svg>
        </button>
        <p key={active} aria-live="polite" data-testid="jm-preview-line">
          {text || '输入台词后预览'}
        </p>
      </div>
    </section>
  )
}

export function StoryboardPreview(props: Props) {
  const reading = useReading(props)
  const { lines, active, select, planned } = reading
  return (
    <>
      <Frame reading={reading} tour={props.tour} />
      {props.children}
      <section className={css.stage}>
        <small className={studio.overline}>Segments</small>
        <header>
          <h2>分段台词</h2>
          <small>
            {planned ? '分段编辑稿' : '按行预览'} · {lines.length} 段
          </small>
        </header>
        <div className={css.cues} role="group" aria-label="分段台词">
          {lines.map((text, index) => {
            const number = String(index + 1).padStart(2, '0')
            const line = text || '空白台词'
            return (
              <button
                key={index}
                type="button"
                id={index === 0 ? 'jm-first-line' : undefined}
                aria-label={`预览第 ${index + 1} 段：${number} ${line}`}
                aria-pressed={index === active}
                onClick={() => select(index)}
              >
                <b>{number}</b>
                <span>{line}</span>
              </button>
            )
          })}
        </div>
        <div className={studio.row}>
          <ToolButton tool="segments">编辑分段与时长</ToolButton>
          {planned ? (
            <ToolButton tool="generation" index={active + 1}>
              第 {active + 1} 段回执
            </ToolButton>
          ) : null}
        </div>
      </section>
    </>
  )
}
