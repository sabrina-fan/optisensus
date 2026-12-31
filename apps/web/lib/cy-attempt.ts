import { sha256HexOf } from './upload-stream.ts'
import { readActor } from './workspace-client.ts'

export async function studioIdeaActor() {
  const { id } = await readActor()
  if (!id) throw new Error('请重新登录后核对选稿权限。')
  return id
}

export async function currentCyActor(): Promise<string> {
  const { id } = await readActor()
  if (!id) throw new Error('无法确认当前账号，请重新登录')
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
