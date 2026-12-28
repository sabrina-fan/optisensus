import type { CardLayout } from './card-layout.ts'

// Fractions of the render span (frames - 1). The caption stays visible through the last frame.
export const captionFade = {
  'atlas-route': { start: 0, end: 0 },
  'index-board': { start: 0.25, end: 0.5 },
  'stage-dark': { start: 0, end: 0.25 },
} satisfies Record<CardLayout['layoutKey'], { start: number; end: number }>
