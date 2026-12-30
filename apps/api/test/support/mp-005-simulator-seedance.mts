import { isRecord } from './mp-005-simulator-shared.mts'
import { SimHttpError } from './mp-005-simulator-types.mts'

const SEEDANCE_PIXELS = {
  '480p': {
    '16:9': [864, 496],
    '4:3': [752, 560],
    '1:1': [640, 640],
    '3:4': [560, 752],
    '9:16': [496, 864],
    '21:9': [992, 432],
    adaptive: [864, 496],
  },
  '720p': {
    '16:9': [1280, 720],
    '4:3': [1112, 834],
    '1:1': [960, 960],
    '3:4': [834, 1112],
    '9:16': [720, 1280],
    '21:9': [1470, 630],
    adaptive: [1280, 720],
  },
  '1080p': {
    '16:9': [1920, 1080],
    '4:3': [1664, 1248],
    '1:1': [1440, 1440],
    '3:4': [1248, 1664],
    '9:16': [1080, 1920],
    '21:9': [2206, 946],
    adaptive: [1920, 1080],
  },
} as const
const SEEDANCE_PARAMETER_KEYS = new Set([
  'prompt',
  'durationSec',
  'watermark',
  'generateAudio',
  'draft',
  'omniReferenceTaskType',
])
const SEEDANCE_OMNI_TASK_TYPES = new Set(['auto', 'reference', 'edit', 'extend'])
const SEEDANCE_REFERENCE_ROLES = new Set([
  'reference',
  'first_frame',
  'last_frame',
  'video_reference',
  'audio_reference',
])

function generationUnsupported(): never {
  throw new SimHttpError(422, 'MODEL_GENERATION_UNSUPPORTED')
}

export function seedancePixelSize(
  generation: Record<string, unknown>,
): { width: number; height: number } | undefined {
  const resolution = generation.resolution
  const ratio = generation.aspectRatio
  if (typeof resolution !== 'string' || !Object.hasOwn(SEEDANCE_PIXELS, resolution)) return undefined
  if (typeof ratio !== 'string') return undefined
  const table = SEEDANCE_PIXELS[resolution as keyof typeof SEEDANCE_PIXELS]
  if (!Object.hasOwn(table, ratio)) return undefined
  const [width, height] = table[ratio as keyof typeof table]
  return { width, height }
}

function validDurationSec(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 30
}

function validOptionalBoolean(value: unknown): boolean {
  return value === undefined || typeof value === 'boolean'
}

function validSeedanceParameters(parameters: Record<string, unknown>): boolean {
  if (Object.keys(parameters).some((key) => !SEEDANCE_PARAMETER_KEYS.has(key))) return false
  if (typeof parameters.prompt !== 'string' || parameters.prompt.trim().length === 0) return false
  if (!validDurationSec(parameters.durationSec)) return false
  if (!validOptionalBoolean(parameters.draft)) return false
  const omni = parameters.omniReferenceTaskType
  if (omni !== undefined && (typeof omni !== 'string' || !SEEDANCE_OMNI_TASK_TYPES.has(omni))) {
    return false
  }
  return validOptionalBoolean(parameters.watermark) && validOptionalBoolean(parameters.generateAudio)
}

function validSeedanceReferenceRoles(references: unknown): boolean {
  const items = Array.isArray(references) ? references : []
  return items.every(
    (item) => isRecord(item) && typeof item.role === 'string' && SEEDANCE_REFERENCE_ROLES.has(item.role),
  )
}

const SEEDANCE_FRAME_ROLES = new Set(['first_frame', 'last_frame'])
const SEEDANCE_OMNI_ROLES = new Set(['reference', 'video_reference', 'audio_reference'])

function hasSeedanceRole(references: Record<string, unknown>[], roles: ReadonlySet<string>): boolean {
  return references.some((reference) => typeof reference.role === 'string' && roles.has(reference.role))
}

function hasSeedanceVideoSample(references: Record<string, unknown>[]): boolean {
  return references.some((reference) => {
    const sample = reference.sample
    return isRecord(sample) && typeof sample.mediaType === 'string' && sample.mediaType.startsWith('video/')
  })
}

function validSeedanceOmniTaskScene(
  generation: Record<string, unknown>,
  parameters: Record<string, unknown>,
  references: Record<string, unknown>[],
): boolean {
  const omni = parameters.omniReferenceTaskType
  if (omni === 'auto' || omni === 'reference') return true
  if (!hasSeedanceVideoSample(references) || generation.aspectRatio !== 'adaptive') return false
  return omni !== 'edit' || parameters.durationSec === -1
}

function validSeedanceScene(
  generation: Record<string, unknown>,
  parameters: Record<string, unknown>,
): boolean {
  if (parameters.draft === true && generation.resolution !== '480p') return false
  if (parameters.omniReferenceTaskType === undefined) return true
  const references = Array.isArray(generation.references) ? generation.references.filter(isRecord) : []
  if (hasSeedanceRole(references, SEEDANCE_FRAME_ROLES)) return false
  if (!hasSeedanceRole(references, SEEDANCE_OMNI_ROLES)) return false
  return validSeedanceOmniTaskScene(generation, parameters, references)
}

export function validateSeedanceGeneration(
  generation: Record<string, unknown>,
  parameters: Record<string, unknown>,
): void {
  if (generation.kind !== 'video') generationUnsupported()
  if (generation.count !== undefined && generation.count !== 1) generationUnsupported()
  if (generation.workflow !== undefined) generationUnsupported()
  if (seedancePixelSize(generation) === undefined) generationUnsupported()
  if (!validSeedanceParameters(parameters)) generationUnsupported()
  if (!validSeedanceReferenceRoles(generation.references)) generationUnsupported()
  if (!validSeedanceScene(generation, parameters)) generationUnsupported()
}
