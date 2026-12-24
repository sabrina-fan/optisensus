import {
  parameterConstraintLabels,
  type ModelConfig,
  type ModelRateLimit,
} from '../../../../lib/model-settings-model.ts'
import styles from './ModelSettingsPanel.module.css'

function rateLimitText(rateLimit: ModelRateLimit | null): string {
  if (rateLimit === null) return '未限流'
  return `${rateLimit.maxRequests} 次 / ${rateLimit.windowMs} ms`
}

function ParameterRows({ config }: { config: ModelConfig }) {
  const entries = Object.entries(config.parameters)
  if (entries.length === 0) return <p className={styles.metaText}>未声明参数</p>
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table} data-testid="model-parameter-table">
        <thead>
          <tr>
            <th>参数</th>
            <th>类型</th>
            <th>约束与默认值</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([name, field]) => (
            <tr key={name} data-param-name={name}>
              <td>
                <code className={styles.code}>{name}</code>
              </td>
              <td>{field.type}</td>
              <td>{parameterConstraintLabels(field).join(' · ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ConfigSummary({ config }: { config: ModelConfig }) {
  return (
    <div className={styles.card}>
      <dl className={styles.metaGrid}>
        <div>
          <dt>供应商</dt>
          <dd data-testid="model-config-summary-provider">{config.provider}</dd>
        </div>
        <div>
          <dt>模型 ID</dt>
          <dd data-testid="model-config-summary-model-id">
            <code className={styles.code}>{config.modelId}</code>
          </dd>
        </div>
        <div>
          <dt>凭据别名</dt>
          <dd data-testid="model-config-summary-credential">{config.credentialAlias}</dd>
        </div>
        <div>
          <dt>模型能力</dt>
          <dd>{config.capabilities.join(', ')}</dd>
        </div>
        <div>
          <dt>限流</dt>
          <dd>{rateLimitText(config.rateLimit)}</dd>
        </div>
        <div>
          <dt>供应商选项</dt>
          <dd>
            <code className={styles.code}>{JSON.stringify(config.providerOptions)}</code>
          </dd>
        </div>
      </dl>
      <ParameterRows config={config} />
    </div>
  )
}
