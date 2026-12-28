import assert from 'node:assert/strict'
import { asRecord, parseCanvas } from '../../lib/canvas-archive-wire.ts'
import { createSessionAccount, createWorkspace, grantEntitlement } from './permissions-web-api.mts'
import { startWebServices } from './identity-web-services.mts'
import { webEntry, webDir } from './identity-fixtures.mts'
import { startOnPort } from '../../../../tools/dev/services-harness.mts'
import { sanitizedEnv } from '../../../../infrastructure/database/src/index.mts'

export function directorServices(readThroughPlatform = false) {
  return startWebServices(
    { readThroughPlatform },
    {
      web: async (webPort, apiBase) => {
        const base = 'http://127.0.0.1:' + webPort
        const running = await startOnPort(webPort, {
          args: [webEntry],
          cwd: webDir,
          label: 'IC-GLB',
          env: (port) =>
            sanitizedEnv({
              NODE_ENV: 'production',
              NEXT_TELEMETRY_DISABLED: '1',
              OPTISENSUS_WEB_HOST: '127.0.0.1',
              OPTISENSUS_WEB_PORT: String(port),
              OPTISENSUS_PUBLIC_WEB_URL: base,
              OPTISENSUS_API_BASE_URL: apiBase,
              OPTISENSUS_DIRECTOR_UE_GLB: process.env.OPTISENSUS_DIRECTOR_UE_GLB,
            }),
          health: () => base + '/api/health',
        })
        return { process: running, base }
      },
    },
  )
}
export async function owner(api: string, name: string) {
  const email = name + '@example.test'
  const { cookie } = await createSessionAccount(api, email, name)
  const workspace = await createWorkspace(api, email, name)
  await grantEntitlement(api, cookie, workspace, 'ic')
  const base = api + '/v1/workbench/workspaces/' + workspace + '/workbenches/ic/canvases'
  return { workspace, email, base, headers: { Cookie: cookie, 'Content-Type': 'application/json' } }
}

export type Owner = Awaited<ReturnType<typeof owner>>
export async function create(user: Owner, name: string, existing: boolean) {
  const nodes = existing
    ? ['left', 'right'].map((id, x) => ({
        id,
        type: 'director',
        title: id,
        position: { x: x * 500, y: 96 },
        width: 360,
        height: 260,
        ports: [{ id: 'result', direction: 'output', mediaType: 'any' }],
        metadata:
          id === 'right'
            ? {
                status: 'success',
                storageKey: 'director:shot-1',
                assetReference: { assetId: 'asset_scene', referenceId: 'ref_scene', versionId: 'ver_scene' },
              }
            : { status: 'success' },
      }))
    : []
  const document = {
    viewport: { x: 2, y: 5, k: 1.25 },
    backgroundMode: 'lines',
    showImageInfo: true,
    nodes,
    edges: [],
    media: existing
      ? [
          {
            storageKey: 'director:shot-1',
            path: 'director/scene.json',
            mimeType: 'application/json',
            bytes: 2,
          },
        ]
      : [],
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: true, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
  const res = await fetch(user.base, {
    method: 'POST',
    headers: user.headers,
    body: JSON.stringify({ name, document }),
  })
  const body: unknown = await res.json()
  assert.equal(res.status, 201, JSON.stringify(body))
  const canvas = parseCanvas(asRecord(body)?.canvas)
  assert.ok(canvas)
  return canvas
}
