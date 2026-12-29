'use client'

import { useState } from 'react'
import type { ImageWorkflowBinding } from '../../../../../../lib/image-workflow-types.ts'
import { configText, timeText } from './image-format.ts'
import type { ImageWorkflowController } from './image-workflow-state.ts'
import styles from './image-workflows.module.css'

function BindingRow({
  binding,
  active,
  disabled,
  onSelect,
}: {
  binding: ImageWorkflowBinding
  active: boolean
  disabled: boolean
  onSelect: () => void
}) {
  return (
    <>
      <button
        type="button"
        className={active ? `${styles.bindingItem} ${styles.bindingItemActive}` : styles.bindingItem}
        data-testid="image-workflow-binding-item"
        data-binding-id={binding.bindingId}
        data-template-id={binding.templateId}
        data-template-version={binding.templateVersion}
        data-snapshot-hash={binding.templateSnapshotHash}
        data-canvas-id={binding.canvasId}
        data-canvas-version={binding.canvasVersion}
        data-node-id={binding.nodeId}
        data-profile-key={binding.config.profileKey}
        aria-pressed={active}
        disabled={disabled}
        onClick={onSelect}
      >
        <span className={styles.bindingTitle}>
          {binding.templateName} · 模板 v{binding.templateVersion}
        </span>
        <span className={styles.bindingMeta}>{configText(binding.config)}</span>
        <span className={styles.bindingMeta}>
          画布 v{binding.canvasVersion} · {timeText(binding.createdAt)}
        </span>
      </button>
      <details className={styles.panelNote}>
        <summary>绑定详情</summary>
        <span className={styles.bindingMeta}>
          画布 {binding.canvasId} · v{binding.canvasVersion} · 节点 {binding.nodeId} ·{' '}
          {timeText(binding.createdAt)}
        </span>
        <br />
        <span className={styles.hashLine}>
          快照哈希 <code data-testid="image-workflow-binding-hash">{binding.templateSnapshotHash}</code>
        </span>
      </details>
    </>
  )
}

export function BindingList({ wf, canBind }: { wf: ImageWorkflowController; canBind: boolean }) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const matches = wf.state.bindings.filter((item) => item.templateName.toLowerCase().includes(needle))
  return (
    <div className={styles.listBlock} data-testid="image-workflow-binding-list">
      <div className={styles.listHead}>
        <h3>已绑定模板版本</h3>
        <span className={styles.kindBadge}>{wf.state.bindings.length} 条</span>
      </div>
      {wf.state.bindings.length > 0 && (
        <label className={styles.field}>
          <input
            type="search"
            aria-label="搜索已绑定模板"
            placeholder="搜索已绑定模板"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQuery('')
            }}
          />
        </label>
      )}
      {wf.state.bindings.length === 0 ? (
        <p className={styles.emptyNote} data-testid="image-workflow-binding-empty">
          {canBind
            ? '当前项目还没有图片工作流绑定，请先选择模板与画布配置节点完成绑定。'
            : '当前项目暂无已绑定的模板。'}
        </p>
      ) : (
        <div className={styles.bindingList}>
          {!matches.length && (
            <p role="status" className={styles.emptyNote}>
              未找到匹配的模板
            </p>
          )}
          {matches.map((binding) => (
            <BindingRow
              key={binding.bindingId}
              binding={binding}
              active={binding.bindingId === wf.state.selectedBindingId}
              disabled={wf.state.busy !== null}
              onSelect={() => {
                wf.selectBinding(binding.bindingId)
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}
