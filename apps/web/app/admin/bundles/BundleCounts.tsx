import { labels, type Batch } from '../../../lib/bundle-admin.ts'
import styles from './BundleWorkspace.module.css'

export function BundleCounts({ batch, className }: { batch: Batch; className?: string | undefined }) {
  return (
    <div className={styles.counts + (className ? ' ' + className : '')}>
      {Object.entries(labels).map(([key, label]) => (
        <span key={key} className={key === 'failed' && batch.counts.failed ? styles.failed : undefined}>
          {label} {batch.counts[key as keyof typeof labels]}
        </span>
      ))}
    </div>
  )
}
