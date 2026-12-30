'use client'

import type { CreationBatchController } from './useStudioCreation.ts'
import batchStyles from './batch.module.css'
import styles from './book-studio.module.css'

export function StudioBatchControls({ batch, locked }: { batch: CreationBatchController; locked: boolean }) {
  const { maximum, concurrency, overLimit } = batch
  const options = Array.from({ length: Math.min(30, maximum ?? 0) }, (_, i) => i + 1)
  return (
    <div className={batchStyles.filter}>
      <label>
        同时制作
        <select
          disabled={locked || !maximum}
          value={concurrency ?? ''}
          onChange={(event) =>
            batch.setConcurrency(event.target.value ? Number(event.target.value) : undefined)
          }
        >
          <option value="">自动（推荐）</option>
          {options.map((n) => (
            <option key={n} value={n}>
              {n} 条
            </option>
          ))}
          {overLimit ? (
            <option value={concurrency} disabled>
              {concurrency} 条（超限）
            </option>
          ) : null}
        </select>
      </label>
      {overLimit ? (
        <span role="alert">当前最多同时制作 {maximum} 条，请重新选择。</span>
      ) : (
        <span className={styles.hint}>
          {maximum ? `平台上限 ${maximum} 条，同一草稿按顺序制作。` : '暂用自动模式，可刷新批次与状态。'}
        </span>
      )}
    </div>
  )
}
