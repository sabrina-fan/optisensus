import type { ReactNode } from 'react'
import styles from '../settings/models/ModelSettingsPanel.module.css'
import type { AdminNotice } from './admin-console-ui.ts'

export function AdminSectionHeader({
  title,
  description,
  badge,
}: {
  title: string
  description: string
  badge?: ReactNode
}) {
  return (
    <div className={styles.sectionHead}>
      <div>
        <h3>{title}</h3>
        <p className={styles.metaText}>{description}</p>
      </div>
      {badge ?? null}
    </div>
  )
}

export function AdminNoticeBanner({ notice, testId }: { notice: AdminNotice | null; testId: string }) {
  if (!notice) return null
  return (
    <div
      className={notice.tone === 'error' ? styles.noticeError : styles.noticeOk}
      data-testid={testId}
      data-tone={notice.tone}
      role={notice.tone === 'error' ? 'alert' : 'status'}
    >
      {notice.text}
    </div>
  )
}
