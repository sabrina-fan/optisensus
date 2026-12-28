import assert from 'node:assert/strict'
import { expect, type Browser } from '@playwright/test'
import type { CanvasProject } from '../../lib/canvas-archive-types.ts'
import { defaultProject, addCharacter } from '../../app/ic-005/director-lab/project.ts'
import { blockExternal } from './identity-web-support.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'
import type { Owner } from './ic-005-services.mts'

export async function legacyCanvas(user: Owner, prior: CanvasProject) {
  const project = addCharacter(addCharacter(defaultProject()).project).project
  const base = { kind: 'character', source: 'builtin', name: '旧版', version: 1 } as const
  project.assets = [
    {
      ...base,
      id: 'old1',
      sourceRef: '/ic-005/models/director-mannequin-original.glb',
      mimeType: 'model/gltf-binary',
      bytes: 78716,
      sha256: '0ec35f74936a421e6338521f32b1d8a46e18c3d4404c52d4fd782140883521f9',
    },
    {
      ...base,
      id: 'old2',
      source: 'fixture',
      sourceRef: '/ic-005/fixtures/mannequin-synth.obj',
      mimeType: 'model/obj',
      bytes: 9709,
      sha256: '472f0c802861c3b884fed9ebcefbc230bad98dc2fdaa36e331420a69c534ae29',
    },
    { ...base, id: 'old3', sourceRef: 'mannequin/v1/broad/sit' },
  ]
  project.objects.forEach((obj, i) => {
    obj.assetId = 'old' + String(i + 1)
  })
  const doc = structuredClone(prior.document)
  doc.nodes[0]!.metadata.directorProject = project
  const response = await fetch(user.base + '/' + prior.id + '/document', {
    method: 'PUT',
    headers: user.headers,
    body: JSON.stringify({ expectedVersion: prior.version, document: doc }),
  })
  assert.equal(response.status, 200)
}
export async function openProject(browser: Browser, base: string, user: Owner, name: string) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1480 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(10000)
  await blockExternal(page, base, [])
  await page.goto(base + '/login')
  await page.getByTestId('login-email').fill(user.email)
  await page.getByTestId('login-password').fill(permissionPasswords.changed)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(base + '/ic-001/canvas')
  await page.getByTestId('canvas-item').filter({ hasText: name }).click()
  return page
}
