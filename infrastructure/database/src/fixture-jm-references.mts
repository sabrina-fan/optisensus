type Row = Record<string, unknown>

type JmSeed = {
  label: string
  workspaceId: string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'

function scopeOf(seed: JmSeed, ownerNamespace: string): Row {
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace,
    workbench: 'jm',
    projectId: `project-${seed.label}-jm`,
  }
}

type ReferenceRole = 'person' | 'product' | 'wardrobe'

type RoleMedia = {
  kind: 'video' | 'image'
  contentType: string
  fileName: string
  width: number
  height: number
  audio: boolean | null
  version: string
}

const ROLE_MEDIA: Record<ReferenceRole, RoleMedia> = {
  person: {
    kind: 'video',
    contentType: 'video/mp4',
    fileName: '人物参考.mp4',
    width: 720,
    height: 1280,
    audio: false,
    version: 'head-motion-v2-min-pixels',
  },
  product: {
    kind: 'image',
    contentType: 'image/png',
    fileName: '产品参考.png',
    width: 1024,
    height: 1024,
    audio: null,
    version: 'image-crop-v1',
  },
  wardrobe: {
    kind: 'image',
    contentType: 'image/png',
    fileName: '服装参考.png',
    width: 1024,
    height: 1024,
    audio: null,
    version: 'image-crop-v1',
  },
}

function referenceSourceOf(seed: JmSeed, role: ReferenceRole): Row {
  const media = ROLE_MEDIA[role]
  return {
    kind: 'library',
    platform_version_id: `av-${seed.label}-jm-${role}`,
    sha256: '7'.repeat(64),
    byte_size: 1024,
    content_type: media.contentType,
    file_name: media.fileName,
    width: media.width,
    height: media.height,
  }
}

function referenceProcessedOf(seed: JmSeed, role: ReferenceRole, processedVersion: string): Row {
  const media = ROLE_MEDIA[role]
  return {
    kind: media.kind,
    platform_version_id: processedVersion,
    sha256: '8'.repeat(64),
    byte_size: 2048,
    content_type: media.contentType,
    file_name: media.fileName,
    width: media.width,
    height: media.height,
    holder_id: `jm-ref:jm-task-${seed.label}:${role}:1`,
    audio: media.audio,
    version: media.version,
  }
}

export function seedTaskReference(seed: JmSeed, ownerNamespace: string, role: ReferenceRole): Row {
  const processedVersion = `av-${seed.label}-jm-${role}-processed`
  return {
    id: `jm-task-reference-${seed.label}-${role}`,
    taskId: `jm-task-${seed.label}`,
    ...scopeOf(seed, ownerNamespace),
    role,
    revision: 1,
    status: 'active',
    source: referenceSourceOf(seed, role),
    processed: referenceProcessedOf(seed, role, processedVersion),
    history: [
      {
        event: 'bound',
        revision: 1,
        platform_version_id: processedVersion,
        at: CREATED_AT,
      },
    ],
    createdByUserId: `user-${seed.label}`,
    updatedByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function seedReferenceUpload(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `jm-reference-upload-${seed.label}-product`,
    taskId: `jm-task-${seed.label}`,
    ...scopeOf(seed, ownerNamespace),
    role: 'product',
    fileName: '产品参考.png',
    contentType: 'image/png',
    byteSize: BigInt(512),
    status: 'registered',
    platformVersionId: `av-${seed.label}-jm-product`,
    sha256: '9'.repeat(64),
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function seedWardrobeExtraction(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `jm-wardrobe-extraction-${seed.label}`,
    cacheKey: `wardrobe-v1-${'a'.repeat(64)}`,
    taskId: `jm-task-${seed.label}`,
    ...scopeOf(seed, ownerNamespace),
    userId: `user-${seed.label}`,
    sourceVersionId: `av-${seed.label}-jm-source`,
    sourceSha256: '7'.repeat(64),
    cropVersion: `crop-${'b'.repeat(16)}`,
    cropRegion: { x: 0, y: 0, width: 1280, height: 720 },
    platformVersionId: `av-${seed.label}-jm-wardrobe`,
    holderId: `jm-wardrobe:jm-wardrobe-extraction-${seed.label}`,
    imageSha256: 'd'.repeat(64),
    byteSize: BigInt(4096),
    width: 1280,
    height: 720,
    quality: {
      frame_width: 1280,
      frame_height: 720,
      output_width: 1280,
      output_height: 720,
      scale: 1,
    },
    executionId: `exe-fixture-${seed.label}`,
    extractedAt: CREATED_AT,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function seedAppearanceCopy(seed: JmSeed, ownerNamespace: string): Row {
  return {
    id: `jm-appearance-copy-${seed.label}`,
    sourceTaskId: `jm-task-${seed.label}`,
    targetTaskId: `jm-task-${seed.label}-copy`,
    ...scopeOf(seed, ownerNamespace),
    createdByUserId: `user-${seed.label}`,
    sourceReferences: [
      {
        role: 'person',
        revision: 1,
        platform_version_id: `av-${seed.label}-jm-person-processed`,
        sha256: '8'.repeat(64),
      },
    ],
    targetReferences: [
      {
        role: 'person',
        revision: 1,
        platform_version_id: `av-${seed.label}-jm-person-processed`,
        sha256: '8'.repeat(64),
      },
    ],
    promptHistory: [],
    budget: {
      source_budget: 100,
      source_spent: 0,
      target_budget: 100,
      target_spent: 0,
      relation: 'copied_without_charge',
    },
    segmentMap: [{ source_index: 0, target_index: 0, outfit_changed: false }],
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}
