'use client'

import {
  fetchAdminCredentials,
  fetchAdminProfiles,
  modelSettingsBase,
} from '../../../lib/model-settings-client.ts'
import type { ModelAdminProfile, ModelCredential } from '../../../lib/model-settings-model.ts'
import styles from '../settings/models/ModelSettingsPanel.module.css'
import { AdminSectionHeader } from './AdminShared.tsx'
import { useAdminData } from './use-admin-data.ts'

type ModelsData = { profiles: ModelAdminProfile[]; credentials: ModelCredential[] }

const EMPTY_MODELS: ModelsData = { profiles: [], credentials: [] }

async function loadModels(workspaceId: string, workbench: string): Promise<ModelsData> {
  const base = modelSettingsBase(workspaceId, workbench)
  const [profiles, credentials] = await Promise.all([fetchAdminProfiles(base), fetchAdminCredentials(base)])
  return { profiles, credentials }
}

function ProfilesTable({ profiles }: { profiles: readonly ModelAdminProfile[] }) {
  if (profiles.length === 0) {
    return (
      <p className={styles.metaText} data-testid="admin-model-profile-empty">
        暂无模型配置。
      </p>
    )
  }
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table} data-testid="admin-models-profiles">
        <thead>
          <tr>
            <th>配置标识</th>
            <th>名称</th>
            <th>用途</th>
            <th>版本</th>
            <th>授权</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          {profiles.map((profile) => (
            <tr
              key={profile.profileKey}
              data-testid="admin-model-profile-row"
              data-profile-key={profile.profileKey}
              data-enabled={String(profile.enabled)}
            >
              <td>
                <code className={styles.code}>{profile.profileKey}</code>
              </td>
              <td>{profile.displayName}</td>
              <td>{profile.purpose}</td>
              <td>{profile.publishedVersion ?? '未发布'}</td>
              <td>
                <span
                  className={profile.authorization.state === 'active' ? styles.okBadge : styles.warnBadge}
                >
                  {profile.authorization.state === 'active' ? '已授权' : '已撤销'}
                </span>
              </td>
              <td>
                <span className={profile.enabled ? styles.okBadge : styles.warnBadge}>
                  {profile.enabled ? '启用' : '停用'}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CredentialsTable({ credentials }: { credentials: readonly ModelCredential[] }) {
  if (credentials.length === 0) {
    return (
      <p className={styles.metaText} data-testid="admin-model-credential-empty">
        暂无凭据元数据。
      </p>
    )
  }
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table} data-testid="admin-models-credentials">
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
            <tr key={credential.alias} data-testid="admin-model-credential-row" data-alias={credential.alias}>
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

export function AdminModelsSection({
  workspaceId,
  workbench,
  refreshToken,
}: {
  workspaceId: string
  workbench: string | undefined
  refreshToken: number
}) {
  const state = useAdminData(
    () => (workbench ? loadModels(workspaceId, workbench) : Promise.resolve(EMPTY_MODELS)),
    [workspaceId, workbench, refreshToken],
  )
  const data = state.data ?? EMPTY_MODELS
  return (
    <section className={styles.section} data-testid="admin-models-section">
      <AdminSectionHeader
        title="模型配置"
        description="复用模型配置能力，只读展示配置与凭据元数据，不下发任何密钥。"
        badge={
          <span className={styles.countBadge} data-testid="admin-models-count">
            {data.profiles.length} 配置 · {data.credentials.length} 凭据
          </span>
        }
      />
      {!workbench ? (
        <p className={styles.hint} data-testid="admin-models-skip">
          当前工作空间尚未开通工作台，无法查看模型配置。
        </p>
      ) : null}
      {workbench && state.loading && !state.data ? (
        <p className={styles.metaText} data-testid="admin-models-loading">
          正在加载模型配置…
        </p>
      ) : null}
      {workbench && state.error ? (
        <p className={styles.noticeError} data-testid="admin-models-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {workbench && state.data ? (
        <>
          <ProfilesTable profiles={state.data.profiles} />
          <CredentialsTable credentials={state.data.credentials} />
        </>
      ) : null}
    </section>
  )
}
