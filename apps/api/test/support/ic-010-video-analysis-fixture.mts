import type { inspection } from '../hypit-sample-fixture.mts'

export const name = 'analyze_video'
export const confirm = {
  turnKey: 'video-test',
  projectId: 'project',
  expectedVersion: 1,
  profileKey: 'vision',
  visionModel: { modelId: 'fixture', configVersion: 4 },
}
export type Fixture = ReturnType<typeof inspection>['input']
export function mediaSource(input: Fixture) {
  const scope = { userId: 'actor', ownerNamespace: 'ns_test', workspaceId: 'ws', workbench: 'ic' as const }
  const grant = { id: 'video-grant', status: 'active', allowedTools: [name], allowedNodeIds: ['clip'] }
  const canvas = {
    id: 'canvas',
    version: 1,
    document: {
      nodes: [
        {
          id: 'clip',
          type: 'video',
          metadata: {
            storageKey: 'video',
            status: 'success',
            assetReference: { assetId: 'a', versionId: 'source' },
          },
        },
      ],
      media: [{ storageKey: 'video', mimeType: 'video/mp4', sha256: input.source.sha256, bytes: 123 }],
    },
  }
  const source = { status: 'active', id: 'a', projectId: 'project' }
  const assetStore = {
    assetById: () => source,
    referenceFor: () => null,
    versionLinksForAsset: () => [
      { platformVersionId: 'source', sha256: input.source.sha256, byteSize: 123, contentType: 'video/mp4' },
    ],
  }

  return { scope, grant, canvas, source, assetStore }
}
export function visionProfile() {
  return {
    ...confirm.visionModel,
    profileKey: 'vision',
    purpose: 'text.generate',
    available: true,
    provider: 'synthetic',
    authorization: { state: 'active', authorized: true, expiresAt: null },
    capabilities: ['text.generate', 'vision.analyze'],
  }
}
