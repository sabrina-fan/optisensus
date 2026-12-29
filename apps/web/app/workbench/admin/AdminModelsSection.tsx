'use client'

import {
  fetchModelCapabilities,
  fetchModelSelections,
  modelSettingsBase,
} from '../../../lib/model-settings-client.ts'
import type { ModelCapability, ModelWorkbenchSelection } from '../../../lib/model-settings-model.ts'
import styles from '../settings/models/ModelSettingsPanel.module.css'
import { AdminSectionHeader } from './AdminShared.tsx'
import { useAdminData } from './use-admin-data.ts'

type ModelsData = {
  capabilities: ModelCapability[]
  selections: ModelWorkbenchSelection[]
}

const EMPTY_MODELS: ModelsData = { capabilities: [], selections: [] }

async function loadModels(workspaceId: string, workbench: string): Promise<ModelsData> {
  const base = modelSettingsBase(workspaceId, workbench)
  const [capabilities, selections] = await Promise.all([
    fetchModelCapabilities(base),
    fetchModelSelections(base),
  ])
  return { capabilities, selections }
}

function AuthorizedModelsTable({
  capabilities,
  selections,
}: {
  capabilities: readonly ModelCapability[]
  selections: readonly ModelWorkbenchSelection[]
}) {
  if (capabilities.length === 0) {
    return (
      <p className={styles.metaText} data-testid="admin-model-profile-empty">
        暂无已授权模型。
      </p>
    )
  }
  const defaults = new Set(selections.map((item) => item.profileKey))
  return (
    <div className={styles.tableWrap} role="region" aria-label="已授权模型表格" tabIndex={0}>
      <table className={styles.table} data-testid="admin-models-profiles">
        <thead>
          <tr>
            <th>配置标识</th>
            <th>名称</th>
            <th>用途</th>
            <th>版本</th>
            <th>默认</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          {capabilities.map((profile) => (
            <tr
              key={profile.profileKey}
              data-testid="admin-model-profile-row"
              data-profile-key={profile.profileKey}
              data-available={String(profile.available)}
            >
              <td>
                <code className={styles.code}>{profile.profileKey}</code>
              </td>
              <td>{profile.displayName}</td>
              <td>{profile.purpose}</td>
              <td>v{profile.configVersion}</td>
              <td>{defaults.has(profile.profileKey) ? '本工作台默认' : '—'}</td>
              <td>
                <span className={profile.available ? styles.okBadge : styles.warnBadge}>
                  {profile.available ? '可用' : '不可用'}
                </span>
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
        title="已授权模型"
        description="共享模型目录与凭据由平台管理员统一维护，此处仅只读展示本工作台已授权模型及默认选择，不展示凭据且不开放共享目录写操作。"
        badge={
          <span className={styles.countBadge} data-testid="admin-models-count">
            {data.capabilities.length} 已授权 · {data.selections.length} 默认项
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
          正在加载已授权模型…
        </p>
      ) : null}
      {workbench && state.error ? (
        <p className={styles.noticeError} data-testid="admin-models-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {workbench && state.data ? (
        <AuthorizedModelsTable capabilities={state.data.capabilities} selections={state.data.selections} />
      ) : null}
    </section>
  )
}
