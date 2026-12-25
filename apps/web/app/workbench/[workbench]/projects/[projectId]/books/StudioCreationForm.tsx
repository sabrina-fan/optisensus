'use client'

import type { CreationCatalog, CreationPlan } from '../../../../../../lib/book-studio-creation-client.ts'
import type { StudioBookDetail, StudioDraft } from '../../../../../../lib/book-studio-client.ts'
import {
  FollowPicker,
  FreeControls,
  FreeSummary,
  ModeHint,
  ModeTabs,
  StylePicker,
} from './StudioCreationModes.tsx'
import { billingSummary, modeLabelOf } from './studio-creation-model.ts'
import type {
  CreationBatchController,
  CreationFeedbackController,
  CreationSelectionController,
} from './useStudioCreation.ts'
import type { CreationActionsController } from './useStudioCreationActions.ts'
import styles from './book-studio.module.css'

type CreationFormProps = {
  book: StudioBookDetail
  draft: StudioDraft | null
  canWrite: boolean
  catalog: CreationCatalog
  selection: CreationSelectionController
  feedback: CreationFeedbackController
  batch: CreationBatchController
  actions: CreationActionsController
}

function PlanRanking({ plan }: { plan: CreationPlan }) {
  if (!plan.ranking || plan.ranking.length === 0) return null
  const top = plan.ranking.slice(0, 5)
  return (
    <p className={styles.hint} data-testid="creation-plan-ranking">
      评分排名：
      {top.map((entry) => `${entry.styleId} ${entry.score}`).join(' · ')}
      {plan.ranking.length > top.length ? ` 等 ${plan.ranking.length} 款` : ''}
    </p>
  )
}

function PlanPreview({ plan, catalog }: { plan: CreationPlan | null; catalog: CreationCatalog }) {
  if (plan === null) return null
  return (
    <div
      className={styles.creationPlan}
      data-testid="creation-plan-result"
      data-mode={plan.mode}
      data-style-id={plan.styleId}
      data-layout={plan.layout}
      data-seed={plan.seed}
    >
      <strong>
        创作计划：{modeLabelOf(catalog, plan.mode)} → {plan.styleId} {plan.styleName}
      </strong>
      <span>
        版式 {plan.layout} {plan.layoutName} · 随机种子 {plan.seed}
      </span>
      <span>匹配原因：{plan.reason}</span>
      {plan.brief ? <span>自由创作要求：{plan.brief}</span> : null}
      {plan.styleIds ? <span>所选风格顺序：{plan.styleIds.join(' → ')}</span> : null}
      {plan.batchIndex !== null && plan.batchIndex !== undefined ? (
        <span>
          批量：{plan.batchId ?? '当前批次'} · 第 {plan.batchIndex} 条
        </span>
      ) : null}
      {plan.source ? (
        <span>
          延续源：{plan.source.exportId} · {plan.source.styleId} {plan.source.styleName} ·{' '}
          {plan.source.layoutName} · 节奏 {plan.source.rhythm.length} 段
        </span>
      ) : null}
      {plan.model ? (
        <span>
          模型：{plan.model.displayName}（{plan.model.modelId}）· 计费：
          {billingSummary(plan.billing)}
        </span>
      ) : null}
      <PlanRanking plan={plan} />
      <code data-testid="creation-plan-request">原始请求：{JSON.stringify(plan.request)}</code>
    </div>
  )
}

function BatchQueue({ batch, busy }: { batch: CreationBatchController; busy: boolean }) {
  return (
    <ol className={styles.creationBatchQueue} data-testid="creation-batch-queue">
      {batch.entries.map((entry, index) => (
        <li
          key={entry.key}
          data-testid="creation-batch-item"
          data-index={index + 1}
          data-mode={typeof entry.request.mode === 'string' ? entry.request.mode : ''}
          data-draft-id={entry.draftId}
        >
          <span>
            {index + 1}. {entry.label}
          </span>
          <button
            type="button"
            className={styles.smallButton}
            data-testid="creation-batch-remove"
            disabled={busy}
            onClick={() => batch.remove(entry.key)}
          >
            移除
          </button>
        </li>
      ))}
    </ol>
  )
}

function BatchControls({
  batch,
  busy,
  locked,
  onAdd,
  onSubmit,
}: {
  batch: CreationBatchController
  busy: boolean
  locked: boolean
  onAdd: () => void
  onSubmit: () => void
}) {
  return (
    <div className={styles.creationActions}>
      <button
        type="button"
        data-testid="creation-batch-add"
        disabled={locked || batch.entries.length >= 30}
        onClick={onAdd}
      >
        加入批量队列
      </button>
      <button
        type="button"
        data-testid="creation-batch-clear"
        disabled={busy || batch.entries.length === 0}
        onClick={batch.clear}
      >
        清空队列
      </button>
      <button
        type="button"
        data-testid="creation-batch-submit"
        disabled={locked || batch.entries.length === 0}
        onClick={onSubmit}
      >
        {busy ? '批量处理中…' : '提交批量创作'}
      </button>
    </div>
  )
}

function BatchPanel({
  batch,
  catalog,
  busy,
  locked,
  onAdd,
  onSubmit,
}: {
  batch: CreationBatchController
  catalog: CreationCatalog
  busy: boolean
  locked: boolean
  onAdd: () => void
  onSubmit: () => void
}) {
  return (
    <div className={styles.creationBatch} data-testid="creation-batch">
      <div className={styles.creationBlockHead}>
        <strong>批量创作（最多 30 条）</strong>
        <span data-testid="creation-batch-count">队列 {batch.entries.length}/30</span>
      </div>
      {batch.entries.length === 0 ? (
        <p className={styles.note} data-testid="creation-batch-empty">
          按当前创作模式加入队列；每条保留自己的草稿、模式与所选风格顺序，提交时一次性生成并执行（自由创作仍逐条确认）。
        </p>
      ) : (
        <BatchQueue batch={batch} busy={busy} />
      )}
      <BatchControls batch={batch} busy={busy} locked={locked} onAdd={onAdd} onSubmit={onSubmit} />
      <label className={styles.checkLine}>
        <input
          type="checkbox"
          data-testid="creation-batch-enroll"
          checked={batch.enroll}
          disabled={busy}
          onChange={(event) => batch.setEnroll(event.target.checked)}
        />
        <span>完成后自动加入工程剪辑（保留成片、摘要与批次顺序）</span>
      </label>
      <p className={styles.hint}>批量共 {catalog.styles.length} 款风格图鉴，指定风格按队列内选择顺序轮换。</p>
    </div>
  )
}

function CreationDraftRow({
  book,
  draft,
  draftId,
  disabled,
  onSelect,
}: {
  book: StudioBookDetail
  draft: StudioDraft | null
  draftId: string | null
  disabled: boolean
  onSelect: (draftId: string) => void
}) {
  return (
    <div className={styles.creationDraftRow}>
      <label className={styles.field}>
        <span>制作草稿</span>
        <select
          data-testid="creation-draft-select"
          value={draftId ?? ''}
          disabled={disabled}
          onChange={(event) => onSelect(event.target.value)}
        >
          {book.drafts.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.title || '未命名草稿'} · v{entry.revision}
            </option>
          ))}
        </select>
      </label>
      <p className={styles.hint} data-testid="creation-current-draft">
        当前草稿：{draft?.title || '未命名草稿'} · v{draft?.revision ?? '-'}
        。自由创作使用当前草稿的锁定配音与书页素材。
      </p>
    </div>
  )
}

function CreationModeFields({
  catalog,
  selection,
  locked,
}: {
  catalog: CreationCatalog
  selection: CreationSelectionController
  locked: boolean
}) {
  return (
    <>
      <ModeTabs catalog={catalog} mode={selection.mode} disabled={locked} onChoose={selection.chooseMode} />
      <ModeHint mode={selection.mode} />
      {selection.mode === 'pick' ? (
        <StylePicker
          catalog={catalog}
          selected={selection.styleIds}
          disabled={locked}
          onToggle={selection.toggleStyle}
          onToggleAll={selection.toggleAllStyles}
        />
      ) : null}
      {selection.mode === 'follow' ? (
        <FollowPicker
          catalog={catalog}
          sourceExportId={selection.sourceExportId}
          disabled={locked}
          onChoose={selection.chooseSource}
        />
      ) : null}
      {selection.mode === 'free' ? (
        <>
          <FreeControls
            catalog={catalog}
            profileKey={selection.profileKey}
            brief={selection.brief}
            disabled={locked}
            onProfile={selection.chooseProfile}
            onBrief={selection.changeBrief}
          />
          <FreeSummary catalog={catalog} profileKey={selection.profileKey} />
        </>
      ) : null}
    </>
  )
}

function CreationActions({
  mode,
  busy,
  locked,
  actions,
}: {
  mode: CreationSelectionController['mode']
  busy: string | null
  locked: boolean
  actions: CreationActionsController
}) {
  const submitLabel = mode === 'free' ? '准备自由创作' : '开始创作'
  return (
    <div className={styles.creationActions}>
      <button type="button" data-testid="creation-plan" disabled={locked} onClick={actions.runPlan}>
        {busy === 'plan' ? '生成计划中…' : '预览创作计划'}
      </button>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="creation-submit"
        disabled={locked}
        onClick={actions.submitSingle}
      >
        {busy === 'create' ? '提交中…' : submitLabel}
      </button>
    </div>
  )
}

export function StudioCreationForm(props: CreationFormProps) {
  const { book, draft, canWrite, catalog, selection, feedback, batch, actions } = props
  const busy = feedback.busy !== null
  const locked = !canWrite || busy
  return (
    <div
      className={styles.creationForm}
      data-testid="creation-form"
      data-mode={selection.mode}
      data-can-write={String(canWrite)}
    >
      <CreationDraftRow
        book={book}
        draft={draft}
        draftId={selection.draftId}
        disabled={locked}
        onSelect={selection.selectDraft}
      />
      <CreationModeFields catalog={catalog} selection={selection} locked={locked} />
      <PlanPreview plan={selection.plan} catalog={catalog} />
      <CreationActions mode={selection.mode} busy={feedback.busy} locked={locked} actions={actions} />
      <BatchPanel
        batch={batch}
        catalog={catalog}
        busy={busy}
        locked={locked}
        onAdd={actions.addToBatch}
        onSubmit={actions.submitBatch}
      />
    </div>
  )
}
