'use client'

import { referenceSecondsLabel } from '../../../../../../lib/reference-proposal-model.ts'
import type { ReferenceOverview } from '../../../../../../lib/reference-proposal-types.ts'
import { ReferenceVerification } from './ReferenceVerification.tsx'
import styles from './reference.module.css'

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined
}

function textOf(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

function scalarText(value: unknown, fallback: string): string {
  return typeof value === 'number' || typeof value === 'string' ? String(value) : fallback
}

function SourceDetail({ detail }: { detail: Record<string, unknown> }) {
  const source = recordOf(detail.source)
  const interval = recordOf(detail.interval)
  if (!source || !interval) return '当前已有参考片来源。'
  const fileName = textOf(source.fileName, '参考片')
  const versionId = textOf(source.versionId, '—')
  const sha256 = textOf(source.sha256, '')
  const duration = textOf(source.durationSeconds, '0')
  const start = scalarText(interval.startSeconds, '—')
  const end = scalarText(interval.endSeconds, '—')
  return (
    <>
      {fileName} · 区间 {start}–{end} 秒 · 时长 {referenceSecondsLabel(duration)}
      <ReferenceVerification label="核验当前来源" versionId={versionId} sha256={sha256} />
    </>
  )
}

export function ReferenceCurrentSource({
  canWrite,
  overview,
  busy,
  onRefresh,
}: {
  canWrite: boolean
  overview: ReferenceOverview
  busy: boolean
  onRefresh: () => Promise<void>
}) {
  const { state } = overview
  return (
    <section
      id={canWrite ? undefined : 'reference-interval'}
      tabIndex={-1}
      className={styles.panel}
      data-testid="reference-current-source"
      data-kind={state.kind}
      data-binding-key={state.bindingKey}
      data-active-proposal-id={state.activeProposalId ?? ''}
    >
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>当前来源</p>
          <h2>{state.kind === 'reference' ? '已绑定参考片来源' : '尚未指定参考片'}</h2>
          <div className={styles.note}>
            {state.kind === 'reference' ? (
              <SourceDetail detail={state.detail} />
            ) : !canWrite ? (
              '暂无区间关键帧。'
            ) : (
              '无参考片时展示多套排版供选择；选择视频参考片后按区间提取关键帧并生成风格提案。'
            )}
          </div>
        </div>
        <div className={styles.actions}>
          <span className={styles.badge}>{state.kind === 'reference' ? '参考片模式' : '无参考模式'}</span>
          <button
            type="button"
            className="os-button os-button--ghost"
            data-testid="reference-refresh"
            disabled={busy}
            onClick={() => void onRefresh()}
          >
            {busy ? '处理中…' : '刷新'}
          </button>
        </div>
      </div>
    </section>
  )
}
