'use client'

import { ActionButton } from '@optisensus/ui'
import { useEffect, useState } from 'react'
import type { ScriptDocumentView } from '../../../../../../lib/script-pairing-types.ts'
import styles from './script-pairing.module.css'

const PREVIEW_LIMIT = 280

function contentPreview(content: string): string {
  if (content.length <= PREVIEW_LIMIT) return content
  return `${content.slice(0, PREVIEW_LIMIT)}…（共 ${content.length} 字符）`
}

type ScriptListProps = {
  scripts: readonly ScriptDocumentView[]
  unmatched: readonly { scriptId: string; fileName: string }[]
  canWrite: boolean
  busy: boolean
  onRename: (scriptId: string, fileName: string) => void
  onRemove: (scriptId: string) => void
}

function ScriptRenameRow({
  script,
  canWrite,
  busy,
  onRename,
  onRemove,
}: {
  script: ScriptDocumentView
  canWrite: boolean
  busy: boolean
  onRename: (scriptId: string, fileName: string) => void
  onRemove: (scriptId: string) => void
}) {
  const [name, setName] = useState(script.fileName)
  useEffect(() => setName(script.fileName), [script.fileName])
  const trimmed = name.trim()
  const blocked = !canWrite || busy
  return (
    <div className={styles.scriptRename}>
      <input
        className={styles.input}
        data-testid="pairing-rename-input"
        aria-label={`重命名 ${script.fileName}`}
        value={name}
        disabled={blocked}
        onChange={(event) => setName(event.target.value)}
      />
      <ActionButton
        label="改名重配"
        testId="pairing-rename-save"
        variant="secondary"
        disabled={blocked || trimmed.length === 0 || trimmed === script.fileName}
        onClick={() => onRename(script.scriptId, trimmed)}
      />
      <ActionButton
        label="移除"
        testId="pairing-remove-script"
        variant="ghost"
        disabled={blocked}
        onClick={() => onRemove(script.scriptId)}
      />
    </div>
  )
}

function ScriptItem({
  script,
  unmatched,
  canWrite,
  busy,
  onRename,
  onRemove,
}: {
  script: ScriptDocumentView
  unmatched: boolean
  canWrite: boolean
  busy: boolean
  onRename: (scriptId: string, fileName: string) => void
  onRemove: (scriptId: string) => void
}) {
  return (
    <article
      className={styles.scriptItem}
      data-testid="pairing-script-item"
      data-script-id={script.scriptId}
      data-file-name={script.fileName}
      data-stem={script.stem}
      data-format={script.format}
      data-unmatched={String(unmatched)}
    >
      <div className={styles.scriptHead}>
        <div className={styles.videoMeta}>
          <span className={styles.fileName}>{script.fileName}</span>
          <span className={styles.badge}>{script.format.toUpperCase()}</span>
          <span className={unmatched ? styles.warnBadge : styles.mutedBadge}>
            {unmatched ? '未配对' : '已有同名原片'}
          </span>
        </div>
        <span className={styles.hint}>源名：{script.stem}</span>
      </div>
      <pre className={styles.preview} data-testid="pairing-script-content">
        {contentPreview(script.content)}
      </pre>
      <ScriptRenameRow
        script={script}
        canWrite={canWrite}
        busy={busy}
        onRename={onRename}
        onRemove={onRemove}
      />
    </article>
  )
}

export function PairingScriptList({
  scripts,
  unmatched,
  canWrite,
  busy,
  onRename,
  onRemove,
}: ScriptListProps) {
  const unmatchedIds = new Set(unmatched.map((item) => item.scriptId))
  const unmatchedNames = unmatched.map((item) => item.fileName).join('、')
  return (
    <section className={styles.panel} data-testid="pairing-script-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>文案库</p>
          <h2>同名文案（{scripts.length}）</h2>
          <p className={styles.note}>TXT 与 MD 均可匹配；改名后立即重新配对，已选文案占用时不可移除。</p>
        </div>
      </div>
      <div className={styles.unmatchedBox} data-testid="pairing-unmatched-list" data-count={unmatched.length}>
        未配对文案：{unmatched.length > 0 ? unmatchedNames : '无'}
      </div>
      {scripts.length === 0 ? (
        <p className={styles.note} data-testid="pairing-script-empty">
          尚未上传文案，可多选 TXT 或 MD。
        </p>
      ) : (
        <div className={styles.scriptList}>
          {scripts.map((script) => (
            <ScriptItem
              key={script.scriptId}
              script={script}
              unmatched={unmatchedIds.has(script.scriptId)}
              canWrite={canWrite}
              busy={busy}
              onRename={onRename}
              onRemove={onRemove}
            />
          ))}
        </div>
      )}
    </section>
  )
}
