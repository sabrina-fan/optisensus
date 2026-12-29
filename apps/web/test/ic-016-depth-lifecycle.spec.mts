import { expect, test, type Page, type Route } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const origin = 'http://127.0.0.1:38126'
const evidence = resolve('../../.cache/ui-state-foundation-1229')
const entry = fileURLToPath(new URL('./depth-lifecycle-entry.tsx', import.meta.url))
const source = `
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useDepthJobs } from '../app/depth/use-depth-jobs.ts'

const input = {
  trigger: 'remake',
  referenceId: 'ref-1',
  profileKey: 'depth-track',
  frameCount: 3,
  frameIntervalMs: 100,
  segmentFrameLimit: 1000,
  segmentOverlapFrames: 0,
  includeMotionTrack: false,
  parameters: {},
  cameraMotion: [],
}

function App() {
  const [projectId, setProjectId] = useState('project-a')
  const [canWrite, setCanWrite] = useState(true)
  const [settled, setSettled] = useState(0)
  const jobs = useDepthJobs({
    workspaceId: 'workspace-1',
    workbench: 'ic',
    projectId,
    canWrite,
    onSettled: () => setSettled((value) => value + 1),
  })
  return (
    <main>
      <button type="button" onClick={() => setProjectId('project-b')}>切换项目</button>
      <button type="button" onClick={() => setCanWrite(false)}>撤权</button>
      <button type="button" onClick={() => void jobs.submit(input)}>提交</button>
      <button
        type="button"
        onClick={() => {
          void jobs.submit(input)
          void jobs.submit(input)
        }}
      >
        并发提交
      </button>
      <output data-testid="project">{projectId}</output>
      <output data-testid="can-write">{String(canWrite)}</output>
      <output data-testid="jobs">{jobs.jobs.map((job) => job.id).join(',')}</output>
      <output data-testid="busy">{jobs.busy ?? 'idle'}</output>
      <output data-testid="list-loading">{String(jobs.listLoading)}</output>
      <output data-testid="status">{jobs.status.message}</output>
      <output data-testid="settled">{String(settled)}</output>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
`
let bundle = ''
let fileName = ''

test.beforeAll(async () => {
  mkdirSync(evidence, { recursive: true })
  const result = await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    oxc: { jsx: { runtime: 'automatic' } },
    plugins: [
      {
        name: 'depth-lifecycle-entry',
        resolveId: (id) => (id === entry ? id : null),
        load: (id) => (id === entry ? source : null),
      },
    ],
    build: { write: false, rolldownOptions: { input: entry } },
  })
  if (Array.isArray(result) || !('output' in result)) throw Error('深度生命周期样例构建失败')
  const output = result.output.find((item) => item.type === 'chunk')
  if (output?.type !== 'chunk') throw Error('缺少深度生命周期脚本')
  bundle = output.code
  fileName = output.fileName
})

function job(id: string, projectId: string) {
  const now = new Date().toISOString()
  return {
    id,
    trigger: 'remake',
    status: 'pending',
    purpose: 'vision.depth',
    profileKey: 'depth-track',
    projectId,
    source: { assetId: 'asset-1', versionId: 'version-1', sha256: 'a'.repeat(64), mediaType: 'video/mp4' },
    frameCount: 3,
    frameIntervalMs: 100,
    segmentCount: 1,
    canvasId: null,
    sourceNodeId: null,
    canvasBaseVersion: null,
    referenceId: 'ref-1',
    segmentFrameLimit: 1000,
    segmentOverlapFrames: 0,
    includeMotionTrack: false,
    parameters: {},
    cameraMotion: [],
    invocations: [],
    result: null,
    error: null,
    writeback: null,
    createdAt: now,
    updatedAt: now,
    deadlineAt: now,
    submittedAt: now,
    completedAt: null,
    cancelRequestedAt: null,
    videoAvailable: false,
  }
}

async function mount(page: Page, handle: (route: Route, url: URL) => Promise<void> | void) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/') {
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module" src="/${fileName}"></script>`,
      })
    }
    if (url.pathname.endsWith('/' + fileName))
      return route.fulfill({ contentType: 'text/javascript', body: bundle })
    return handle(route, url)
  })
  await page.goto(origin)
}

test('IC-016 切换项目后丢弃旧项目列表迟到回执', async ({ page }) => {
  let release = () => {}
  const gate = new Promise<void>((resolveGate) => {
    release = resolveGate
  })
  let oldRequests = 0
  await mount(page, async (route, url) => {
    if (url.pathname.endsWith('/projects/project-a/depth-jobs')) {
      oldRequests += 1
      await gate
      return route.fulfill({ json: { status: 'ok', jobs: [job('job-a', 'project-a')] } })
    }
    if (url.pathname.endsWith('/projects/project-b/depth-jobs')) {
      return route.fulfill({ json: { status: 'ok', jobs: [] } })
    }
    return route.abort()
  })

  await expect.poll(() => oldRequests).toBe(1)
  await page.getByRole('button', { name: '切换项目' }).click()
  await expect(page.getByTestId('project')).toHaveText('project-b')
  await expect(page.getByTestId('list-loading')).toHaveText('false')
  try {
    release()
    await page.waitForTimeout(80)
    await expect(page.getByTestId('jobs')).toHaveText('')
  } finally {
    release()
  }
})

test('IC-016 同一动作并发调用只发送一次', async ({ page }) => {
  let release = () => {}
  const gate = new Promise<void>((resolveGate) => {
    release = resolveGate
  })
  let posts = 0
  await mount(page, async (route, url) => {
    if (url.pathname.endsWith('/depth-jobs') && route.request().method() === 'GET') {
      return route.fulfill({ json: { status: 'ok', jobs: [] } })
    }
    if (url.pathname.endsWith('/projects/project-b/depth-jobs') && route.request().method() === 'POST') {
      posts += 1
      await gate
      return route.fulfill({ status: 202, json: { status: 'ok', job: job('job-b', 'project-b') } })
    }
    return route.abort()
  })

  await page.getByRole('button', { name: '切换项目' }).click()
  await expect(page.getByTestId('list-loading')).toHaveText('false')
  try {
    await page.getByRole('button', { name: '并发提交' }).click()
    await expect.poll(() => posts).toBeGreaterThan(0)
    await page.waitForTimeout(80)
    expect(posts).toBe(1)
  } finally {
    release()
  }
  await expect(page.getByTestId('jobs')).toHaveText('job-b')
  await expect(page.getByTestId('settled')).toHaveText('0')
})

test('IC-016 提交中撤权不提交旧回执到只读界面', async ({ page }) => {
  let release = () => {}
  const gate = new Promise<void>((resolveGate) => {
    release = resolveGate
  })
  let posts = 0
  await mount(page, async (route, url) => {
    if (url.pathname.endsWith('/depth-jobs') && route.request().method() === 'GET') {
      return route.fulfill({ json: { status: 'ok', jobs: [] } })
    }
    if (url.pathname.endsWith('/projects/project-b/depth-jobs') && route.request().method() === 'POST') {
      posts += 1
      await gate
      return route.fulfill({ status: 202, json: { status: 'ok', job: job('job-b', 'project-b') } })
    }
    return route.abort()
  })

  await page.getByRole('button', { name: '切换项目' }).click()
  await expect(page.getByTestId('list-loading')).toHaveText('false')
  await page.getByRole('button', { name: '提交', exact: true }).click()
  await expect.poll(() => posts).toBe(1)
  await page.getByRole('button', { name: '撤权' }).click()
  await expect(page.getByTestId('can-write')).toHaveText('false')
  try {
    release()
    await page.waitForTimeout(80)
    await expect(page.getByTestId('jobs')).toHaveText('')
    await expect(page.getByTestId('settled')).toHaveText('0')
    await expect(page.getByTestId('status')).not.toContainText('正在提交')
  } finally {
    release()
  }
})

test('IC-016 只读后提交动作不再发送请求', async ({ page }) => {
  let posts = 0
  await mount(page, async (route, url) => {
    if (url.pathname.endsWith('/depth-jobs') && route.request().method() === 'GET') {
      return route.fulfill({ json: { status: 'ok', jobs: [] } })
    }
    if (url.pathname.endsWith('/depth-jobs') && route.request().method() === 'POST') {
      posts += 1
      return route.fulfill({ status: 202, json: { status: 'ok', job: job('job-b', 'project-b') } })
    }
    return route.abort()
  })

  await page.getByRole('button', { name: '切换项目' }).click()
  await expect(page.getByTestId('list-loading')).toHaveText('false')
  await page.getByRole('button', { name: '撤权' }).click()
  await expect(page.getByTestId('can-write')).toHaveText('false')
  await page.getByRole('button', { name: '提交', exact: true }).click()
  await page.waitForTimeout(100)
  expect(posts).toBe(0)
  await expect(page.getByTestId('jobs')).toHaveText('')
})

test('IC-016 服务异常展示原失败文案且重试只再发一次', async ({ page }) => {
  let posts = 0
  await mount(page, async (route, url) => {
    if (url.pathname.endsWith('/depth-jobs') && route.request().method() === 'GET') {
      return route.fulfill({ json: { status: 'ok', jobs: [] } })
    }
    if (url.pathname.endsWith('/depth-jobs') && route.request().method() === 'POST') {
      posts += 1
      if (posts === 1) return route.abort()
      return route.fulfill({ status: 202, json: { status: 'ok', job: job('job-b', 'project-b') } })
    }
    return route.abort()
  })

  await page.getByRole('button', { name: '切换项目' }).click()
  await expect(page.getByTestId('list-loading')).toHaveText('false')
  await page.getByRole('button', { name: '提交', exact: true }).click()
  await expect(page.getByTestId('status')).toHaveText(
    '提交深度任务失败：网络异常，请稍后重试（DEPTH_NETWORK_ERROR）',
  )
  await expect(page.getByTestId('busy')).toHaveText('idle')
  expect(posts).toBe(1)

  await page.getByRole('button', { name: '提交', exact: true }).click()
  await expect.poll(() => posts).toBe(2)
  await expect(page.getByTestId('jobs')).toHaveText('job-b')
  await expect(page.getByTestId('busy')).toHaveText('idle')
})
