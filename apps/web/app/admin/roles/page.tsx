import type { Metadata } from 'next'
import { notFound } from 'next/navigation.js'
import { AppShell } from '@optisensus/ui'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { bench, id, identifier } from './access.ts'
import { Directory } from './Directory.tsx'
import { Space } from './Space.tsx'
import styles from './roles.module.css'

export const metadata: Metadata = {
  title: '平台权限管理 · Optisensus',
}

const messages = new Map([
  ['protected', '必须保留至少一名有效平台管理员。'],
  ['missing', '找不到该账号，请核对邮箱。'],
  ['stale', '授权依据已变化，请核对最新范围并重新确认。'],
  ['denied', '权限已变化，本次操作被拒绝。'],
  ['failed', '未能确认更改，请先核对当前状态和输入。'],
  ['done', '更改已保存。'],
])
type Query = { space?: string; only?: string; notice?: string }
function validate({ space, only }: Query) {
  if (space !== undefined && !identifier(space)) notFound()
  if (only !== undefined && (!space || !['ic', 'cy', 'jm'].includes(only))) notFound()
}
export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams
  validate(query)
  const { space, only, notice } = query
  const message = messages.get(notice ?? '')
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY}>
      <div className={styles.page}>
        <header>
          <h1>{only ? '工作台成员管理' : '平台权限管理'}</h1>
          <a href="/workbench">返回创作空间</a>
        </header>
        {message && <p role={notice === 'done' ? 'status' : 'alert'}>{message}</p>}
        {space ? <Space space={id(space)} only={only ? bench(only) : undefined} /> : <Directory />}
      </div>
    </AppShell>
  )
}
