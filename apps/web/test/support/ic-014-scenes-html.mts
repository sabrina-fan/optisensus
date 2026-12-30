import { expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { build } from 'vite'
import { IC014_EVIDENCE_DIR, type PopostRuntime } from './ic-014-popost-runtime.mts'
import { defaultSpec } from '../../lib/popost-model.ts'
import { script, headings, order } from './ic-014-scenes-output.mts'

async function site(page: Page, base: string) {
  const bundles = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: { client: resolve('lib/popost-client.ts'), scenes: resolve('lib/ic/popost/scenes.ts') },
        formats: ['es'],
        fileName: (_, name) => name + '.js',
      },
    },
  })
  for (const bundle of Array.isArray(bundles) ? bundles : [bundles]) {
    if (!('output' in bundle)) continue
    for (const item of bundle.output)
      if (item.type === 'chunk') {
        await page.route(base + '/' + item.fileName, (r) =>
          r.fulfill({ contentType: 'text/javascript', body: item.code }),
        )
      }
  }
  const url = base + '/popost-scenes.html'
  await page.route(url, (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8">
  <style>body{font:18px/1.7 system-ui;max-width:650px;margin:4rem auto}textarea,button{font:inherit;padding:8px}textarea{width:100%}button{margin-right:10px}</style>
  <h1>分镜编排</h1><textarea rows="3" aria-label="文案"></textarea><p><button>拆分文案</button><button>前移</button><button>创建工程</button><button>保存为新版本</button></p><ol></ol><output></output>`,
    }),
  )
  await page.goto(url)
}

async function mount(page: Page, runtime: PopostRuntime) {
  await page.evaluate(
    async ({ client, model, workspace, project, spec }) => {
      const api = (await import(client)) as typeof import('../../lib/popost-client.ts')
      const { splitScenes, moveScene } = (await import(
        model
      )) as typeof import('../../lib/ic/popost/scenes.ts')
      const path = api.popostBasePath(workspace, project)
      const buttons = document.querySelectorAll('button')
      const output = document.querySelector('output')!
      const show = () =>
        document.querySelector('ol')!.replaceChildren(
          ...spec.scenes.map((s) => {
            const row = document.createElement('li')
            row.textContent = s.heading + ' · ' + s.body
            return row
          }),
        )
      let id = ''
      buttons[0]!.onclick = () => {
        spec.script = document.querySelector('textarea')!.value
        spec.scenes = splitScenes(spec.script)
        show()
      }
      buttons[1]!.onclick = () => {
        spec.scenes = moveScene(spec.scenes, 1, -1)
        show()
      }
      buttons[2]!.onclick = async () => {
        const created = await api.createPopostProject(path, {
          name: '独立页面',
          spec,
          requestKey: crypto.randomUUID(),
        })
        id = created.project.popostId
        output.value = 'v1'
      }
      buttons[3]!.onclick = async () => {
        try {
          await api.updatePopostProject(path, id, { expectedVersion: 1, spec })
          const saved = await api.fetchPopostDetail(path, id)
          spec.scenes = saved.version.spec.scenes
          show()
          output.value = 'v' + saved.version.version
        } catch (e) {
          output.value = api.parseErrorText(e).code ?? 'error'
        }
      }
    },
    {
      client: '/client.js',
      model: '/scenes.js',
      workspace: runtime.workspaceId,
      project: runtime.projectId,
      spec: defaultSpec(),
    },
  )
}

export async function htmlScenes(page: Page, runtime: PopostRuntime) {
  await site(page, runtime.services.webBase)
  await mount(page, runtime)
  await page.getByLabel('文案').fill(script)
  await page.getByText('拆分文案').click()
  await expect(page.locator('li')).toContainText(headings)
  await page.getByText('创建工程').click()
  await expect(page.locator('output')).toHaveText('v1')
  await page.getByText('前移').click()
  await page.getByText('保存为新版本').click()
  await expect(page.locator('output')).toHaveText('v2')
  await expect(page.locator('li')).toContainText(order.map((i) => headings[i]!))
  await page.screenshot({ path: resolve(IC014_EVIDENCE_DIR, 'html.png') })
  await page.getByText('保存为新版本').click()
  await expect(page.locator('output')).toHaveText('POPOST_VERSION_CONFLICT')
}
