'use client'

import type { PromptReferenceView } from '../../../lib/prompt-library-client.ts'
import { formatParameters } from './prompt-panel-utils.ts'
import type { PromptController } from './use-prompt-controller.ts'
import styles from './PromptPanel.module.css'

function ReferenceItem({
  reference,
  controller,
}: {
  reference: PromptReferenceView
  controller: PromptController
}) {
  return (
    <li
      className={styles.referenceItem}
      data-testid="prompt-reference-item"
      data-reference-id={reference.id}
      data-prompt-id={reference.promptId}
    >
      <div className={styles.entryHead}>
        <strong data-testid="prompt-reference-title">{reference.promptTitle}</strong>
        <span className={styles.versionTag}>v{reference.promptVersion}</span>
        <button
          type="button"
          className={styles.smallButton}
          data-testid="prompt-reference-read"
          data-reference-id={reference.id}
          disabled={controller.references.busy}
          onClick={() => void controller.references.read(reference.id)}
        >
          读回快照
        </button>
      </div>
      <p className={styles.entryText} data-testid="prompt-reference-text">
        {reference.promptText}
      </p>
      <pre className={styles.params} data-testid="prompt-reference-parameters">
        {formatParameters(reference.parameters)}
      </pre>
    </li>
  )
}

function ReadbackDetail({ reference }: { reference: PromptReferenceView }) {
  return (
    <div className={styles.readback} data-testid="prompt-reference-readback" data-reference-id={reference.id}>
      <div className={styles.blockHead}>
        <h4>快照读回</h4>
        <span className={styles.codeTag} data-testid="prompt-reference-readback-id">
          {reference.id}
        </span>
      </div>
      <p className={styles.metaText} data-testid="prompt-reference-readback-meta">
        {reference.promptTitle} · v{reference.promptVersion} · 分类 {reference.categoryCode} · 标签{' '}
        {reference.tags.join('、') || '无'}
      </p>
      <p className={styles.entryText} data-testid="prompt-reference-readback-text">
        {reference.promptText}
      </p>
      <pre className={styles.params} data-testid="prompt-reference-readback-parameters">
        {formatParameters(reference.parameters)}
      </pre>
      <p className={styles.hash} data-testid="prompt-reference-readback-hash">
        prompt {reference.promptSha256.slice(0, 12)}… · params {reference.parametersSha256.slice(0, 12)}…
      </p>
    </div>
  )
}

export function PromptReferencePanel({ controller }: { controller: PromptController }) {
  const { references, readback, loading } = controller.references
  return (
    <div className={styles.block} id="prompt-history" tabIndex={-1} data-testid="prompt-reference-panel">
      <div className={styles.blockHead}>
        <h3>生成引用快照</h3>
        <span className={styles.countBadge} data-testid="prompt-reference-count">
          {references.length} 份快照
        </span>
      </div>
      <p className={styles.hint}>编辑或删除提示词后，已保存的正文、版本与参数保持不变。</p>
      {loading ? (
        <p className={styles.empty} data-testid="prompt-reference-loading">
          正在读取生成引用快照…
        </p>
      ) : references.length === 0 ? (
        <p className={styles.empty} data-testid="prompt-reference-empty">
          暂无快照
        </p>
      ) : (
        <ul className={styles.referenceList} data-testid="prompt-reference-list">
          {references.map((reference) => (
            <ReferenceItem key={reference.id} reference={reference} controller={controller} />
          ))}
        </ul>
      )}
      {references.length > 0 || readback ? (
        readback ? (
          <ReadbackDetail reference={readback} />
        ) : (
          <p className={styles.empty} data-testid="prompt-reference-readback-empty">
            选择快照查看原文和参数。
          </p>
        )
      ) : null}
    </div>
  )
}
