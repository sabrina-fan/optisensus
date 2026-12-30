import type { Page, Route } from '@playwright/test'
import { buildPanel } from './business-fields-shared-mount.mts'

const origin = 'https://bundles.test'
const base = origin + '/api/workbench/workspaces/ws/workbenches/cy/bundles'
const entry = `
  import { createRoot } from 'react-dom/client'
  import { BundleShelf } from '../app/workbench/bundles/BundleShelf.tsx'
  const detail = { workspace: { id: 'ws' }, workbench: 'cy', canWrite: true }
  createRoot(document.getElementById('root')).render(<BundleShelf detail={detail} />)
`

type BundleItem = {
  id: string
  key: string
  title: string
  source: string
  kind: string
  visibility: string
  version: number
  revision: number
  mediaCount: number
  media: unknown[]
  payload: { prompt: string; strength: number }
}

type BundleState = {
  original: BundleItem
  copy: BundleItem
  writes: unknown[]
  blocked: string[]
}

function bundleState(): BundleState {
  const original: BundleItem = {
    id: 'bnd_11111111-1111-4111-8111-111111111111',
    key: 'dawn',
    title: '共享晨光',
    source: 'cy',
    kind: 'style',
    visibility: 'shared',
    version: 7,
    revision: 3,
    mediaCount: 0,
    media: [],
    payload: { prompt: '低饱和晨雾', strength: 0 },
  }
  const copy: BundleItem = {
    ...original,
    id: 'bcp_22222222-2222-4222-8222-222222222222',
    title: '初始副本',
    visibility: 'copy',
    revision: 1,
  }
  return { original, copy, writes: [], blocked: [] }
}

async function handleRead(route: Route, url: string, state: BundleState): Promise<boolean> {
  if (route.request().method() !== 'GET') return false
  if (url === origin + '/') {
    await route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' })
    return true
  }
  const items = state.writes.length ? [state.original, state.copy] : [state.original]
  if (url === base) {
    await route.fulfill({ json: { items, canWrite: true } })
    return true
  }
  const item = items.find((row) => url === base + '/' + row.id)
  if (!item) return false
  await route.fulfill({ json: { item } })
  return true
}

async function handleCopy(route: Route, url: string, state: BundleState): Promise<boolean> {
  if (route.request().method() !== 'POST' || url !== base + '/' + state.original.id + '/copy') return false
  state.writes.push(route.request().postDataJSON())
  await route.fulfill({ json: { item: state.copy } })
  return true
}

function copyTitle(value: unknown): string {
  if (!value || typeof value !== 'object' || !('title' in value) || typeof value.title !== 'string') {
    throw Error('缺少副本名称')
  }
  return value.title
}

async function handleSave(route: Route, url: string, state: BundleState): Promise<boolean> {
  if (route.request().method() !== 'POST' || url !== base + '/' + state.copy.id + '/save') return false
  const body: unknown = route.request().postDataJSON()
  const title = copyTitle(body)
  state.writes.push(body)
  state.copy.title = title
  state.copy.revision++
  await route.fulfill({ json: { item: state.copy } })
  return true
}

export async function setupBundlePanel(page: Page) {
  const mount = await buildPanel(page, entry)
  const state = bundleState()
  await page.route('**/*', async (route) => {
    const url = route.request().url()
    if (await handleRead(route, url, state)) return
    if (await handleCopy(route, url, state)) return
    if (await handleSave(route, url, state)) return
    state.blocked.push(url)
    await route.abort()
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  async function browse() {
    await page.goto(origin)
    await mount()
    await page.getByText('浏览资料').click()
  }
  return { browse, button, writes: state.writes, blocked: state.blocked }
}
