'use client'

import type { StudioDraft, StudioLayout, StudioScene } from '../../../../../../lib/book-studio-client.ts'
import { layoutLabel, secondsOf } from './book-studio-format.ts'
import styles from './book-studio.module.css'
import previewStyles from './preview.module.css'
import statusStyles from './status.module.css'

function SceneList({ scenes, fps }: { scenes: StudioScene[]; fps: number }) {
  return (
    <ol className={previewStyles.sceneList} data-testid="book-studio-scenes">
      {scenes.map((scene, index) => (
        <li
          key={scene.id}
          data-testid="book-studio-scene"
          data-index={index}
          data-motion={scene.motion}
          data-page={scene.page}
        >
          <strong>
            <span className={styles.unit}>第 {scene.page} 页</span> · {scene.title}
          </strong>
          <span>
            <span className={styles.unit}>
              {secondsOf(scene.from, fps)}–{secondsOf(scene.to, fps)}
            </span>{' '}
            · {scene.motion}
            {scene.motionCue ? ' · 叠加 ' + scene.motionCue.name + ' · ' + scene.motionCue.id : null}
          </span>
        </li>
      ))}
    </ol>
  )
}

type LayoutCardProps = {
  layout: StudioLayout
  selected: boolean
  approved: boolean
  busy: string | null
  canWrite: boolean
  onChoose: (option: number) => void
  onOpenPreview: (option: number) => void
}

type LayoutPanelProps = {
  draft: StudioDraft
  layoutStale: boolean
  chosenOption: number | null
  chosenLayout: StudioLayout | null
  busy: string | null
  canWrite: boolean
  onChoose: (option: number) => void
  onGenerate: () => void
  onApprove: (option: number) => void
  onOpenPreview: (option: number) => void
}

function LayoutCard({
  layout,
  selected,
  approved,
  busy,
  canWrite,
  onChoose,
  onOpenPreview,
}: LayoutCardProps) {
  return (
    <article
      className={previewStyles.layoutCard}
      data-testid="book-studio-layout"
      data-option={layout.option}
      data-selected={String(selected)}
      data-approved={String(approved)}
    >
      {layout.previewUrl ? (
        <button
          type="button"
          className={previewStyles.previewButton}
          data-testid="book-studio-open-layout-preview"
          data-option={layout.option}
          aria-label={`放大查看${layout.label}预览`}
          onClick={() => onOpenPreview(layout.option)}
        >
          <img
            className={previewStyles.layoutPreview}
            data-testid="book-studio-layout-preview"
            data-option={layout.option}
            src={layout.previewUrl}
            alt={`${layout.label}预览`}
          />
          <span aria-hidden="true">放大</span>
        </button>
      ) : (
        <div className={previewStyles.previewFallback}>暂无预览图</div>
      )}
      <strong>{layout.label}</strong>
      <div className={previewStyles.swatches}>
        <span style={{ background: layout.palette.bg }} title="背景" />
        <span style={{ background: layout.palette.ink }} title="正文" />
        <span style={{ background: layout.palette.accent }} title="强调" />
        <span style={{ background: layout.palette.paper }} title="卡片" />
      </div>
      <button
        type="button"
        className={selected ? 'os-button os-button--primary' : 'os-button os-button--secondary'}
        data-testid="book-studio-choose-layout"
        data-option={layout.option}
        aria-pressed={selected}
        disabled={busy !== null || !canWrite}
        onClick={() => onChoose(layout.option)}
      >
        {selected ? '已选择该排版' : '选择此排版'}
      </button>
    </article>
  )
}

function LayoutsGrid({
  draft,
  chosenOption,
  busy,
  canWrite,
  onChoose,
  onOpenPreview,
}: {
  draft: StudioDraft
  chosenOption: number | null
  busy: string | null
  canWrite: boolean
  onChoose: (option: number) => void
  onOpenPreview: (option: number) => void
}) {
  return (
    <div className={previewStyles.layoutGrid} data-testid="book-studio-layouts">
      {draft.layouts.map((layout) => (
        <LayoutCard
          key={`${layout.option}-${draft.layoutVersion ?? ''}`}
          layout={layout}
          selected={chosenOption === layout.option}
          approved={draft.approved?.option === layout.option}
          busy={busy}
          canWrite={canWrite}
          onChoose={onChoose}
          onOpenPreview={onOpenPreview}
        />
      ))}
    </div>
  )
}

function LayoutHeader({
  reference,
  busy,
  canGenerate,
  onGenerate,
}: {
  busy: string | null
  reference: boolean
  canGenerate: boolean
  onGenerate: () => void
}) {
  return (
    <div className={styles.cardHead}>
      <div>
        <h3>{reference ? '参考片分镜预览' : '三套排版选一'}</h3>
        <p className={styles.hint}>
          {reference ? '三张预览来自同一套镜头规划，确认后按完整配音渲染。' : '确认选镜、字幕和配色后出片。'}
        </p>
      </div>
      <button
        type="button"
        className="os-button os-button--primary"
        data-testid="book-studio-generate-layouts"
        disabled={busy !== null || !canGenerate}
        onClick={onGenerate}
      >
        {busy === 'layouts' ? '生成预览中…' : reference ? '生成分镜预览' : '生成三套排版'}
      </button>
    </div>
  )
}

function ChoiceSummary({ draft, layout }: { draft: StudioDraft; layout: StudioLayout }) {
  const scene = draft.scenes.find(({ from, to }) => from <= layout.frame && layout.frame < to)
  const fps = draft.locked?.fps
  return (
    <p className={previewStyles.choiceSummary} data-testid="book-studio-choice-summary" aria-live="polite">
      <strong>{layout.label}</strong>
      <span>稿件 v{draft.revision}</span>
      {scene && <span>第 {scene.page} 页</span>}
      <span>
        预览帧 {layout.frame}
        {fps ? ' · ' + secondsOf(layout.frame, fps) : ''}
      </span>
    </p>
  )
}

function ApproveBar({
  draft,
  chosenOption,
  chosenLayout,
  busy,
  canWrite,
  onApprove,
}: {
  draft: StudioDraft
  chosenOption: number | null
  chosenLayout: StudioLayout | null
  busy: string | null
  canWrite: boolean
  onApprove: (option: number) => void
}) {
  const approve = (): void => {
    if (chosenOption !== null) onApprove(chosenOption)
  }
  return (
    <div className={previewStyles.approvalBox}>
      <div className={previewStyles.approval}>
        {chosenLayout && <ChoiceSummary draft={draft} layout={chosenLayout} />}
        <button
          type="button"
          className="os-button os-button--primary"
          data-testid="book-studio-approve"
          disabled={busy !== null || !canWrite || chosenLayout === null || draft.layouts.length !== 3}
          onClick={approve}
        >
          {busy === 'approve' ? '确认中…' : '确认所选排版'}
        </button>
      </div>
      {draft.approved ? (
        <p
          className={statusStyles.approvedNote}
          data-testid="book-studio-approved"
          data-option={draft.approved.option}
          data-revision={draft.approved.revision}
          data-layout-version={draft.approved.layoutVersion}
        >
          已确认：{draft.layouts[draft.approved.option]?.label ?? layoutLabel(draft.approved.option)} · 修订 v
          {draft.approved.revision}
        </p>
      ) : (
        <p className={styles.note} data-testid="book-studio-not-approved">
          尚未确认排版，当前版本不能渲染发布。
        </p>
      )}
    </div>
  )
}

export function LayoutPanel({
  draft,
  layoutStale,
  chosenOption,
  chosenLayout,
  busy,
  canWrite,
  onChoose,
  onGenerate,
  onApprove,
  onOpenPreview,
}: LayoutPanelProps) {
  const canGenerate = canWrite && draft.locked !== null && !layoutStale
  return (
    <div className={`${styles.subPanel} ${styles.layoutSurface}`} data-testid="book-studio-layout-panel">
      <LayoutHeader
        reference={Boolean(draft.referenceVideo)}
        busy={busy}
        canGenerate={canGenerate}
        onGenerate={onGenerate}
      />
      {layoutStale ? (
        <p className={statusStyles.warning} data-testid="book-studio-layout-stale">
          文案或配音已变化，原排版预览与确认已失效，请重新生成排版。
        </p>
      ) : null}
      {draft.layouts.length > 0 ? (
        <LayoutsGrid
          draft={draft}
          chosenOption={chosenOption}
          busy={busy}
          canWrite={canWrite}
          onChoose={onChoose}
          onOpenPreview={onOpenPreview}
        />
      ) : (
        <p className={styles.note} data-testid="book-studio-no-layouts">
          {draft.locked ? '生成排版后，在这里选镜。' : '先绑定配音并锁定字幕。'}
        </p>
      )}
      {draft.scenes.length > 0 ? <SceneList scenes={draft.scenes} fps={draft.locked?.fps ?? 30} /> : null}
      <ApproveBar
        draft={draft}
        chosenOption={chosenOption}
        chosenLayout={chosenLayout}
        busy={busy}
        canWrite={canWrite}
        onApprove={onApprove}
      />
    </div>
  )
}
