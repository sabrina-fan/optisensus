import { seedLProfile } from './mp-005-l-fixtures.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'

export const workflow = { key: 'scene.cut', version: 'v2.1' }
export const model = 'synthetic-workflow-video-async'
export function seedWorkflow(sim: Mp005Simulator, namespace: string, modelId = model) {
  seedLProfile(sim, namespace, {
    purpose: 'media.generate',
    profileKey: 'scene-flow',
    modelId,
    capabilities: [
      'media.generate',
      'generation.workflow',
      'generation.workflow.scene.cut.v2.1',
      'generation.workflow.scene.cut.v3',
    ],
    parameters: {
      prompt: { type: 'string', required: true },
      durationSec: { type: 'integer' },
      generateAudio: { type: 'boolean' },
    },
    generation: {
      kinds: ['workflow'],
      aspectRatios: ['9:16', '16:9'],
      resolutions: ['720p'],
      maxCount: 1,
      referenceRoles: [],
      maxReferences: 0,
      workflows: [{ key: workflow.key, versions: ['v1', workflow.version] }],
    },
  })
}
