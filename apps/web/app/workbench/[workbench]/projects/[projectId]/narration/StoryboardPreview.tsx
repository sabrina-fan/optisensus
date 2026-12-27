'use client'

import { useState } from 'react'
import type { SegmentDraft } from './use-narration-segmentation.ts'
import studio from './studio.module.css'

type Props = {
  script: string
  savedScript: string | undefined
  drafts: readonly SegmentDraft[]
  tour: boolean
}

function previewLines({ script, savedScript, drafts }: Props) {
  if (script === savedScript && drafts.length) return drafts.map((row) => row.text.trim())
  return script
    .split(/\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
}

export function StoryboardPreview(props: Props) {
  const lines = previewLines(props)
  const [selected, setSelected] = useState(0)
  const active = selected < lines.length ? selected : 0
  const line = lines[active]
  return (
    <section aria-label="分镜预览" className={studio.preview}>
      <header>
        <h3>分镜预览</h3>
        <span>{props.tour ? '场景带看' : '连续口播'} · 台词示意</span>
      </header>
      <div className={studio.frame}>
        <span>9 : 16</span>
        <p key={active} aria-live="polite" data-testid="jm-preview-line">
          {line || '输入台词后预览'}
        </p>
      </div>
      {lines.length > 0 ? (
        <div className={studio.cues} aria-label="分段台词" role="group">
          {lines.map((text, index) => (
            <button
              type="button"
              key={index}
              aria-label={`预览第 ${index + 1} 段`}
              aria-pressed={index === active}
              onClick={() => setSelected(index)}
            >
              <b>{String(index + 1).padStart(2, '0')}</b>
              <span>{text || '空白台词'}</span>
            </button>
          ))}
        </div>
      ) : null}
      <a href="#jm-segments">编辑分段与时长 →</a>
    </section>
  )
}
