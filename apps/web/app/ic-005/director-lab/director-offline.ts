const shell = '/ic-001/canvas/director-offline'
const access = 'ic-director-access:'
const lifetime = 30 * 60_000
const marker = '#director-draft='

async function install() {
  const registration = await navigator.serviceWorker.register('/ic-001/director-save.js', {
    scope: '/ic-001/canvas',
  })
  if (!registration) return false
  await navigator.serviceWorker.ready
  const cache = await caches.open('ic-director-shell-v1')
  const response = await fetch(shell, { credentials: 'omit', redirect: 'error' })
  if (!response.ok) throw new Error('离线编辑器不可用')
  const html = new DOMParser().parseFromString(await response.clone().text(), 'text/html')
  const assets = new Set<string>()
  for (const tag of html.querySelectorAll('script[src],link[href]')) {
    const path = tag.getAttribute('src') ?? tag.getAttribute('href')
    if (path?.startsWith('/_next/static/')) assets.add(path)
  }
  if (!assets.size) throw new Error('缺少离线编辑器')
  await cache.addAll([...assets])
  await cache.put(shell, response)
  return true
}

let installing: Promise<boolean> | undefined
export async function prepareOffline() {
  if (!navigator.serviceWorker || !window.caches) return false
  try {
    installing ??= install()
    return await Promise.race([
      installing,
      new Promise<false>((resolve) => window.setTimeout(() => resolve(false), 4000)),
    ])
  } catch {
    installing = undefined
    return false
  }
}

export function rememberWriter(workspace: string, user: string | null) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(access)) continue
      const record = JSON.parse(localStorage.getItem(key) ?? 'null') as { user: string }
      if ((user && record.user !== user) || (key === access + workspace && !user))
        localStorage.removeItem(key)
    }
    if (user) localStorage.setItem(access + workspace, JSON.stringify({ user, until: Date.now() + lifetime }))
  } catch {
    // Storage failures are reported when the first edit is persisted.
  }
  return user
}

export function allowed(workspace: string, user: string) {
  const raw = localStorage.getItem(access + workspace)
  if (!raw) return false
  const grant = JSON.parse(raw) as { user: string; until: number }
  return grant.user === user && grant.until > Date.now()
}

export function watchAccess(workspace: string, user: string, hide: () => void) {
  function changed(event: StorageEvent) {
    if (event.key !== null && event.key !== access + workspace) return
    if (!allowed(workspace, user)) hide()
  }
  window.addEventListener('storage', changed)
  return () => window.removeEventListener('storage', changed)
}

export function markDraft(key: string) {
  const id = key.slice(key.lastIndexOf(':') + 1)
  history.replaceState(history.state, '', marker + id)
}

export function recoveryKey() {
  if (!location.hash.startsWith(marker)) return
  const id = location.hash.slice(marker.length)
  return Object.keys(localStorage).find((key) => key.startsWith('ic-director:') && key.endsWith(':' + id))
}
