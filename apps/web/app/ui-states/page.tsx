import { AppShell, StateView, type StateAction, type StateKind, type StateProgress } from '@optisensus/ui'
import type { Metadata } from 'next'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../lib/shell-config.ts'

export const metadata: Metadata = {
  title: '公共 UI 状态 · Optisensus',
  description: '公共壳层与状态组件的视觉和无障碍回归预览。',
  robots: { index: false, follow: false },
}

export const dynamic = 'force-dynamic'

type Preview = {
  title: string
  description: string
  eyebrow: string
  actions?: readonly StateAction[]
  progress?: StateProgress
}

const STATE_KINDS: readonly StateKind[] = [
  'loading',
  'empty',
  'error',
  'forbidden',
  'session-expired',
  'offline-recovery',
  'in-progress',
]

const previews: Readonly<Record<StateKind, Preview>> = {
  loading: {
    eyebrow: 'UI STATE · LOADING',
    title: '正在加载',
    description: '内容加载中，请稍候。业务含义与文案由所属工作台提供。',
  },
  empty: {
    eyebrow: 'UI STATE · EMPTY',
    title: '暂无可展示内容',
    description: '当前范围内没有可展示的对象，可稍后刷新或按所属工作台指引操作。',
  },
  error: {
    eyebrow: 'UI STATE · ERROR',
    title: '加载失败',
    description: '请求暂时未能完成，请稍后重试或返回上一级页面。',
    actions: [{ label: '重试加载', href: '/ui-states?state=loading', tone: 'primary' }],
  },
  forbidden: {
    eyebrow: 'UI STATE · FORBIDDEN',
    title: '无权访问',
    description: '当前账号没有访问该内容的权限，页面不会展示未授权对象的名称或元数据。',
    actions: [{ label: '返回入口', href: '/' }],
  },
  'session-expired': {
    eyebrow: 'UI STATE · SESSION EXPIRED',
    title: '会话已过期',
    description: '登录状态已失效，请重新登录后再继续操作。',
    actions: [{ label: '重新登录', href: '/login', tone: 'primary' }],
  },
  'offline-recovery': {
    eyebrow: 'UI STATE · OFFLINE RECOVERY',
    title: '连接已恢复',
    description: '网络曾短暂中断，连接恢复后可重新加载数据并继续操作。',
    actions: [{ label: '重新加载', href: '/ui-states?state=loading', tone: 'primary' }],
  },
  'in-progress': {
    eyebrow: 'UI STATE · IN PROGRESS',
    title: '任务进行中',
    description: '后台任务正在处理，请保持页面开启；完成后会展示最新结果。',
    progress: { value: 2, max: 5, label: '任务进度' },
  },
}

function parseState(value: string | string[] | undefined): StateKind {
  const raw = Array.isArray(value) ? value[0] : value
  return STATE_KINDS.find((kind) => kind === raw) ?? 'loading'
}

export default async function UiStatesPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string | string[] }>
}) {
  const params = await searchParams
  const kind = parseState(params.state)
  const preview = previews[kind]
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="ui-states-shell">
      <section className="os-card ui-states-card" aria-labelledby="ui-states-title">
        <p className="os-eyebrow">UI-001 · 公共状态</p>
        <h1 id="ui-states-title">公共 UI 状态预览</h1>
        <p className="os-lede">
          用于公共壳层与状态组件的视觉、无障碍回归基线，不代表任何具体工作台业务页面。
        </p>
        <div className="ui-states-preview">
          <StateView
            kind={kind}
            headingLevel={2}
            eyebrow={preview.eyebrow}
            title={preview.title}
            description={preview.description}
            actions={preview.actions}
            progress={preview.progress}
            testId={`state-${kind}`}
          />
        </div>
      </section>
    </AppShell>
  )
}
