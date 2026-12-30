'use client'

import { videoModelStatusText } from '../../../../../../lib/video-generation-model.ts'
import type { VideoFormDraft, VideoModelPolicy } from '../../../../../../lib/video-generation-types.ts'
import shared from './video.module.css'
import styles from './video-model.module.css'

export function NoModelsPanel() {
  return (
    <section className={shared.panel} data-testid="video-model-panel">
      <h2>视频生成模型</h2>
      <p className={shared.readonlyNote} data-testid="video-no-models">
        暂无可用的视频模型。请联系管理员检查模型授权和视频参数配置。
      </p>
    </section>
  )
}

export function ReadonlyNote() {
  return (
    <p className={shared.readonlyNote} data-testid="video-readonly-note">
      当前角色只读，可查看模型与任务结果，不能调整参数、提交生成或恢复失败任务。
    </p>
  )
}

export function MissingModelNotice() {
  return (
    <p className={shared.noticeError} data-testid="video-model-missing">
      当前草稿引用的模型未在当前账号可见列表中。
    </p>
  )
}

export function ModelSelector({
  policies,
  draft,
  disabled,
  onSelectModel,
}: {
  policies: readonly VideoModelPolicy[]
  draft: VideoFormDraft | null
  disabled: boolean
  onSelectModel: (profileKey: string) => void
}) {
  return (
    <label className={styles.field} data-video-field="">
      <span className={styles.fieldLabel}>
        视频生成模型 <small data-testid="video-model-count">{policies.length} 个模型</small>
      </span>
      <select
        className={styles.select}
        data-testid="video-model-select"
        value={draft?.profileKey ?? ''}
        disabled={disabled}
        onChange={(event) => onSelectModel(event.target.value)}
      >
        {policies.map((policy) => (
          <option key={policy.profile.profileKey} value={policy.profile.profileKey}>
            {policy.profile.displayName}
            {policies.some(
              (other) => other !== policy && other.profile.displayName === policy.profile.displayName,
            ) && '（' + policy.profile.profileKey + '）'}{' '}
            · {videoModelStatusText(policy.profile)}
          </option>
        ))}
      </select>
    </label>
  )
}

export function ReferenceTitle({ policy, draft }: { policy: VideoModelPolicy; draft: VideoFormDraft }) {
  return (
    <div>
      <h3>
        参考素材{' '}
        <small>
          {draft.references.length} / {policy.maxReferences}
        </small>
      </h3>
      {policy.resolutions &&
        policy.profile.provider !== 'jimeng' &&
        (policy.roles.includes('first_frame') || policy.roles.includes('last_frame')) && (
          <p className={shared.metaText}>首尾帧需选自适应比例，不可与普通参考混用。</p>
        )}
    </div>
  )
}

export function ratioLabel(ratio: string) {
  if (ratio === 'adaptive' || ratio === '') return '自适应'
  if (ratio === '16:9') return '横屏 16:9'
  if (ratio === '9:16') return '竖屏 9:16'
  return ratio
}

export function FormErrors({ errors }: { errors: readonly string[] }) {
  if (errors.length === 0) return null
  if (errors.length === 1 && errors[0] === '已取消本次提交，未发起生成') {
    return (
      <p role="status" className={shared.metaText}>
        {errors[0]}
      </p>
    )
  }
  return (
    <ul role="alert" className={styles.errorList} data-video-error-list="" data-testid="video-form-errors">
      {errors.map((message, index) => (
        <li key={`${index}-${message}`} data-testid="video-form-error">
          {message}
        </li>
      ))}
    </ul>
  )
}
