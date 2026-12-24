'use client'

import { useState } from 'react'
import {
  authorizationLabel,
  type ModelAdminProfile,
  type ModelVersion,
} from '../../../../lib/model-settings-model.ts'
import { ConfigSummary } from './ConfigSummary.tsx'
import { ModelProfileForm, type ProfileFormSubmission } from './ModelProfileForm.tsx'
import { ModelVersionList } from './ModelVersionList.tsx'
import styles from './ModelSettingsPanel.module.css'

type CardProps = {
  profile: ModelAdminProfile
  editing: boolean
  busy: boolean
  versions: readonly ModelVersion[] | undefined
  onEdit: () => void
  onCancelEdit: () => void
  onSave: (submission: ProfileFormSubmission) => void
  onPublish: (summary: string | null) => void
  onRollback: (target: number, summary: string) => void
  onToggleEnabled: () => void
  onToggleAuthorization: () => void
  onToggleVersions: () => void
}

function VersionBadge({ profile }: { profile: ModelAdminProfile }) {
  if (profile.publishedVersion === null) return <span className={styles.warnBadge}>未发布</span>
  return <span className={styles.okBadge}>当前 v{profile.publishedVersion}</span>
}

function EnabledBadge({ enabled }: { enabled: boolean }) {
  return enabled ? (
    <span className={styles.okBadge}>已启用</span>
  ) : (
    <span className={styles.dangerBadge}>已停用</span>
  )
}

function AuthorizationBadge({ profile }: { profile: ModelAdminProfile }) {
  const label = authorizationLabel(profile.authorization)
  const tone =
    profile.authorization.state === 'revoked'
      ? styles.dangerBadge
      : profile.authorization.authorized
        ? styles.okBadge
        : styles.warnBadge
  return <span className={tone}>授权{label}</span>
}

function ProfileHeader({ profile }: { profile: ModelAdminProfile }) {
  return (
    <div className={styles.profileHead}>
      <div>
        <h3 data-testid="model-profile-name">{profile.displayName}</h3>
        <p className={styles.metaText}>
          <code className={styles.code}>{profile.profileKey}</code> · 用途 {profile.purpose}
        </p>
      </div>
      <div className={styles.row}>
        <VersionBadge profile={profile} />
        <EnabledBadge enabled={profile.enabled} />
        <AuthorizationBadge profile={profile} />
      </div>
    </div>
  )
}

function PublishControls({
  profile,
  summary,
  busy,
  onSummaryChange,
  onPublish,
}: {
  profile: ModelAdminProfile
  summary: string
  busy: boolean
  onSummaryChange: (value: string) => void
  onPublish: () => void
}) {
  return (
    <div className={styles.inlineForm}>
      <label className={`${styles.field} ${styles.grow}`}>
        <span>变更说明</span>
        <input
          className={styles.input}
          data-testid={`model-profile-summary-${profile.profileKey}`}
          value={summary}
          disabled={busy}
          maxLength={500}
          placeholder="发布或回退时记录"
          onChange={(event) => onSummaryChange(event.target.value)}
        />
      </label>
      <button
        className={styles.primaryButton}
        data-testid={`model-profile-publish-${profile.profileKey}`}
        type="button"
        disabled={busy}
        onClick={onPublish}
      >
        发布新版本
      </button>
    </div>
  )
}

type ProfileHandlers = {
  onEdit: () => void
  onToggleEnabled: () => void
  onToggleAuthorization: () => void
  onToggleVersions: () => void
}

function ProfileActionButtons({
  profile,
  busy,
  handlers,
}: {
  profile: ModelAdminProfile
  busy: boolean
  handlers: ProfileHandlers
}) {
  const key = profile.profileKey
  const active = profile.authorization.state === 'active'
  const items = [
    { label: '编辑草稿', testId: `model-profile-edit-${key}`, tone: styles.button, onClick: handlers.onEdit },
    {
      label: profile.enabled ? '停用' : '启用',
      testId: `model-profile-toggle-${key}`,
      tone: profile.enabled ? styles.dangerButton : styles.button,
      onClick: handlers.onToggleEnabled,
    },
    {
      label: active ? '撤销授权' : '恢复授权',
      testId: `model-profile-authorization-${key}`,
      tone: active ? styles.dangerButton : styles.button,
      onClick: handlers.onToggleAuthorization,
    },
    {
      label: '版本历史',
      testId: `model-profile-versions-${key}`,
      tone: styles.button,
      onClick: handlers.onToggleVersions,
    },
  ]
  return (
    <div className={styles.actions}>
      {items.map((item) => (
        <button
          key={item.testId}
          className={item.tone}
          data-testid={item.testId}
          type="button"
          disabled={busy}
          onClick={item.onClick}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

function ProfileActions({
  profile,
  busy,
  summary,
  onSummaryChange,
  handlers,
  onPublish,
}: {
  profile: ModelAdminProfile
  busy: boolean
  summary: string
  onSummaryChange: (value: string) => void
  handlers: ProfileHandlers
  onPublish: () => void
}) {
  return (
    <>
      <PublishControls
        profile={profile}
        summary={summary}
        busy={busy}
        onSummaryChange={onSummaryChange}
        onPublish={onPublish}
      />
      <ProfileActionButtons profile={profile} busy={busy} handlers={handlers} />
    </>
  )
}

function EditForm({
  profile,
  busy,
  onSave,
  onCancel,
}: {
  profile: ModelAdminProfile
  busy: boolean
  onSave: (submission: ProfileFormSubmission) => void
  onCancel: () => void
}) {
  return (
    <ModelProfileForm
      mode="edit"
      profileKey={profile.profileKey}
      initialConfig={profile.draft}
      busy={busy}
      onSubmit={(submission) => onSave(submission)}
      onCancel={onCancel}
    />
  )
}

export function ModelProfileCard(props: CardProps) {
  const { profile, editing, busy, versions, onEdit, onCancelEdit, onSave } = props
  const [summary, setSummary] = useState('')
  const onRollback = (target: number) => {
    const text = summary.trim() || `回退到 v${target}`
    props.onRollback(target, text)
  }
  return (
    <article
      className={styles.profileCard}
      data-testid="model-profile-card"
      data-profile-key={profile.profileKey}
      data-purpose={profile.purpose}
      data-published-version={profile.publishedVersion === null ? '' : String(profile.publishedVersion)}
      data-enabled={String(profile.enabled)}
      data-authorization={profile.authorization.state}
    >
      <ProfileHeader profile={profile} />
      <ConfigSummary config={profile.draft} />
      <ProfileActions
        profile={profile}
        busy={busy}
        summary={summary}
        onSummaryChange={setSummary}
        handlers={{
          onEdit,
          onToggleEnabled: props.onToggleEnabled,
          onToggleAuthorization: props.onToggleAuthorization,
          onToggleVersions: props.onToggleVersions,
        }}
        onPublish={() => props.onPublish(summary.trim() ? summary.trim() : null)}
      />
      {editing ? <EditForm profile={profile} busy={busy} onSave={onSave} onCancel={onCancelEdit} /> : null}
      {versions === undefined ? null : (
        <ModelVersionList
          versions={versions}
          publishedVersion={profile.publishedVersion}
          busy={busy}
          onRollback={onRollback}
        />
      )}
    </article>
  )
}
