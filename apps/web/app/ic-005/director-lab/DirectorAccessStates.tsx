import type { DirectorAccess, DirectorSession } from '../../../lib/ic-director-access.ts'
import { DirectorStatusPage } from './DirectorStatusPage.tsx'

const DENIED_TITLE = '无法进入三维导演台'

export function DirectorAccessNotice({
  access,
  workspaceId,
  canvasId,
  retryHref,
}: {
  access: Exclude<DirectorAccess, { kind: 'allowed' }>
  workspaceId: string
  canvasId: string
  retryHref: string
}) {
  if (access.kind === 'login') return <DirectorSessionExpired />
  if (access.kind === 'change-password') return <DirectorPasswordChangeRequired />
  if (access.kind === 'unavailable') return <DirectorPermissionUnavailable retryHref={retryHref} />
  return <DirectorCanvasAccessDenied canvasHref={canvasAccessHref(workspaceId, canvasId)} />
}

export function DirectorSessionNotice({
  session,
  retryHref,
}: {
  session: Exclude<DirectorSession, { kind: 'ok' }>
  retryHref: string
}) {
  return session.kind === 'login' ? (
    <DirectorSessionExpired />
  ) : (
    <DirectorPermissionUnavailable retryHref={retryHref} />
  )
}

function canvasAccessHref(workspaceId: string, canvasId: string) {
  const query = new URLSearchParams({ workspaceId, canvasId })
  return `/ic-001/canvas?${query.toString()}`
}

export function DirectorLoginRequired() {
  return (
    <DirectorStatusPage
      kind="forbidden"
      testId="director-lab-login-required"
      title="登录后进入三维导演台"
      prompt="请登录后从有权编辑的画布进入导演台。"
      actions={[{ label: '前往登录', href: '/login', tone: 'primary' }]}
    />
  )
}

export function DirectorCanvasLinkInvalid() {
  return (
    <DirectorStatusPage
      kind="forbidden"
      testId="director-lab-denied"
      title={DENIED_TITLE}
      prompt="链接缺少工作空间或画布信息，请从画布重新进入。"
      actions={[
        { label: '打开画布项目管理', href: '/ic-001/canvas', tone: 'primary' },
        { label: '返回工作空间总览', href: '/workbench' },
      ]}
    />
  )
}

export function DirectorCanvasAccessDenied({ canvasHref }: { canvasHref: string }) {
  return (
    <DirectorStatusPage
      kind="forbidden"
      testId="director-lab-denied"
      title={DENIED_TITLE}
      prompt="当前账号不能编辑该画布，或该画布不属于已开通的 IC 工作空间。"
      actions={[
        { label: '打开画布项目管理', href: canvasHref, tone: 'primary' },
        { label: '返回工作空间总览', href: '/workbench' },
      ]}
    />
  )
}

export function DirectorPasswordChangeRequired() {
  return (
    <DirectorStatusPage
      kind="forbidden"
      testId="director-lab-password-change"
      title="请先修改初始密码"
      prompt="当前账号需先修改密码，完成后才能进入三维导演台。"
      actions={[{ label: '设置新密码', href: '/change-password', tone: 'primary' }]}
    />
  )
}

export function DirectorSessionExpired() {
  return (
    <DirectorStatusPage
      kind="forbidden"
      testId="director-lab-denied"
      title={DENIED_TITLE}
      prompt="当前登录状态已失效，请重新登录后再从可编辑的画布进入。"
      actions={[{ label: '重新登录', href: '/login', tone: 'primary' }]}
    />
  )
}

export function DirectorPermissionUnavailable({ retryHref }: { retryHref: string }) {
  return (
    <DirectorStatusPage
      kind="unavailable"
      testId="director-lab-unavailable"
      title="暂时无法核对项目权限"
      prompt="暂时无法核对项目权限，请刷新重试。"
      actions={[
        { label: '重新检查', href: retryHref, tone: 'primary' },
        { label: '返回工作空间总览', href: '/workbench' },
      ]}
    />
  )
}
