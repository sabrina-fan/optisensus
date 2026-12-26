'use client'

import {
  IMAGE_ASPECT_RATIOS,
  IMAGE_CREATION_MAX_COUNT,
  imageGenerationProfiles,
} from '../../../lib/image-creation-model.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import type { ImageCreationController } from './use-image-creation-workspace.ts'
import styles from './ImageCreation.module.css'

function profileLabel(profile: ModelCapability): string {
  const status = profile.available ? '' : '（不可用）'
  return `${profile.displayName} · ${profile.profileKey}${status}`
}

function ModelSelect({
  controller,
  profiles,
  disabled,
}: {
  controller: ImageCreationController
  profiles: readonly ModelCapability[]
  disabled: boolean
}) {
  return (
    <>
      <label className={styles.fieldLabel} htmlFor="image-profile">
        图片模型
      </label>
      <select
        id="image-profile"
        className={styles.selectFull}
        data-testid="image-profile-select"
        value={controller.draft.profileKey}
        onChange={(event) => controller.updateDraft({ profileKey: event.target.value })}
        disabled={disabled || profiles.length === 0}
      >
        {profiles.length === 0 ? (
          <option value="">{controller.capabilitiesLoading ? '正在加载模型…' : '暂无图片生成模型'}</option>
        ) : null}
        {profiles.map((profile) => (
          <option key={profile.profileKey} value={profile.profileKey}>
            {profileLabel(profile)}
          </option>
        ))}
      </select>
    </>
  )
}

function ProfileMeta({
  controller,
  profile,
}: {
  controller: ImageCreationController
  profile: ModelCapability | undefined
}) {
  if (controller.capabilitiesLoading) return <p className={styles.fieldHint}>正在读取模型能力与参数声明…</p>
  if (!profile)
    return <p className={styles.fieldHint}>没有声明 generation.image 能力的 media.generate 模型。</p>
  const hasPrompt = profile.parameters.prompt?.type === 'string'
  return (
    <div
      className={styles.profileMeta}
      data-testid="image-profile-meta"
      data-available={String(profile.available)}
    >
      <span>
        {profile.provider} / {profile.modelId} · v{profile.configVersion}
      </span>
      {!profile.available ? (
        <span className={styles.warningText}>不可用原因：{profile.unavailableReason ?? '未授权'}</span>
      ) : null}
      {!hasPrompt ? (
        <span className={styles.warningText} data-testid="image-profile-prompt-warning">
          该模型未声明字符串 prompt 参数，派发前会拦截
        </span>
      ) : null}
    </div>
  )
}

function RatioSelect({ controller, disabled }: { controller: ImageCreationController; disabled: boolean }) {
  if (controller.draft.panorama) return <span className={styles.fieldLabel}>比例 2:1 全景</span>
  return (
    <label className={styles.fieldLabel} htmlFor="image-ratio">
      比例
      <select
        id="image-ratio"
        className={styles.selectFull}
        data-testid="image-aspect-ratio-select"
        value={controller.draft.aspectRatio}
        onChange={(event) => controller.updateDraft({ aspectRatio: event.target.value })}
        disabled={disabled}
      >
        {IMAGE_ASPECT_RATIOS.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function CountInput({ controller, disabled }: { controller: ImageCreationController; disabled: boolean }) {
  return (
    <label className={styles.fieldLabel} htmlFor="image-count">
      数量（1–{IMAGE_CREATION_MAX_COUNT}）
      <input
        id="image-count"
        className={styles.input}
        data-testid="image-count-input"
        type="text"
        inputMode="numeric"
        value={controller.draft.countInput}
        onChange={(event) => controller.updateDraft({ countInput: event.target.value })}
        disabled={disabled}
      />
    </label>
  )
}

export function ImageCreationOptionsPanel({ controller }: { controller: ImageCreationController }) {
  const profiles = imageGenerationProfiles(controller.capabilities)
  const profile = profiles.find((item) => item.profileKey === controller.draft.profileKey)
  const disabled = !controller.canWrite || controller.busy
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>模型、比例与数量</h2>
      </div>
      <ModelSelect controller={controller} profiles={profiles} disabled={disabled} />
      <ProfileMeta controller={controller} profile={profile} />
      <div className={styles.optionsGrid}>
        <RatioSelect controller={controller} disabled={disabled} />
        <CountInput controller={controller} disabled={disabled} />
      </div>
    </section>
  )
}
