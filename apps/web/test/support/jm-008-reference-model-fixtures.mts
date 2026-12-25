import type { ReferenceHistoryEntry, ReferenceView } from '../../lib/jm-reference-types.ts'

export const SHA_A = 'a'.repeat(64)
export const SHA_B = 'b'.repeat(64)
export const SHA_C = 'c'.repeat(64)
export const SHA_D = 'd'.repeat(64)
export const SHA_E = 'e'.repeat(64)
export const AT = '2026-12-25T00:00:00.000Z'

export function viewOf(view: ReferenceView): ReferenceView {
  return view
}

export function historyOf(entry: ReferenceHistoryEntry): ReferenceHistoryEntry {
  return entry
}

export function processedFixture() {
  return {
    kind: 'video',
    platform_version_id: 'pv_person_1',
    sha256: SHA_A,
    byte_size: 12_345,
    content_type: 'video/mp4',
    file_name: 'person.mp4',
    width: 720,
    height: 1280,
    audio: false,
    version: 'head-motion-v2-min-pixels',
    crop: { x: 72, y: 160, width: 500, height: 700 },
    trim: { start: 1, duration: 2 },
    holder_id: 'jm-ref:holder-secret',
    user_id: 'usr_secret',
    workspace_id: 'ws_secret',
    owner_namespace: 'ns_secret',
  }
}

export function referenceFixture(overrides: Record<string, unknown> = {}) {
  return {
    role: 'person',
    revision: 2,
    status: 'active',
    source: {
      kind: 'upload',
      platform_version_id: 'pv_src_person_1',
      sha256: SHA_A,
      byte_size: 20_000,
      content_type: 'video/mp4',
      file_name: 'person.mp4',
      width: 720,
      height: 1280,
      holder_id: 'source-holder-secret',
    },
    processed: processedFixture(),
    history: [
      { event: 'bound', revision: 1, platform_version_id: 'pv_person_0', at: AT },
      {
        event: 'replaced',
        revision: 2,
        platform_version_id: 'pv_person_1',
        at: AT,
        previous_revision: 1,
        stale_segment_indexes: [1, 2],
      },
      { event: 'removed', revision: 2, platform_version_id: 'pv_person_1', at: AT },
      {
        event: 'copied_from',
        revision: 1,
        platform_version_id: 'pv_person_1',
        at: AT,
        source_task_id: 'jmt_source',
        source_revision: 3,
      },
    ],
    workspace_id: 'ws_secret',
    owner_namespace: 'ns_secret',
    actor_user_id: 'usr_secret',
    ...overrides,
  }
}

export function extractionFixture() {
  return {
    id: 'jmwe_1',
    cache_key: `wardrobe-v1-${SHA_B}`,
    source_version_id: 'pv_src_first_1',
    source_sha256: SHA_C,
    crop_version: `crop-${SHA_D.slice(0, 16)}`,
    crop_region: { x: 160, y: 320, width: 400, height: 400 },
    platform_version_id: 'pv_wardrobe_1',
    image_sha256: SHA_E,
    byte_size: 512,
    width: 400,
    height: 400,
    execution_id: 'exec_wardrobe_1',
    extracted_at: AT,
    quality: {
      frame_width: 720,
      frame_height: 1280,
      output_width: 400,
      output_height: 400,
      scale: 1,
    },
    holder_id: 'jm-wardrobe:holder-secret',
    user_id: 'usr_secret',
    workspace_id: 'ws_secret',
    owner_namespace: 'ns_secret',
    project_id: 'proj_secret',
    task_id: 'jmt_secret',
    workbench: 'jm',
  }
}

export function wardrobeFixture(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    ready: true,
    stale: false,
    stale_reason: null,
    source: {
      platform_version_id: 'pv_src_first_1',
      file_name: 'first.mp4',
      content_type: 'video/mp4',
      byte_size: 9_000,
      sha256: SHA_C,
      width: 720,
      height: 1280,
      bound_at: AT,
      holder_id: 'secret',
    },
    extraction: extractionFixture(),
    usages: [
      {
        index: 1,
        outfit_mode: 'base',
        outfit_custom: '',
        outfit_key: 'base:',
        same_outfit: true,
        uses_first_segment_wardrobe: true,
        stale: false,
        stale_reason: null,
        extraction_id: 'jmwe_1',
        workspace_id: 'ws_secret',
        user_id: 'usr_secret',
      },
    ],
    ...overrides,
  }
}

function wardrobeReferenceFixture() {
  return referenceFixture({
    role: 'wardrobe',
    revision: 1,
    source: {
      kind: 'upload',
      platform_version_id: 'pv_src_wardrobe_1',
      sha256: SHA_B,
      byte_size: 4_000,
      content_type: 'image/png',
      file_name: 'wardrobe.png',
      width: 400,
      height: 400,
    },
    processed: {
      kind: 'image',
      platform_version_id: 'pv_wardrobe_1',
      sha256: SHA_B,
      byte_size: 3_000,
      content_type: 'image/png',
      file_name: 'wardrobe.png',
      width: 320,
      height: 320,
      audio: null,
      version: 'wardrobe-crop-v1',
      crop: { x: 20, y: 20, width: 320, height: 320 },
      trim: null,
      holder_id: 'jm-ref:secret',
    },
    history: [{ event: 'bound', revision: 1, platform_version_id: 'pv_wardrobe_1', at: AT }],
  })
}

function appearanceCopyFixture() {
  return {
    copy_id: 'jmcp_1',
    source_task_id: 'jmt_source',
    target_task_id: 'jmt_1',
    source_references: [referenceFixture()],
    target_references: [referenceFixture({ history: [] })],
    prompt_history: [
      {
        version: 3,
        segmentIndex: 0,
        previousOverride: null,
        previousPrompt: '原提示词',
        nextOverride: '新提示词',
        reason: 'edit',
        at: AT,
      },
    ],
    budget: {
      source_budget: 300,
      source_spent: 120,
      target_budget: 300,
      target_spent: 0,
      relation: 'copied_without_charge',
      owner_namespace: 'ns_secret',
    },
    segment_map: [
      { source_index: 0, target_index: 0, outfit_changed: false },
      { source_index: 2, target_index: 2, outfit_changed: true, workspace_id: 'ws_secret' },
    ],
    created_at: AT,
    workspace_id: 'ws_secret',
    owner_namespace: 'ns_secret',
  }
}

export function stateFixture(overrides: Record<string, unknown> = {}) {
  return {
    status: 'ok',
    task_id: 'jmt_1',
    task_version: 11,
    references: {
      person: referenceFixture(),
      product: null,
      wardrobe: wardrobeReferenceFixture(),
    },
    first_segment_wardrobe: wardrobeFixture(),
    pending_reconfirm_segment_indexes: [],
    appearance_copies: [appearanceCopyFixture()],
    ...overrides,
  }
}

export function mutationFixture(overrides: Record<string, unknown> = {}) {
  const state = stateFixture()
  const { status: _status, ...stateRest } = state
  return {
    status: 'ok',
    ...stateRest,
    changed: true,
    replaced: false,
    task_version: 12,
    stale_segment_indexes: [],
    blocked_segment_indexes: [],
    unchanged_segment_indexes: [0, 1, 2],
    reference: referenceFixture({ role: 'product' }),
    ...overrides,
  }
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}
