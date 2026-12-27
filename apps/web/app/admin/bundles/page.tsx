import { AppShell } from '@optisensus/ui'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie } from '../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { BundlePanel } from './BundlePanel.tsx'

export const metadata = {
  title: '资料发布 · Optisensus',
  description: '平台管理员预检、发布与撤回已审批的资料批次。',
}
export default async function BundlePage() {
  if (!readSessionCookie(await cookies())) redirect('/login')
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY}>
      <section className="os-card workbench-card detail-card">
        <div className="head">
          <div>
            <p className="eyebrow">平台管理</p>
            <h1>资料发布</h1>
            <p className="lede">仅处理运维已清点并审批的批次。预检不会发布资料或产生费用。</p>
          </div>
          <a className="os-button os-button--ghost" href="/workbench/admin">
            返回管理后台
          </a>
        </div>
        <BundlePanel />
      </section>
    </AppShell>
  )
}
