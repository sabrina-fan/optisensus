import { AppShell } from '@optisensus/ui'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { loadWorkbench } from '../../workbench/workbench-session.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { BundlePanel } from './BundlePanel.tsx'

export const metadata = {
  title: '资料发布 · Optisensus',
  description: '平台管理员预检、发布与撤回已审批的资料批次。',
}
export default async function BundlePage() {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) redirect('/login')
  const base = resolveBusinessApiBase()
  if (!base) redirect('/workbench')
  const session = await loadWorkbench(base, cookie)
  if (session.kind === 'redirect') redirect(session.to)
  if (session.kind !== 'data' || !session.data.user.platformAdmin) redirect('/workbench')
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY}>
      <section className="os-card workbench-card detail-card">
        <div className="head">
          <div>
            <p className="eyebrow">平台管理</p>
            <h1>资料发布</h1>
            <p className="lede">仅处理运维已清点并审批的批次。预检不会发布资料或产生费用。</p>
          </div>
          <a className="os-button os-button--ghost" href="/workbench">
            返回工作空间总览
          </a>
        </div>
        <BundlePanel />
      </section>
    </AppShell>
  )
}
