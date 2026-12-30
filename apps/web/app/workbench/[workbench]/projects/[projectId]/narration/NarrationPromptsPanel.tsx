'use client'

import { countUtf16Units, JM_PROMPT_BUDGET } from '../../../../../../lib/narration-prompt-parse.ts'
import type {
  JmApiLimitComparison,
  JmPromptHistoryEntry,
  JmPromptSegment,
  JmShootingMode,
  JmTask,
  JmTaskPrompts,
} from '../../../../../../lib/narration-types.ts'
import { NarrationTailFrameSection } from './NarrationTailFrameSection.tsx'
import styles from './narration.module.css'

type PromptCardProps = {
  segment: JmPromptSegment
  draft: string
  disabled: boolean
  onChange: (index: number, value: string) => void
  onReset: (index: number) => void
}

function PromptSegmentCard({ segment, draft, disabled, onChange, onReset }: PromptCardProps) {
  const length = countUtf16Units(draft)
  const over = length > JM_PROMPT_BUDGET
  const locked = disabled || !segment.editable
  return (
    <li className={styles.segmentRow} data-testid={`narration-prompt-row-${segment.index}`}>
      <div className={styles.segmentHead}>
        <strong>
          第 {segment.index} 段 · {segment.duration} 秒
        </strong>
        <span className={segment.is_custom ? styles.okBadge : styles.badge}>
          {segment.is_custom ? '自定义提示词' : '自动生成'}
        </span>
        {segment.uses_first_segment_tail_frame ? (
          <span className={styles.badge} data-testid={`narration-prompt-tail-ref-${segment.index}`}>
            引用第一段尾帧
          </span>
        ) : null}
        <span
          className={over ? styles.dangerBadge : styles.metaText}
          data-testid={`narration-prompt-count-${segment.index}`}
        >
          {length} / {JM_PROMPT_BUDGET} UTF-16
        </span>
      </div>
      <textarea
        className={styles.textarea}
        data-testid={`narration-prompt-text-${segment.index}`}
        aria-label={`第 ${segment.index} 段提示词`}
        rows={4}
        value={draft}
        disabled={locked}
        onChange={(event) => onChange(segment.index, event.target.value)}
      />
      <div className={styles.actions}>
        <button
          className={styles.ghostButton}
          type="button"
          data-testid={`narration-prompt-reset-${segment.index}`}
          disabled={locked || !segment.is_custom}
          onClick={() => onReset(segment.index)}
        >
          恢复自动提示词
        </button>
        <span className={styles.metaText}>
          {over
            ? `已超出 ${length - JM_PROMPT_BUDGET} 个 UTF-16 单元，保存将被拒绝并保留旧值`
            : `剩余 ${JM_PROMPT_BUDGET - length} 个 UTF-16 单元`}
        </span>
      </div>
    </li>
  )
}

function LimitsSummary({ limits }: { limits: JmApiLimitComparison }) {
  return (
    <div className={styles.promptSubCard} data-testid="narration-prompt-limits">
      <div className={styles.subHead}>
        <h4>约束与 API 限制对照</h4>
        <span className={styles.badge}>
          真实 API {limits.live_api.status === 'unverified' ? '待联调核验' : '已核验'}
        </span>
      </div>
      <p className={styles.metaText}>
        本地：{limits.local.min_duration_sec}～{limits.local.max_duration_sec} 秒整秒 · 安全上限{' '}
        {limits.local.prompt_max_utf16} UTF-16（网页上限 {limits.local.provider_web_max_utf16}）· 尾帧至少{' '}
        {limits.local.tail_frame_min_width}×{limits.local.tail_frame_min_height}{' '}
        {limits.local.tail_frame_format.toUpperCase()}
      </p>
      <p className={styles.metaText}>
        仓内模拟器：{limits.simulator.min_duration_sec}～{limits.simulator.max_duration_sec} 秒整秒 ·
        提示词无长度上限 · 480p {limits.simulator.portrait_480p_pixels.join('×')} / 720p{' '}
        {limits.simulator.portrait_720p_pixels.join('×')}
      </p>
      <ul className={styles.compactList}>
        {limits.differences.map((diff, index) => (
          <li key={index}>{diff}</li>
        ))}
      </ul>
    </div>
  )
}

function HistoryList({ history }: { history: readonly JmPromptHistoryEntry[] }) {
  if (history.length === 0) return null
  return (
    <div className={styles.promptSubCard} data-testid="narration-prompt-history">
      <h4>提示词修改历史（最近 {history.length} 条）</h4>
      <ul className={styles.compactList}>
        {history.slice(0, 8).map((entry, idx) => (
          <li key={`${entry.version}-${entry.segmentIndex}-${idx}`}>
            v{entry.version} · 第 {entry.segmentIndex} 段 ·{' '}
            {entry.reason === 'reset' ? '恢复自动提示词' : '自定义修改'} · {entry.at}
          </li>
        ))}
      </ul>
    </div>
  )
}

type NarrationPromptsPanelProps = {
  styleLocked: boolean
  currentTask: JmTask | null
  promptLoadError: string | null
  refreshPrompts: () => void
  prompts: JmTaskPrompts | null
  shootingMode: JmShootingMode
  wardrobe: string
  promptDrafts: Record<number, string>
  previewUrl: string | null
  disabled: boolean
  onShootingModeChange: (mode: JmShootingMode) => void
  onWardrobeChange: (value: string) => void
  onPromptDraftChange: (index: number, value: string) => void
  onResetSegmentPrompt: (index: number) => void
  onSavePrompts: () => void
  onUploadFirstSegment: (file: File) => void
  onExtractTailFrame: () => void
}

function PromptStyleFields(props: {
  tour: boolean
  shootingMode: JmShootingMode
  wardrobe: string
  effectiveWardrobe: string
  disabled: boolean
  onShootingModeChange: (mode: JmShootingMode) => void
  onWardrobeChange: (value: string) => void
}) {
  return (
    <div className={styles.twoColumns}>
      {!props.tour && (
        <label className={styles.field}>
          <span>拍摄机位 / 运镜</span>
          <select
            className={styles.select}
            data-testid="narration-shooting-mode"
            value={props.shootingMode}
            disabled={props.disabled}
            onChange={(event) => props.onShootingModeChange(event.target.value as JmShootingMode)}
          >
            <option value="tripod">固定机位（一镜到底）</option>
            <option value="selfie">手机手持自拍</option>
          </select>
        </label>
      )}
      <label className={styles.field}>
        <span>目标服装</span>
        <input
          className={styles.input}
          data-testid="narration-wardrobe"
          placeholder={props.effectiveWardrobe}
          value={props.wardrobe}
          disabled={props.disabled}
          onChange={(event) => props.onWardrobeChange(event.target.value)}
        />
      </label>
    </div>
  )
}

function PromptSegmentsBody({
  prompts,
  promptDrafts,
  disabled,
  onChange,
  onReset,
}: {
  prompts: JmTaskPrompts
  promptDrafts: Record<number, string>
  disabled: boolean
  onChange: (index: number, value: string) => void
  onReset: (index: number) => void
}) {
  if (prompts.segments.length === 0) {
    return <p className={styles.metaText}>请先规划或添加分段后再编辑逐段提示词。</p>
  }
  return (
    <ol className={styles.segmentList} data-testid="narration-prompt-list">
      {prompts.segments.map((segment) => (
        <PromptSegmentCard
          key={segment.index}
          segment={segment}
          draft={promptDrafts[segment.index] ?? segment.prompt}
          disabled={disabled}
          onChange={onChange}
          onReset={onReset}
        />
      ))}
    </ol>
  )
}

function PromptLoadState(props: NarrationPromptsPanelProps) {
  const { currentTask } = props
  return (
    <div className={styles.sectionBlock} data-testid="narration-prompts-panel">
      <div className={styles.subHead}>
        <h3>{currentTask?.kind === 'tour' ? '场景带看与镜头提示词' : '连续口播与镜头提示词'}</h3>
      </div>
      {currentTask && props.promptLoadError ? (
        <>
          <p className={styles.noticeError} role="alert">
            提示词加载失败。{props.promptLoadError}
          </p>
          <button className={styles.ghostButton} type="button" onClick={props.refreshPrompts}>
            重新加载提示词
          </button>
        </>
      ) : (
        <p className={styles.metaText}>
          {currentTask
            ? '正在加载提示词…'
            : '保存草稿并生成分段后，可查看与编辑每段提示词、运镜、服装与首段 PNG 尾帧缓存。'}
        </p>
      )}
    </div>
  )
}

export function NarrationPromptsPanel(props: NarrationPromptsPanelProps) {
  const { currentTask, prompts, disabled } = props
  if (!currentTask || !prompts) return <PromptLoadState {...props} />
  return (
    <div className={styles.sectionBlock} data-testid="narration-prompts-panel">
      <div className={styles.subHead}>
        <h3>{currentTask?.kind === 'tour' ? '场景带看与镜头提示词' : '连续口播与镜头提示词'}</h3>
        <span className={styles.metaText}>{prompts.segments.length} 段</span>
      </div>
      <PromptStyleFields
        tour={currentTask.kind === 'tour'}
        shootingMode={props.shootingMode}
        wardrobe={props.wardrobe}
        effectiveWardrobe={prompts.effective_wardrobe}
        disabled={disabled || props.styleLocked}
        onShootingModeChange={props.onShootingModeChange}
        onWardrobeChange={props.onWardrobeChange}
      />
      <PromptSegmentsBody
        prompts={prompts}
        promptDrafts={props.promptDrafts}
        disabled={disabled}
        onChange={props.onPromptDraftChange}
        onReset={props.onResetSegmentPrompt}
      />
      <div className={styles.actions}>
        <button
          className={styles.ghostButton}
          type="button"
          data-testid="narration-prompts-save"
          disabled={disabled}
          onClick={props.onSavePrompts}
        >
          保存提示词与拍摄约束
        </button>
      </div>
      <NarrationTailFrameSection
        tailFrame={prompts.tail_frame}
        previewUrl={props.previewUrl}
        disabled={disabled}
        onUploadFirstSegment={props.onUploadFirstSegment}
        onExtractTailFrame={props.onExtractTailFrame}
      />
      <LimitsSummary limits={prompts.limits} />
      <HistoryList history={prompts.prompt_history} />
    </div>
  )
}
