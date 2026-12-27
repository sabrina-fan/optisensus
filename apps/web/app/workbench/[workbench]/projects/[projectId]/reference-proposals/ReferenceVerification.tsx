import styles from './reference.module.css'

export function ReferenceVerification({
  label,
  versionId,
  sha256,
  analysisId,
}: {
  label: string
  versionId: string
  sha256: string
  analysisId?: string
}) {
  return (
    <details className={styles.note}>
      <summary>{label}</summary>
      <p>版本编号：{versionId}</p>
      {analysisId && <p>分析编号：{analysisId}</p>}
      <p>文件摘要（SHA-256）：{sha256 || '—'}</p>
    </details>
  )
}
