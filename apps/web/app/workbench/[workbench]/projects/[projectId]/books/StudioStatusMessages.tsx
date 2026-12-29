'use client'

import { FormMessage } from '@optisensus/ui'
import styles from './book-studio.module.css'
import statusStyles from './status.module.css'

export function StudioStatusMessages({
  loading,
  error,
  notice,
  canWrite,
}: {
  loading: boolean
  error: string | null
  notice: string | null
  canWrite: boolean
}) {
  return (
    <>
      {loading ? (
        <p className={styles.note} data-testid="book-studio-loading">
          正在加载书架与图书工作室…
        </p>
      ) : null}
      {error ? (
        <FormMessage kind="error" testId="book-studio-error">
          {error}
        </FormMessage>
      ) : null}
      {notice ? (
        <FormMessage kind="success" testId="book-studio-notice">
          {notice}
        </FormMessage>
      ) : null}
      {!canWrite ? (
        <p className={statusStyles.readonlyNote} data-testid="book-studio-readonly-note">
          可查看书页、稿件和历史成片。需要导入或修改，请联系可写成员。
        </p>
      ) : null}
    </>
  )
}
