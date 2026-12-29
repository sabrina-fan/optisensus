import { BundleSession } from './BundleSession.tsx'
import { WorkbenchSessionProvider } from '../../workbench/WorkbenchSessionProvider.tsx'
import { WorkbenchShell } from '../../workbench/WorkbenchShell.tsx'
import { loadWorkspaceList } from '../../../lib/workbench-access.ts'
import { buildShellNavigation } from '../../../lib/shell-navigation.ts'
import pageStyles from './BundlesPage.module.css'
import styles from './BundleWorkspace.module.css'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { loadWorkbench } from '../../workbench/workbench-session.ts'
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
  const spaces = await loadWorkspaceList(base, cookie)
  if (spaces.kind === 'redirect') redirect(spaces.to)
  const { id, name, email } = session.data.user
  const identity = { id, name, email }
  return (
    <WorkbenchSessionProvider key={id} initialUser={identity}>
      <BundleSession actor={id}>
        <WorkbenchShell
          navigation={buildShellNavigation(spaces.kind === 'data' ? spaces.data : [])}
          activeKey="bundles"
        >
          <section className={pageStyles.page}>
            <header className={styles.head}>
              <h1>资料发布</h1>
              <a href="/admin/roles" className="os-button os-button--ghost">
                返回平台管理
              </a>
            </header>
            <p className={styles.meta}>仅处理运维已清点并审批的批次。预检不会发布资料或产生费用。</p>
            <BundlePanel />
          </section>
        </WorkbenchShell>
      </BundleSession>
    </WorkbenchSessionProvider>
  )
}
