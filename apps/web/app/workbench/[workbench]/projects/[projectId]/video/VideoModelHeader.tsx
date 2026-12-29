'use client'

import { videoModelStatusText } from '../../../../../../lib/video-generation-model.ts'
import type { VideoFormDraft, VideoModelPolicy } from '../../../../../../lib/video-generation-types.ts'
import styles from './video.module.css'

export function NoModelsPanel() {
  return (
    <section className={styles.panel} data-testid="video-model-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>生成参数</h2>
          <p className={styles.metaText}>这里只显示已授权的视频模型。</p>
        </div>
      </div>
      <p className={styles.readonlyNote} data-testid="video-no-models">
        暂无可用的视频模型。请联系管理员检查模型授权和视频参数配置。
      </p>
    </section>
  )
}

export function PanelHeader({ count }: { count: number }) {
  return (
    <div className={styles.panelHead}>
      <div>
        <h2>生成参数</h2>
      </div>
      <span className={styles.badge} data-testid="video-model-count">
        {count} 个模型
      </span>
    </div>
  )
}

export function ReadonlyNote() {
  return (
    <p className={styles.readonlyNote} data-testid="video-readonly-note">
      当前角色只读，可查看模型与任务结果，不能调整参数、提交生成或恢复失败任务。
    </p>
  )
}

export function MissingModelNotice() {
  return (
    <p className={styles.noticeError} data-testid="video-model-missing">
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
    <label className={styles.field}>
      <span className={styles.fieldLabel}>视频生成模型</span>
      <select
        className={styles.select}
        data-testid="video-model-select"
        value={draft?.profileKey ?? ''}
        disabled={disabled}
        onChange={(event) => onSelectModel(event.target.value)}
      >
        {policies.map((policy) => (
          <option key={policy.profile.profileKey} value={policy.profile.profileKey}>
            {policy.profile.displayName}（{policy.profile.profileKey}）·{' '}
            {videoModelStatusText(policy.profile)}
          </option>
        ))}
      </select>
    </label>
  )
}
