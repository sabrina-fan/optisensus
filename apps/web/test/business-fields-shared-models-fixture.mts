import { expect, type Page, type Route } from '@playwright/test'
import { buildPanel } from './business-fields-shared-mount.mts'

const origin = 'https://settings.test'
const purpose = 'text.generate'
const base = origin + '/api/workbench/workspaces/ws/workbenches/'
const htmlRoutes = [origin + '/cy/admin', origin + '/jm/viewer', origin + '/cy/member']
const profile = {
  purpose,
  profileKey: 'shared-chat',
  displayName: '合成文本模型',
  provider: 'fixture',
  modelId: 'text-basic',
  capabilities: [purpose],
  configVersion: 2,
  parameters: {
    max_tokens: { type: 'integer', min: 1, max: 4096, default: 97, required: false },
    temperature: { type: 'number', min: 0, max: 2, default: 0.5, required: false },
  },
  rateLimit: null,
  available: true,
  unavailableReason: null,
  authorization: { state: 'active', authorized: true, expiresAt: null },
}
const entry = `
  import '@optisensus/ui/tokens.css'
  import '@optisensus/ui/styles.css'
  import { createRoot } from 'react-dom/client'
  import { ModelSettingsPanel } from '../app/workbench/settings/models/ModelSettingsPanel.tsx'
  const [, workbench, role] = location.pathname.split('/')
  const detail = { workspace: { id: 'ws' }, workbench, role, canWrite: role !== 'viewer' }
  createRoot(document.getElementById('root')).render(<ModelSettingsPanel detail={detail} />)
`

type ModelState = { writes: unknown[]; blocked: string[]; saved: unknown }

function currentSelection() {
  return {
    purpose,
    profileKey: profile.profileKey,
    updatedByUserId: 'owner',
    updatedAt: '2026-12-25T00:00:00.000Z',
  }
}

function modelState(): ModelState {
  return { writes: [], blocked: [], saved: { max_tokens: 321, MAX_TOKENS: 888, temperature: 0.2 } }
}

async function handleHtml(route: Route, method: string, url: string) {
  if (method !== 'GET' || !htmlRoutes.includes(url)) return false
  await route.fulfill({ contentType: 'text/html', body: '<meta charset="utf-8"><div id="root"></div>' })
  return true
}

async function handleReads(
  route: Route,
  method: string,
  url: string,
  state: ModelState,
  selection: ReturnType<typeof currentSelection>,
) {
  if (method !== 'GET') return false
  for (const workbench of ['cy', 'jm']) {
    const models = base + workbench + '/models'
    if (url === models + '/capabilities') {
      await route.fulfill({ json: { status: 'ok', profiles: [profile] } })
      return true
    }
    if (url === models + '/selections') {
      const defaultParameters = workbench === 'cy' ? state.saved : { max_tokens: 456 }
      const selections = defaultParameters ? [{ ...selection, defaultParameters }] : []
      await route.fulfill({ json: { status: 'ok', selections } })
      return true
    }
  }
  return false
}

function selectionParameters(value: unknown) {
  if (!value || typeof value !== 'object' || !('defaultParameters' in value)) throw Error('缺少默认参数')
  return value.defaultParameters
}

async function handleSelectionPut(
  route: Route,
  method: string,
  url: string,
  state: ModelState,
  selection: ReturnType<typeof currentSelection>,
) {
  if (method !== 'PUT' || url !== base + 'cy/models/selections/text.generate') return false
  const body: unknown = route.request().postDataJSON()
  state.saved = selectionParameters(body)
  state.writes.push(body)
  await route.fulfill({
    json: { status: 'ok', selection: { ...selection, defaultParameters: state.saved } },
  })
  return true
}

async function handleReset(route: Route, method: string, url: string, state: ModelState) {
  if (method !== 'POST' || url !== base + 'cy/models/selections/text.generate/reset') return false
  state.writes.push(route.request().postDataJSON())
  state.saved = null
  await route.fulfill({ json: { status: 'ok', reset: true, purpose } })
  return true
}

function invocationResponse(selection: ReturnType<typeof currentSelection>) {
  return {
    ...profile,
    invocationId: 'inv-1',
    status: 'succeeded',
    credentialAlias: 'fixture',
    parameters: { temperature: 0.8 },
    inputDigest: 'sha256:abc',
    providerRequestId: 'req-1',
    cancelRequested: false,
    output: { text: '合成回执：海岸' },
    error: null,
    usage: null,
    createdAt: selection.updatedAt,
    updatedAt: selection.updatedAt,
    completedAt: selection.updatedAt,
  }
}

async function handleInvocation(
  route: Route,
  method: string,
  url: string,
  state: ModelState,
  selection: ReturnType<typeof currentSelection>,
) {
  if (method !== 'POST' || url !== base + 'cy/models/invocations') return false
  state.writes.push(route.request().postDataJSON())
  await route.fulfill({
    json: { status: 'ok', replayed: false, invocation: invocationResponse(selection) },
  })
  return true
}

async function installModelRoutes(
  page: Page,
  selection: ReturnType<typeof currentSelection>,
  state: ModelState,
) {
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = request.url()
    const method = request.method()
    if (await handleHtml(route, method, url)) return
    if (await handleReads(route, method, url, state, selection)) return
    if (await handleSelectionPut(route, method, url, state, selection)) return
    if (await handleReset(route, method, url, state)) return
    if (await handleInvocation(route, method, url, state, selection)) return
    state.blocked.push(method + ' ' + url)
    await route.abort()
  })
}

export async function openModelSettings(page: Page) {
  const mount = await buildPanel(page, entry)
  const state = modelState()
  const selection = currentSelection()
  await installModelRoutes(page, selection, state)
  async function open(path: string) {
    await page.goto(origin + path)
    await mount()
    await expect(page.getByTestId('model-settings-summary')).toHaveText('模型配置 1 项')
  }
  return { open, writes: state.writes, blocked: state.blocked }
}
