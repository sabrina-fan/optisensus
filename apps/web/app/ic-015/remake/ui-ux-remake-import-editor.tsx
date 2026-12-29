import { useState } from 'react'
import { asRecord } from '../../../lib/identity-client.ts'
import { bundleClient } from '../../../lib/bundles.ts'
import type { Project } from './ui-ux-remake-import-model.ts'
import type { useImport } from './ui-ux-remake-import-state.ts'
import css from './ui-ux-remake-import.module.css'

type State = ReturnType<typeof useImport>

export function Preview({ project, workspaceId }: { project: Project; workspaceId: string }) {
  const { row, review } = project
  const labels = asRecord(row.payload.labels)
  const videos = row.media.filter((m) => m.contentType === 'video/mp4')
  const original = videos.find((v) => v.sha256 === review.fileHash)
  const [key, setKey] = useState(original?.key ?? '')
  const selected = videos.find((m) => m.key === key)
  const label = (id: string) => (typeof labels?.[id] === 'string' ? labels[id] : id)
  return (
    <div className={css.preview}>
      {selected ? (
        <video
          key={key}
          controls
          playsInline
          preload="metadata"
          aria-label="工程视频预览"
          src={bundleClient(workspaceId, 'ic').mediaURL(row.id, key)}
        />
      ) : (
        <p>暂无匹配的复核成片</p>
      )}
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
      <p>预览来自原包，编辑文案不会重新生成视频。</p>
      {typeof row.payload.referenceStatus === 'string' && (
        <p className={css.notice}>{row.payload.referenceStatus}</p>
      )}
    </div>
  )
}

export function ShotPicker({ state, project }: { state: State; project: Project }) {
  const { index, setIndex } = state
  return (
    <nav aria-label="切换镜头">
      <div className={css.tabs}>
        <button disabled={!index} onClick={() => setIndex(index - 1)}>
          上一镜
        </button>
        <span>
          第 {index + 1} 镜 / {project.scenes.length}
        </span>
        <button disabled={index >= project.scenes.length - 1} onClick={() => setIndex(index + 1)}>
          下一镜
        </button>
      </div>
      <div className={css.tabs}>
        {project.scenes.map((s, i) => (
          <button key={i} aria-pressed={index === i} onClick={() => setIndex(i)}>
            {String(i + 1).padStart(2, '0')} · {s.heading || '未命名'}
          </button>
        ))}
      </div>
    </nav>
  )
}

export function Shots({ state, project }: { state: State; project: Project }) {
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
