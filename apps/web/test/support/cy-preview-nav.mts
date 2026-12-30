import { build } from 'vite'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'
import { sixPagePdf } from '../../../api/test/support/book-pdf-fixture.mts'
import { seedBookFilm } from '../../../api/test/support/cy-preview-nav.mts'
import {
  configureFixtures,
  generateEditorSource,
  uploadCyAsset,
  type EditorRuntime,
} from './editor-web-infra.mts'
import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  createProject,
  permissionApiRequest,
} from './permissions-web-api.mts'

export async function createBookEditor(runtime: EditorRuntime) {
  const api = runtime.api.base
  const { cookie, email } = await createSessionAccount(api, 'nav@example.test', '口播剪辑')
  const workspace = await createWorkspace(api, email, '图书口播')
  const owner = await grantEntitlement(api, cookie, workspace, 'cy')
  const project = await createProject(api, cookie, workspace, 'cy', '原片')
  const base = '/v1/workbench/workspaces/' + workspace + '/workbenches/cy'
  const imported = await fetch(api + base + '/books', {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/pdf', 'X-Filename': 'nav.pdf' },
    body: new Uint8Array(sixPagePdf()),
  })
  expect(imported.status).toBe(201)
  const { book } = (await imported.json()) as { book: { id: string } }
  const bytes = await generateEditorSource(320, 568, 30)
  const source = await uploadCyAsset(api, cookie, workspace, project.id, {
    bytes,
    fileName: 'book.mp4',
    contentType: 'video/mp4',
    name: '图书口播',
    category: 'video',
    purpose: 'source',
  })
  configureFixtures(runtime.simulator, source.versionId, bytes, { width: 320, height: 568, fps: 30 })
  const body = await seedBookFilm(
    runtime.space.runtimeEnv.OPTISENSUS_BOOKS_DATABASE_URL!,
    workspace,
    owner,
    book.id,
    source,
  )
  const result = await permissionApiRequest(api, base + '/projects/' + project.id + '/editor/handoffs', {
    cookie,
    method: 'POST',
    body,
  })
  expect(result.status, result.text).toBe(201)
  const target = (result.body.project as { id: string }).id
  return { cookie, workspace, target, editor: base + '/projects/' + target + '/editor' }
}

export async function openHtml(page: Page, origin: string, workspace: string, project: string) {
  // Chromium treats the fulfilled HTML as public even on the local test origin.
  await page.context().grantPermissions(['local-network-access'], { origin })
  const result = await build({
    root: fileURLToPath(new URL('.', import.meta.url)),
    configFile: false,
    envFile: false,
    logLevel: 'error',
    build: {
      write: false,
      rolldownOptions: { input: fileURLToPath(new URL('cy-preview-nav.html', import.meta.url)) },
    },
  })
  if (Array.isArray(result) || !('output' in result)) throw new Error('未生成预览入口')
  for (const item of result.output) {
    await page.route(origin + '/' + item.fileName + '*', (route) =>
      item.type === 'chunk'
        ? route.fulfill({ contentType: 'text/javascript', body: item.code })
        : route.fulfill({ contentType: 'text/html', body: String(item.source) }),
    )
  }
  await page.goto(origin + '/cy-preview-nav.html?' + new URLSearchParams({ workspace, project }))
}
