import { expect, test } from '@playwright/test'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { createServer } from 'vite'

type WorkspaceModule = {
  NarrationWorkspace: (props: {
    projectId: string
    workspaceId: string
    canWrite: boolean
  }) => Promise<ReactElement>
}

function identityServer() {
  return createServer({
    configFile: false,
    ssr: { noExternal: ['next'] },
    oxc: { jsx: { runtime: 'automatic' } },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [
      {
        name: 'jm-server-boundaries',
        enforce: 'pre',
        resolveId(id) {
          if (id === 'next/headers.js' || id === './StudioWorkspace.tsx') return '\0' + id
          return null
        },
        load(id) {
          if (id === '\0next/headers.js')
            return "export const cookies = async () => new Map([['better-auth.session_token',{value:'synthetic-secret'}]])"
          if (id === '\0./StudioWorkspace.tsx')
            return "export const StudioWorkspace = ({actor,returnScope}) => 'studio '+actor+' '+returnScope"
          return null
        },
      },
    ],
  })
}

const identity = (id: string) =>
  Response.json({
    status: 'ok',
    user: { id, name: 'test', email: 'mock@example.invalid' },
    entry: { id: 'home', protected: true },
  })

test('JM-003 项目身份失败只呈现安全重试入口，恢复后仅向编辑器传递指纹', async ({ page }, info) => {
  const server = await identityServer()
  const original = globalThis.fetch
  const requests: string[] = []
  let response = () => Response.json({}, { status: 401 })
  globalThis.fetch = async (url, init) => {
    requests.push(
      [
        init?.method,
        new URL(url instanceof Request ? url.url : url).pathname,
        init?.redirect,
        new Headers(init?.headers).get('cookie'),
      ].join(' '),
    )
    return response()
  }
  try {
    const { NarrationWorkspace } = (await server.ssrLoadModule(
      '/app/workbench/[workbench]/projects/[projectId]/narration/NarrationWorkspace.tsx',
    )) as WorkspaceModule
    const render = async () =>
      renderToStaticMarkup(await NarrationWorkspace({ projectId: 'p&1', workspaceId: 'w/2', canWrite: true }))
    for (const reply of [
      response,
      () => Response.json({ code: 'PASSWORD_CHANGE_REQUIRED' }, { status: 403 }),
      () => new Response('broken'),
      () => {
        throw Error('offline')
      },
      () => identity('  '),
    ]) {
      response = reply
      const html = await render()
      expect(html).toContain('暂时无法核对账号')
      expect(html).toContain('/workbench/jm?projectId=p%261&amp;workspaceId=w%2F2')
      expect(html).not.toMatch(/studio|synthetic-secret|offline/u)
    }
    await page.route('**/*', (route) => route.abort())
    await page.setContent(await render())
    await expect(page.getByRole('link', { name: '返回工作台' })).toHaveAttribute('href', '/workbench')
    await page.screenshot({ path: info.outputPath('identity.png') })
    response = () => identity('user-1')
    const first = await render()
    expect(first).toMatch(/^studio [a-f0-9]{64} [a-f0-9]{64}$/u)
    response = () => identity('user-2')
    const second = await render()
    expect(second).toMatch(/^studio [a-f0-9]{64} [a-f0-9]{64}$/u)
    expect(second.split(' ')[1]).not.toEqual(first.split(' ')[1])
    expect(requests).toEqual(
      Array(8).fill('GET /v1/workbench error better-auth.session_token=synthetic-secret'),
    )
  } finally {
    globalThis.fetch = original
    await server.close()
  }
})
