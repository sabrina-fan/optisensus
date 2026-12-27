import { seedLProfile } from './mp-005-l-fixtures.mts'

export function seedVisualProfile(
  sim: Parameters<typeof seedLProfile>[0],
  ns: string,
  kind: 'image' | 'video',
  options: { suffix?: string; profileKey?: string } = {},
) {
  const suffix = options.suffix ?? ''
  const frame = kind === 'image'
  const selection = {
    profileKey: options.profileKey ?? 'assistant-' + kind + suffix,
    expectedModel: { modelId: 'assistant-' + kind + suffix + '-v1', configVersion: 1 },
  }
  seedLProfile(sim, ns, {
    profileKey: selection.profileKey,
    modelId: selection.expectedModel.modelId,
    purpose: 'media.generate',
    capabilities: [
      'generation.' + kind,
      'generation.role.reference',
      'generation.max_references.2',
      'generation.max_count.' + (frame ? 2 : 1),
    ],
    generation: {
      kinds: [kind],
      aspectRatios: ['16:9'],
      resolutions: [],
      maxCount: frame ? 2 : 1,
      referenceRoles: ['reference'],
      maxReferences: 2,
      workflows: [],
    },
    parameters: {
      prompt: { type: 'string', required: true },
      ...(!frame && {
        aspectRatio: { type: 'enum', enum: ['16:9'], required: false },
        durationSec: { type: 'integer', min: 4, max: 10, default: 4, required: true },
        generateAudio: { type: 'boolean', required: false, default: true },
      }),
    },
  })
  return selection
}
