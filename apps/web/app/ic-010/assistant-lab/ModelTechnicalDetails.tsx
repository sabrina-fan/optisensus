import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import styles from './AssistantLab.module.css'

export function ModelTechnicalDetails({ selected }: { selected?: ModelCapability | undefined }) {
  return (
    <details className={styles.techDetails} data-testid="assistant-tech-details">
      <summary>技术详情</summary>
      <p className={styles.muted}>
        文本模型能力要求：<span className={styles.mono}>text.generate</span> · 模型与参数来自 SH-004
        能力目录。
      </p>
      {selected ? (
        <p className={styles.muted}>
          配置 {selected.profileKey} · 网关动态模型 {selected.provider} / {selected.modelId} · 配置版本{' '}
          {selected.configVersion}
        </p>
      ) : null}
    </details>
  )
}
