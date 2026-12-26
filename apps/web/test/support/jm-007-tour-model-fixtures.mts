import assert from 'node:assert/strict'
import { parseTaskValue } from '../../lib/narration-parse.ts'
import type { TourWriteResult } from '../../lib/narration-tour-results.ts'
import {
  DEFAULT_TOUR_SETTINGS,
  type JmTourDetail,
  type TourCatalog,
  type TourSegmentSummary,
  type TourSnapshot,
} from '../../lib/narration-tour-types.ts'

function area(id: string, title: string) {
  return {
    id,
    title,
    description: `${title}描述`,
    ambience: '明亮',
    sound: '机器声',
    outfits: ['base', 'custom'],
    shot_destinations: ['inspection'],
    destinations: ['inspection', 'packing'],
    routes: [],
  }
}

export const catalog: TourCatalog = {
  themes: {
    factory: {
      title: '产品工厂',
      styles: [
        { id: 'natural', title: '自然风格', description: '自然描述' },
        { id: 'urban', title: '城市风格', description: '城市描述' },
      ],
      areas: [area('production', '生产区'), area('inspection', '检验区'), area('packing', '包装区')],
    },
  },
  outfits: { base: '基础工装', custom: '自定义服装' },
  products: { auto: '按文案判断', bed: '宠物床' },
  defaults: { ...DEFAULT_TOUR_SETTINGS },
}

export function segment(overrides: Partial<TourSegmentSummary> = {}): TourSegmentSummary {
  return {
    index: 0,
    position: 0,
    text: '合成片段文本。',
    duration: 18,
    speech_rate: 1,
    status: 'pending',
    frozen: false,
    has_file: false,
    theme: 'factory',
    style: 'natural',
    area: 'production',
    area_title: '生产区',
    movement: 'walk',
    end_area: 'inspection',
    route: '从生产区走向检验区',
    route_areas: ['production', 'inspection'],
    cut_policy: 'continuous',
    cut_reason: '',
    shot_end_area: '',
    camera: 'follow',
    outfit_mode: 'base',
    outfit_custom: '',
    notes: '',
    ending_pose: 'auto',
    action: '边走边介绍',
    sound: '环境声',
    shots: [{ start: 0, end: 18, kind: 'main', text: '合成片段文本。', description: '描述' }],
    prompt: '合成提示词',
    ...overrides,
  }
}

export const settings = { ...DEFAULT_TOUR_SETTINGS }
export const pacing = {
  duration: 18,
  target: 18,
  planned: 18,
  generation_segments: 1,
  note: '均衡分段',
  warning: '',
}
const routePlan = {
  segment_count: 1,
  total_duration: 18,
  style_title: '自然风格',
  product_title: '按文案判断',
  stops: ['生产区', '检验区'],
  route_text: '生产区 → 检验区',
}

export function snapshot(overrides: Partial<TourSnapshot> = {}): TourSnapshot {
  return {
    kind: 'tour_route',
    format_version: 1,
    task_id: 'jm-task-1',
    task_version: 1,
    route_version: 1,
    source: 'initial',
    style: 'natural',
    theme: 'factory',
    settings,
    pacing,
    segments: [segment()],
    route_plan: routePlan,
    digest: 'digest-v1',
    ...overrides,
  }
}

export const version = {
  id: 'jmtv-1',
  route_version: 1,
  task_version: 1,
  source: 'initial',
  snapshot_digest: 'digest-v1',
  snapshot: snapshot(),
  created_at: '2026-12-25T00:00:00.000Z',
}

export const operation = {
  id: 'jmto-1',
  sequence: 1,
  kind: 'initial',
  before_task_version: 0,
  after_task_version: 1,
  before_route_version: null,
  after_route_version: 1,
  before_snapshot: null,
  after_snapshot: snapshot(),
  updated_segments: [0],
  unchanged_segments: [],
  summary: {},
  created_at: '2026-12-25T00:00:00.000Z',
}

export function detail(overrides: Partial<JmTourDetail> = {}): JmTourDetail {
  return {
    task_id: 'jm-task-1',
    enabled: true,
    locked: false,
    segment_count: 1,
    pending_segments: [0],
    frozen_segments: [],
    settings,
    route_version: 1,
    snapshot: snapshot(),
    segments: [segment()],
    route_versions: [version],
    operations: [operation],
    ...overrides,
  }
}

export function taskFixture() {
  return {
    id: 'jm-task-1',
    projectId: 'project-1',
    name: '合成带看任务',
    kind: 'tour',
    script: '合成文案。',
    scene: '合成场景',
    speed: 1,
    budget: 100,
    spent: 0,
    libraryId: null,
    libraryName: null,
    materialRevision: null,
    modelProfileKey: null,
    modelConfigVersion: null,
    modelParameters: {},
    version: 1,
    createdAt: '2026-12-25T00:00:00.000Z',
    updatedAt: '2026-12-25T00:00:00.000Z',
    segments: [],
    media: { person: null, voice: null },
    tour_settings: settings,
    tour: { enabled: true, locked: false, segment_count: 1, frozen_segments: [], pending_segments: [0] },
  }
}

export function writeResult(overrides: Partial<TourWriteResult> = {}): TourWriteResult {
  const task = parseTaskValue(taskFixture())
  assert.ok(task)
  return {
    task,
    updatedSegments: [1, 2],
    unchangedSegments: [0],
    pacing,
    tour: detail(),
    ...overrides,
  }
}
