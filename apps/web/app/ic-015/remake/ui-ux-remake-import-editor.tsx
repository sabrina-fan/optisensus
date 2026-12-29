import { ShotPlayer } from './ui-ux-remake-timeline.tsx'
import { useState } from 'react'
import { asRecord } from '../../../lib/identity-client.ts'
import { bundleClient } from '../../../lib/bundles.ts'
import type { Project } from './ui-ux-remake-import-model.ts'
import type { useImport } from './ui-ux-remake-import-state.ts'
import css from './ui-ux-remake-import.module.css'

type State = ReturnType<typeof useImport>

export function Preview({
  project,
  workspaceId,
  state,
}: {
  project: Project
  workspaceId: string
  state: State
}) {
  const { row, review } = project
  const labels = asRecord(row.payload.labels)
  const videos = row.media.filter((m) => m.contentType === 'video/mp4')
  const original = videos.find((v) => v.sha256 === review.fileHash)
  const [key, setKey] = useState(original?.key ?? '')
  const selected = videos.find((m) => m.key === key)
  const label = (id: string) => (typeof labels?.[id] === 'string' ? labels[id] : id)
  return (
    <div className={css.columns}>
      <div className={css.preview}>
        <ShotPlayer
          key={key}
          project={project}
          state={state}
          reviewed={!!selected && selected === original}
          src={selected ? bundleClient(workspaceId, 'ic').mediaURL(row.id, key) : undefined}
        />
      </div>
      <div>
        <Shots project={project} state={state} />
        {videos.length > 0 && (
          <label>
            预览素材
            <select value={key} onChange={(e) => setKey(e.target.value)}>
              {!original && <option value="">选择素材</option>}
              {videos.map((v) => (
                <option key={v.key} value={v.key}>
                  {v === original ? '复核成片 · ' : ''}
                  {label(v.key)}
                </option>
              ))}
            </select>
          </label>
        )}
        <p>
          {selected === original
            ? '原包预览 · 修改文案不会重新生成视频。'
            : '仅供对照 · 此素材不联动工程时间轴。'}
        </p>
        {typeof row.payload.referenceStatus === 'string' && (
          <p className={css.notice}>{row.payload.referenceStatus}</p>
        )}
      </div>
    </div>
  )
}

function Shots({ state, project }: { state: State; project: Project }) {
  const { index } = state
  const shot = project.scenes[index]!
  const readOnly = project.row.visibility !== 'copy' || !state.allowed
  return (
    <div>
      <p>
        {shot.start} – {shot.end} 帧 · {shot.camera}
      </p>
      <label>
        镜头标题
        <input
          value={shot.heading}
          readOnly={readOnly}
          disabled={state.busy}
          onChange={(e) => state.edit(index, 'heading', e.target.value)}
        />
      </label>
      <label>
        画面文案
        <textarea
          rows={3}
          value={shot.body}
          readOnly={readOnly}
          disabled={state.busy}
          onChange={(e) => state.edit(index, 'body', e.target.value)}
        />
      </label>
      <label>
        旁白
        <textarea
          rows={2}
          value={shot.narration}
          readOnly={readOnly}
          disabled={state.busy}
          onChange={(e) => state.edit(index, 'narration', e.target.value)}
        />
      </label>
    </div>
  )
}
