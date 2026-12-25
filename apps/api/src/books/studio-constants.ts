import { randomBytes } from 'node:crypto'
import type { StudioCategory, StudioPalette, StudioState } from './studio-types.ts'

export const STUDIO_CATEGORIES: readonly StudioCategory[] = ['code', 'mixed', 'live', 'pages']
export const STUDIO_FPS = 30
export const STUDIO_WIDTH = 1080
export const STUDIO_HEIGHT = 1920
export const MAX_SCENES = 12

export const PALETTES: readonly StudioPalette[] = [
  {
    option: 0,
    label: '纸感编辑排版',
    bg: '#f3f0e8',
    ink: '#183c32',
    accent: '#d95d39',
    paper: '#ffffff',
  },
  {
    option: 1,
    label: '深色知识排版',
    bg: '#111e2b',
    ink: '#f2f0e6',
    accent: '#edb35d',
    paper: '#233548',
  },
  {
    option: 2,
    label: '清爽图解排版',
    bg: '#f4f5f9',
    ink: '#282d45',
    accent: '#6055be',
    paper: '#ffffff',
  },
]

export const MOTIONS: readonly string[] = [
  'type-reveal',
  'branch-map',
  'step-route',
  'split-compare',
  'page-focus',
  'keyword-stack',
  'orbit-detail',
  'timeline-path',
  'page-turn',
  'mask-uncover',
  'grid-explode',
  'book-close',
]

export function emptyStudioState(now = new Date()): StudioState {
  return { schemaVersion: 1, ideas: [], drafts: [], activeDraft: null, updatedAt: now.toISOString() }
}

export function normalizedText(value: string): string {
  let output = ''
  for (const character of value) {
    if (/[\p{L}\p{N}]/u.test(character)) output += character.toLowerCase()
  }
  return output
}

export function randomHexId(): string {
  return randomBytes(8).toString('hex')
}
