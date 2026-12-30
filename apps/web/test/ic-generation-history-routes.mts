import type { HistoryKind as Kind } from '../lib/generation-history-client.ts'
import { readFileSync } from 'node:fs'
import { expect, type Page, type Route } from '@playwright/test'
import { emptyImageCreationDraft } from '../lib/image-creation-model.ts'
import {
  bodyOf,
  orderRow,
  deferred,
  grantPayload,
  json,
  succeededTask,
} from './ui-project-video-foundation-fixtures.mts'
import { seedTasks, setupHarness } from './ui-project-video-foundation-harness.mts'

export const id = 'inv-foundation-result'
const now = '2026-11-01T00:00:00.000Z'
export const base = '/api/workbench/workspaces/ws-a/workbenches/ic/projects/p-a/generation-history'

async function seed(page: Page, kind: Kind) {
  if (kind === 'video') return seedTasks(page, 'ws-a', 'p-a', [succeededTask()])
  const key = 'optisensus:image-creation:v2:' + JSON.stringify(['account-a', 'ws-a', 'opening']) + ':p-a'
  const snapshot = {
    prompt: '旧稿仅本人',
    profileKey: 'ic-test',
    aspectRatio: '1:1',
    count: 1,
    references: [],
  }
  const task = {
    id: 'local',
    idempotencyKey: 'legacy-001',
    invocationId: id,
    createdAt: now,
    updatedAt: now,
    snapshot,
    status: 'failed',
    registered: [],
    usage: { totalTokens: 123 },
  }
  const data = {
    version: 1,
    draft: emptyImageCreationDraft(),
    tasks: [
      task,
      {
        ...task,
        id: 'legacy',
        usage: undefined,
        invocationId: undefined,
        status: 'uncertain',
        snapshot: { ...snapshot, prompt: '待核旧单' },
      },
    ],
  }
  await page.addInitScript(
    ([k, v]) => {
      if (!localStorage.getItem(k!)) localStorage.setItem(k!, v!)
    },
    [key, JSON.stringify(data)],
  )
}

function setup(kind: Kind) {
  const state = {
    manage: true,
    user: 'account-a',
    denied: false,
    version: 1,
    hidden: false,
    trash: false,
    lag: false,
    wrong: false,
    staleVersion: false,
    lost: false,
    visibilityDenied: false,
    malformed: false,
    delayed: null as ReturnType<typeof deferred> | null,
    started: deferred(),
    conflict: false,
    posts: [] as unknown[],
    visibility: [] as unknown[],
  }
  const bytes = readFileSync(
    'public/ic-013/fixtures/' + (kind === 'image' ? 'cfr25-frame-18.png' : 'cuts.mp4'),
  )
  const output = {
    assetId: 'asset',
    versionId: 'new-version',
    fileName: '新成果.' + (kind === 'image' ? 'png' : 'mp4'),
    contentType: kind === 'image' ? 'image/png' : 'video/mp4',
    byteSize: bytes.length,
  }
  return { state, output, bytes }
}
type Scenario = ReturnType<typeof setup>
function rows({ state, output }: Scenario) {
  return function list(view: string | null, cursor: string | null) {
    const mine = {
      id,
      model: '本人新版',
      version: state.version,
      mine: true,
      state: 'succeeded',
      createdAt: now,
      protectedReason: null,
      outputs: [output],
      trashedAt: null,
      reviewAfter: null,
    }
    const peer = {
      ...mine,
      id: 'peer',
      mine: false,
      model: '同事成果',
      prompt: '同事私密提示',
      idempotencyKey: '他人原键',
      fee: '私密账单',
    }
    const trash = { ...mine, trashedAt: now, reviewAfter: '2026-12-01T00:00:00.000Z' }
    if (view === 'trash') return state.trash ? [trash] : []
    if (view === 'hidden') return state.hidden && !state.trash ? [mine] : []
    if (cursor) return [{ ...peer, id: 'next', model: '第二页' }]
    return [
      ...(state.lag || (!state.hidden && !state.trash) ? [mine] : []),
      peer,
      { ...peer, id: 'ref', model: '引用图', protectedReason: 'referenced' },
      {
        ...mine,
        id: 'pending',
        state: 'pending',
        model: '待核模型',
        outputs: [],
        protectedReason: 'pending',
      },
    ]
  }
}
async function checkVisibility({ state }: Scenario, route: Route, kind: Kind, data: Record<string, unknown>) {
  if (state.visibilityDenied) return route.fulfill({ status: 403, json: { code: 'DENIED' } })
  state.visibility.push(data)
  expect(data.kind).toBe(kind)
  expect(Array.isArray(data.ids)).toBe(true)
  const ids = data.ids as string[]
  expect(ids.length).toBeGreaterThan(0)
  expect(ids.length).toBeLessThanOrEqual(100)
  return json(route, {
    status: 'ok',
    excludedIds: ids.includes(id) && (state.hidden || state.trash) ? [id] : [],
  })
}
function change({ state }: Scenario, route: Route, data: Record<string, unknown>) {
  state.posts.push(data)
  if (state.conflict) return route.fulfill({ status: 409, json: { code: 'STALE' } })
  state.version++
  if (data.action === 'hide' || data.action === 'unhide') state.hidden = data.action === 'hide'
  else state.trash = data.action === 'trash'
  if (state.lost) return route.fulfill({ status: 502, json: { code: 'LOST' } })
  return json(route, { status: 'ok' })
}

export function fixture(kind: Kind) {
  const scenario = setup(kind)
  const { state } = scenario
  const list = rows(scenario)
  async function historyRoute(route: Route, url: URL) {
    if (url.pathname === '/api/workbench') return json(route, { status: 'ok', user: { id: state.user } })
    if (state.denied) return route.fulfill({ status: 403, json: { code: 'DENIED' } })
    const data = bodyOf(route)
    if (url.pathname === base + '/visibility') {
      return checkVisibility(scenario, route, kind, data)
    }
    expect(url.pathname).toBe(base)
    if (route.request().method() === 'POST') return change(scenario, route, data)
    expect(url.searchParams.get('kind')).toBe(kind)
    const view = url.searchParams.get('view')
    const cursor = url.searchParams.get('cursor')
    if (cursor) expect(cursor).toBe('opaque+/=')
    if (state.delayed) {
      state.started.resolve()
      await state.delayed.promise
    }
    return json(route, {
      status: 'ok',
      canManage: state.manage,
      items: state.malformed ? [{ id, version: 0 }] : list(view, cursor),
      nextCursor: !cursor && view === 'normal' ? 'opaque+/=' : null,
    })
  }
  return { ...scenario, historyRoute }
}

export async function open(page: Page, kind: Kind) {
  const f = fixture(kind)
  await seed(page, kind)
  const traffic = await setupHarness(
    page,
    {
      historyRoute: f.historyRoute,
      orders: () => ({ status: 'ok', orders: [orderRow(succeededTask())] }),
      readGrant: () =>
        grantPayload({
          purpose: f.state.wrong ? 'preview' : 'transfer',
          versionId: f.state.staleVersion ? 'old-version' : 'new-version',
          url: '/media/new',
        }),
    },
    kind,
  )
  await page.route('**/media/new', (route) =>
    route.fulfill({ body: f.bytes, contentType: f.output.contentType }),
  )
  const panel = page.getByRole('region', { name: '项目生成历史' })
  const local = page
    .getByTestId(kind + '-task-item')
    .filter({ hasText: kind === 'image' ? '旧稿仅本人' : '合成模型' })
  return { ...f, traffic, panel, local }
}
