'use client'

import { useState } from 'react'
import {
  createAdminProfile,
  fetchModelVersions,
  publishAdminProfile,
  rollbackAdminProfile,
  setAdminProfileAuthorization,
  setAdminProfileEnabled,
  updateAdminDraft,
} from '../../../../lib/model-settings-client.ts'
import type {
  ModelAdminProfile,
  ModelCredential,
  ModelVersion,
} from '../../../../lib/model-settings-model.ts'
import { ModelProfileCard } from './ModelProfileCard.tsx'
import { ModelProfileForm, type ProfileFormSubmission } from './ModelProfileForm.tsx'
import styles from './ModelSettingsPanel.module.css'
import { errorMessage, uniquePurposes, type ModelNotice } from './model-settings-ui.ts'

type Props = {
  base: string
  profiles: readonly ModelAdminProfile[]
  credentials: readonly ModelCredential[]
  onRefresh: () => Promise<void>
  onNotice: (notice: ModelNotice | null) => void
}

function CredentialsTable({ credentials }: { credentials: readonly ModelCredential[] }) {
  if (credentials.length === 0) {
    return (
      <p className={styles.metaText} data-testid="model-credentials-empty">
        暂无已接入凭据元数据。
      </p>
    )
  }
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table} data-testid="model-credentials">
        <thead>
          <tr>
            <th>凭据别名</th>
            <th>供应商</th>
            <th>模式</th>
            <th>状态</th>
            <th>指纹</th>
          </tr>
        </thead>
        <tbody>
          {credentials.map((credential) => (
            <tr key={credential.alias} data-testid="model-credential-row" data-alias={credential.alias}>
              <td>
                <code className={styles.code}>{credential.alias}</code>
              </td>
              <td>{credential.provider}</td>
              <td>{credential.mode}</td>
              <td>{credential.status === 'active' ? '启用' : '撤销'}</td>
              <td>
                <code className={styles.code}>{credential.fingerprint}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ProfileGrid({
  profiles,
  editingKey,
  busy,
  expandedKey,
  versions,
  actions,
}: {
  profiles: readonly ModelAdminProfile[]
  editingKey: string | null
  busy: boolean
  expandedKey: string | null
  versions: Record<string, ModelVersion[]>
  actions: {
    onEdit: (key: string) => void
    onCancelEdit: () => void
    onSave: (profileKey: string, submission: ProfileFormSubmission) => void
    onPublish: (profile: ModelAdminProfile, summary: string | null) => void
    onRollback: (profile: ModelAdminProfile, target: number, summary: string) => void
    onToggleEnabled: (profile: ModelAdminProfile) => void
    onToggleAuthorization: (profile: ModelAdminProfile) => void
    onToggleVersions: (profile: ModelAdminProfile) => void
  }
}) {
  if (profiles.length === 0) {
    return (
      <p className={styles.metaText} data-testid="model-profile-empty">
        当前筛选暂无模型配置。
      </p>
    )
  }
  return (
    <div className={styles.grid}>
      {profiles.map((profile) => (
        <ModelProfileCard
          key={profile.profileKey}
          profile={profile}
          editing={editingKey === profile.profileKey}
          busy={busy}
          versions={expandedKey === profile.profileKey ? versions[profile.profileKey] : undefined}
          onEdit={() => actions.onEdit(profile.profileKey)}
          onCancelEdit={actions.onCancelEdit}
          onSave={(submission) => actions.onSave(profile.profileKey, submission)}
          onPublish={(summary) => actions.onPublish(profile, summary)}
          onRollback={(target, summary) => actions.onRollback(profile, target, summary)}
          onToggleEnabled={() => actions.onToggleEnabled(profile)}
          onToggleAuthorization={() => actions.onToggleAuthorization(profile)}
          onToggleVersions={() => actions.onToggleVersions(profile)}
        />
      ))}
    </div>
  )
}

function AdminToolbar({
  purposes,
  purposeFilter,
  creating,
  busy,
  onPurposeChange,
  onToggleCreate,
}: {
  purposes: readonly string[]
  purposeFilter: string
  creating: boolean
  busy: boolean
  onPurposeChange: (value: string) => void
  onToggleCreate: () => void
}) {
  return (
    <div className={styles.inlineForm}>
      <label className={styles.field}>
        <span>按用途筛选</span>
        <select
          className={styles.select}
          data-testid="model-admin-purpose-filter"
          value={purposeFilter}
          onChange={(event) => onPurposeChange(event.target.value)}
        >
          <option value="">全部用途</option>
          {purposes.map((purpose) => (
            <option key={purpose} value={purpose}>
              {purpose}
            </option>
          ))}
        </select>
      </label>
      <button
        className={styles.primaryButton}
        data-testid="model-profile-create-toggle"
        type="button"
        disabled={busy}
        onClick={onToggleCreate}
      >
        {creating ? '收起新建表单' : '新建模型配置'}
      </button>
    </div>
  )
}

type Runner = (operation: () => Promise<void>) => Promise<void>

function useRunner(setBusy: (busy: boolean) => void, onNotice: (notice: ModelNotice | null) => void): Runner {
  return async (operation) => {
    setBusy(true)
    try {
      await operation()
    } catch (error) {
      onNotice({ tone: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }
}

function useVersionsState(base: string, run: Runner) {
  const [versions, setVersions] = useState<Record<string, ModelVersion[]>>({})
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  function updateVersions(key: string, list: ModelVersion[]): void {
    setVersions((previous) => ({ ...previous, [key]: list }))
  }

  async function refreshOpen(profileKey: string): Promise<void> {
    if (expandedKey !== profileKey) return
    updateVersions(profileKey, await fetchModelVersions(base, profileKey))
  }

  async function toggle(profile: ModelAdminProfile): Promise<void> {
    if (expandedKey === profile.profileKey) {
      setExpandedKey(null)
      return
    }
    await run(async () => {
      updateVersions(profile.profileKey, await fetchModelVersions(base, profile.profileKey))
      setExpandedKey(profile.profileKey)
    })
  }

  return { versions, expandedKey, refreshOpen, toggle }
}

function useDraftActions(
  base: string,
  run: Runner,
  onRefresh: () => Promise<void>,
  onNotice: (notice: ModelNotice | null) => void,
) {
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  function create(submission: ProfileFormSubmission): void {
    const profileKey = submission.profileKey ?? ''
    const purpose = submission.purpose ?? ''
    void run(async () => {
      await createAdminProfile(base, {
        profileKey,
        purpose,
        ...(submission.displayName ? { displayName: submission.displayName } : {}),
        config: submission.config,
      })
      onNotice({ tone: 'ok', text: `已创建模型配置 ${profileKey}` })
      setCreating(false)
      setEditingKey(null)
      await onRefresh()
    })
  }

  function save(profileKey: string, submission: ProfileFormSubmission): void {
    void run(async () => {
      await updateAdminDraft(base, profileKey, submission.config)
      onNotice({ tone: 'ok', text: `已保存草稿 ${profileKey}` })
      setEditingKey(null)
      await onRefresh()
    })
  }

  return {
    creating,
    toggleCreating: () => setCreating((value) => !value),
    closeCreate: () => setCreating(false),
    editingKey,
    edit: setEditingKey,
    cancelEdit: () => setEditingKey(null),
    create,
    save,
  }
}

function usePublishActions(
  base: string,
  run: Runner,
  onRefresh: () => Promise<void>,
  onNotice: (notice: ModelNotice | null) => void,
  versions: ReturnType<typeof useVersionsState>,
) {
  function publish(profile: ModelAdminProfile, summary: string | null): void {
    void run(async () => {
      const result = await publishAdminProfile(base, profile.profileKey, summary)
      onNotice({ tone: 'ok', text: `已发布 ${profile.profileKey} v${result.version.version}` })
      await versions.refreshOpen(profile.profileKey)
      await onRefresh()
    })
  }

  function rollback(profile: ModelAdminProfile, target: number, summary: string): void {
    void run(async () => {
      const result = await rollbackAdminProfile(base, profile.profileKey, target, summary)
      onNotice({
        tone: 'ok',
        text: `已回退 ${profile.profileKey}，生成 v${result.version.version}`,
      })
      await versions.refreshOpen(profile.profileKey)
      await onRefresh()
    })
  }

  return { publish, rollback }
}

function useAccessActions(
  base: string,
  run: Runner,
  onRefresh: () => Promise<void>,
  onNotice: (notice: ModelNotice | null) => void,
) {
  function toggleEnabled(profile: ModelAdminProfile): void {
    void run(async () => {
      const enabled = !profile.enabled
      await setAdminProfileEnabled(base, profile.profileKey, enabled)
      onNotice({ tone: 'ok', text: `${profile.profileKey} 已${enabled ? '启用' : '停用'}` })
      await onRefresh()
    })
  }

  function toggleAuthorization(profile: ModelAdminProfile): void {
    void run(async () => {
      const state = profile.authorization.state === 'active' ? 'revoked' : 'active'
      await setAdminProfileAuthorization(base, profile.profileKey, state, null)
      onNotice({
        tone: 'ok',
        text: `${profile.profileKey} 授权已${state === 'active' ? '恢复' : '撤销'}`,
      })
      await onRefresh()
    })
  }

  return { toggleEnabled, toggleAuthorization }
}

function AdminSectionHead({
  purposes,
  purposeFilter,
  creating,
  busy,
  onPurposeChange,
  onToggleCreate,
}: {
  purposes: readonly string[]
  purposeFilter: string
  creating: boolean
  busy: boolean
  onPurposeChange: (value: string) => void
  onToggleCreate: () => void
}) {
  return (
    <div className={styles.sectionHead}>
      <div>
        <h3>管理员配置</h3>
        <p className={styles.hint}>
          按工作空间、工作台和用途管理草稿、默认值、启停、授权、发布与回退。凭据只展示别名与状态，不包含密钥。
        </p>
      </div>
      <AdminToolbar
        purposes={purposes}
        purposeFilter={purposeFilter}
        creating={creating}
        busy={busy}
        onPurposeChange={onPurposeChange}
        onToggleCreate={onToggleCreate}
      />
    </div>
  )
}

export function ModelAdminPanel(props: Props) {
  const { base, profiles, credentials, onRefresh, onNotice } = props
  const [purposeFilter, setPurposeFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const run = useRunner(setBusy, onNotice)
  const versions = useVersionsState(base, run)
  const draft = useDraftActions(base, run, onRefresh, onNotice)
  const publish = usePublishActions(base, run, onRefresh, onNotice, versions)
  const access = useAccessActions(base, run, onRefresh, onNotice)
  const purposes = uniquePurposes(profiles.map((profile) => profile.purpose))
  const visible = purposeFilter ? profiles.filter((profile) => profile.purpose === purposeFilter) : profiles
  return (
    <section className={styles.section} data-testid="model-admin-panel">
      <AdminSectionHead
        purposes={purposes}
        purposeFilter={purposeFilter}
        creating={draft.creating}
        busy={busy}
        onPurposeChange={setPurposeFilter}
        onToggleCreate={draft.toggleCreating}
      />
      {draft.creating ? (
        <ModelProfileForm mode="create" busy={busy} onSubmit={draft.create} onCancel={draft.closeCreate} />
      ) : null}
      <ProfileGrid
        profiles={visible}
        editingKey={draft.editingKey}
        busy={busy}
        expandedKey={versions.expandedKey}
        versions={versions.versions}
        actions={{
          onEdit: draft.edit,
          onCancelEdit: draft.cancelEdit,
          onSave: draft.save,
          onPublish: publish.publish,
          onRollback: publish.rollback,
          onToggleEnabled: access.toggleEnabled,
          onToggleAuthorization: access.toggleAuthorization,
          onToggleVersions: (profile) => {
            void versions.toggle(profile)
          },
        }}
      />
      <CredentialsTable credentials={credentials} />
    </section>
  )
}
