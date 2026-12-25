import type { RenderEngineId } from '../render/license.ts'
import { RENDER_LIMITS } from '../render/recipe.ts'
import type { AnimationImageType } from './types.ts'

export type AnimationRecipe = {
  id: string
  version: number
  label: string
  description: string
  engine: RenderEngineId
  renderTemplate: { id: string; version: number }
  input: { kind: 'image'; contentTypes: readonly AnimationImageType[] }
  effect: { id: string; label: string }
  font: { family: string; license: string }
  audio: { mode: 'silent' }
  timeoutMs: number
  limits: {
    minDimension: number
    maxWidth: number
    maxHeight: number
    maxPixels: number
    minFps: number
    maxFps: number
    minFrames: number
    maxFrames: number
    maxDurationSeconds: number
    maxImageBytes: number
  }
}

const ANIMATION_RECIPES: readonly AnimationRecipe[] = [
  {
    id: 'card-motion',
    version: 1,
    label: '卡片动效',
    description: '受控静态卡片模板：单张图片 + 标题 + 中文字体 + 动态进度条，静音 H.264 输出',
    engine: 'chromium-static',
    renderTemplate: { id: 'card', version: 1 },
    input: { kind: 'image', contentTypes: ['image/png', 'image/jpeg'] },
    effect: { id: 'motion-bar', label: '动态进度条' },
    font: { family: 'Noto Sans CJK SC', license: 'OFL-1.1' },
    audio: { mode: 'silent' },
    timeoutMs: 45_000,
    limits: {
      minDimension: RENDER_LIMITS.minDimension,
      maxWidth: RENDER_LIMITS.maxWidth,
      maxHeight: RENDER_LIMITS.maxHeight,
      maxPixels: RENDER_LIMITS.maxPixels,
      minFps: 1,
      maxFps: 30,
      minFrames: 1,
      maxFrames: 60,
      maxDurationSeconds: RENDER_LIMITS.maxDurationSeconds,
      maxImageBytes: RENDER_LIMITS.maxImageBytes,
    },
  },
]

export function findAnimationRecipe(id: string, version: number): AnimationRecipe | undefined {
  return ANIMATION_RECIPES.find((recipe) => recipe.id === id && recipe.version === version)
}

function animationRecipeView(recipe: AnimationRecipe): AnimationRecipe {
  return {
    ...recipe,
    renderTemplate: { ...recipe.renderTemplate },
    input: { kind: recipe.input.kind, contentTypes: [...recipe.input.contentTypes] },
    effect: { ...recipe.effect },
    font: { ...recipe.font },
    audio: { ...recipe.audio },
    limits: { ...recipe.limits },
  }
}

export function animationRecipesView(): AnimationRecipe[] {
  return ANIMATION_RECIPES.map(animationRecipeView)
}
