import { formatDateTime, type ModelVersion } from '../../../../lib/model-settings-model.ts'
import styles from './ModelSettingsPanel.module.css'

function versionActionLabel(version: ModelVersion): string {
  if (version.action === 'rollback') return `回退自 v${version.sourceVersion ?? '?'}`
  return '发布'
}

function VersionItem({
  version,
  current,
  busy,
  onRollback,
}: {
  version: ModelVersion
  current: boolean
  busy: boolean
  onRollback: (target: number) => void
}) {
  return (
    <li
      className={styles.versionItem}
      data-testid="model-version-item"
      data-version={version.version}
      data-action={version.action}
    >
      <div className={styles.row}>
        <strong>v{version.version}</strong>
        <span className={styles.badge}>{versionActionLabel(version)}</span>
        {current ? <span className={styles.okBadge}>当前发布</span> : null}
        <span className={styles.metaText}>{formatDateTime(version.createdAt)}</span>
      </div>
      <p className={styles.metaText}>
        模型 <code className={styles.code}>{version.config.modelId}</code> · 供应商 {version.config.provider}{' '}
        · 凭据别名 {version.config.credentialAlias}
      </p>
      <p className={styles.metaText}>
        变更说明：{version.changeSummary ?? '未填写'} · 操作者 {version.actorId}
      </p>
      {current ? null : (
        <div className={styles.actions}>
          <button
            className={styles.smallButton}
            data-testid={`model-version-rollback-${version.version}`}
            type="button"
            disabled={busy}
            onClick={() => onRollback(version.version)}
          >
            回退到 v{version.version}
          </button>
        </div>
      )}
    </li>
  )
}

export function ModelVersionList({
  versions,
  publishedVersion,
  busy,
  onRollback,
}: {
  versions: readonly ModelVersion[]
  publishedVersion: number | null
  busy: boolean
  onRollback: (target: number) => void
}) {
  if (versions.length === 0) {
    return (
      <p className={styles.metaText} data-testid="model-versions-empty">
        暂无发布版本
      </p>
    )
  }
  return (
    <ul className={styles.versionList} data-testid="model-versions-list">
      {versions.map((version) => (
        <VersionItem
          key={version.version}
          version={version}
          current={version.version === publishedVersion}
          busy={busy}
          onRollback={onRollback}
        />
      ))}
    </ul>
  )
}
