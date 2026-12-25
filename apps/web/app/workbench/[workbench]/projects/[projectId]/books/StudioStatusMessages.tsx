'use client'

import { FormMessage } from '@optisensus/ui'
import styles from './book-studio.module.css'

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
        <p className={styles.readonlyNote} data-testid="book-studio-readonly-note">
          当前账号为只读成员：可查看书页、稿件、排版预览和成片记录，不能导入、改稿、确认或发布。
        </p>
      ) : null}
    </>
  )
}
