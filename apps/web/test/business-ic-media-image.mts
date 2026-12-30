import { bench, date, project, projectId, reply, type Serve, workspaceId } from './business-ic-media-http.mts'

export const target = {
  workspaceId,
  projectId,
  assetId: 'a/1',
  versionId: 'v#3',
  profileKey: 'studio',
  configVersion: 4,
  modelId: 'model-a',
  aspectRatio: '1:1',
}
export const source = { id: projectId, name: '合成项目', updatedAt: date, canWrite: true }
const currentVersion = {
  versionId: 'v#3',
  contentType: 'image/png',
  byteSize: 3,
  sha256: 'a'.repeat(64),
}
export const asset = { id: 'a/1', name: '山', category: 'image', status: 'active', currentVersion }
export const reference = { assetId: 'a/1', versionId: 'v#3', name: '山', contentType: 'image/png' }

export function projects(serve: Serve, canWrite = true) {
  serve({ method: 'GET', url: bench + '/projects', response: reply({ projects: [{ ...source, canWrite }] }) })
}

export function current(serve: Serve, versionId = 'v#3') {
  projects(serve)
  const assets = [{ ...asset, currentVersion: { ...currentVersion, versionId } }]
  serve({ method: 'GET', url: project + '/assets', response: reply({ assets }) })
}

export function capabilities(serve: Serve, configVersion = 4) {
  const profile = {
    profileKey: 'studio',
    purpose: 'media.generate',
    displayName: '合成模型',
    provider: 'http',
    modelId: 'model-a',
    capabilities: ['generation.image'],
    configVersion,
    parameters: { prompt: { type: 'string', required: true } },
    rateLimit: null,
    available: true,
    unavailableReason: null,
    authorization: { state: 'active', authorized: true, expiresAt: null },
  }
  serve({
    method: 'GET',
    url: bench + '/models/capabilities?purpose=media.generate',
    response: reply({ profiles: [profile] }),
  })
}
