import { sha256HexOf } from './upload-stream.ts'
import { asRecord, readJsonRecord } from './identity-client.ts'

export async function studioIdeaActor() {
  const response = await fetch('/api/auth/get-session', { cache: 'no-store', credentials: 'same-origin' })
  const id = asRecord((await readJsonRecord(response))?.user)?.id
  if (!response.ok || typeof id !== 'string' || !id) throw new Error('请重新登录后核对选稿权限。')
  return id
}

export async function currentCyActor(): Promise<string> {
  const response = await fetch('/api/auth/get-session', {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  })
  const session = response.ok ? ((await response.json()) as { user?: { id?: unknown } } | null) : null
  const id = session?.user?.id
  if (typeof id !== 'string' || !id) throw new Error('无法确认当前账号，请重新登录')
  return id
}

const actions = {
  cy007: 'cy007-patch-',
  cy005: 'cy005-vision-',
} as const

// 只保留不透明单号与绑定摘要。跨标签页共用，确认完成时只删自己的申请。
export async function cyAttempt(action: keyof typeof actions, identity: readonly unknown[]) {
  const slot = action + ':pending:' + sha256HexOf(new TextEncoder().encode(JSON.stringify(identity)))
  const prefix = actions[action]
  function claim() {
    const existing = localStorage.getItem(slot)
    if (existing?.startsWith(prefix) && /^[0-9a-f-]{36}$/u.test(existing.slice(prefix.length))) {
      return { key: existing, retry: true }
    }
    const key = prefix + crypto.randomUUID()
    localStorage.setItem(slot, key)
    return { key, retry: false }
  }
  const attempt = navigator.locks ? await navigator.locks.request(slot, claim) : claim()
  return {
    ...attempt,
    clear() {
      if (localStorage.getItem(slot) === attempt.key) localStorage.removeItem(slot)
    },
  }
}
