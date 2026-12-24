import { defineExtension, type ExtensionDefinition } from './definition.mts'
import { EXTENSION_PERMISSIONS } from './kinds.mts'
import { literal, number, object, oneOf, string } from './schema.mts'

const frameExtractInput = object({
  videoVersionId: string({ minLength: 1 }),
  atMs: number({ integer: true, minimum: 0 }),
})

const frameExtractOutput = object({
  frameVersionId: string({ minLength: 1 }),
  atMs: number({ integer: true, minimum: 0 }),
})

const frameExtractNode = defineExtension({
  kind: 'node',
  name: 'media.frame-extract',
  version: '1.0.0',
  featureId: 'MP-003',
  title: '视频取帧',
  workbenches: ['ic', 'cy', 'jm'],
  permissions: [EXTENSION_PERMISSIONS.mediaRead, EXTENSION_PERMISSIONS.mediaWrite],
  resourceClass: 'vision',
  input: { types: ['video'], schema: frameExtractInput },
  output: { types: ['image'], schema: frameExtractOutput },
  execute: (input) => ({
    frameVersionId: `frame:${input.videoVersionId}:${input.atMs}`,
    atMs: input.atMs,
  }),
})

const seedanceProvider = defineExtension({
  kind: 'provider',
  name: 'model.seedance',
  version: '1.0.0',
  featureId: 'MP-005',
  title: 'Seedance 视频生成',
  workbenches: ['ic', 'jm'],
  permissions: [EXTENSION_PERMISSIONS.modelInvoke, EXTENSION_PERMISSIONS.mediaRead],
  resourceClass: 'generation',
  input: {
    types: ['generation.request'],
    schema: object({
      prompt: string({ minLength: 1, maxLength: 2000 }),
      durationSec: number({ integer: true, minimum: 1, maximum: 30 }),
    }),
  },
  output: {
    types: ['generation.result'],
    schema: object({
      taskId: string({ minLength: 1 }),
      status: oneOf(['queued', 'succeeded']),
    }),
  },
  execute: (input) => ({
    taskId: `seedance:${input.durationSec}`,
    status: 'queued',
  }),
})

const filmGrainEffect = defineExtension({
  kind: 'effect',
  name: 'effect.film-grain',
  version: '1.0.0',
  featureId: 'MP-003',
  title: '胶片颗粒',
  workbenches: ['ic', 'cy', 'jm'],
  permissions: [EXTENSION_PERMISSIONS.mediaRead, EXTENSION_PERMISSIONS.mediaWrite],
  resourceClass: 'render',
  input: {
    types: ['video'],
    schema: object({
      videoVersionId: string({ minLength: 1 }),
      intensity: number({ minimum: 0, maximum: 1 }),
    }),
  },
  output: {
    types: ['video'],
    schema: object({
      videoVersionId: string({ minLength: 1 }),
      effect: literal('film-grain'),
    }),
  },
  execute: (input) => ({
    videoVersionId: `graded:${input.videoVersionId}`,
    effect: 'film-grain',
  }),
})

const mp4Exporter = defineExtension({
  kind: 'exporter',
  name: 'exporter.mp4',
  version: '1.0.0',
  featureId: 'SH-007',
  title: 'MP4 成片导出',
  workbenches: ['ic', 'cy', 'jm'],
  permissions: [EXTENSION_PERMISSIONS.exportDeliver, EXTENSION_PERMISSIONS.mediaRead],
  resourceClass: 'render',
  input: {
    types: ['timeline'],
    schema: object({
      timelineId: string({ minLength: 1 }),
      format: oneOf(['mp4', 'webm']),
    }),
  },
  output: {
    types: ['video/mp4', 'video/webm'],
    schema: object({
      artifactId: string({ minLength: 1 }),
      format: oneOf(['mp4', 'webm']),
    }),
  },
  execute: (input) => ({
    artifactId: `artifact:${input.timelineId}:${input.format}`,
    format: input.format,
  }),
})

export const exampleExtensions: readonly ExtensionDefinition[] = Object.freeze([
  frameExtractNode,
  seedanceProvider,
  filmGrainEffect,
  mp4Exporter,
])
