import { AnimationError } from './errors.ts'
import { findAnimationRecipe, type AnimationRecipe } from './recipes.ts'
import type { AnimationTemplateDocument } from './types.ts'
import { exactRecord, hasForbiddenTitleChar, identifierOf, integerOf, nonEmptyText } from './values.ts'

const ANIMATION_TEMPLATE_FORMAT = 'optisensus.animation-template@1'

type RawTemplateParts = {
  recipeId: string
  recipeVersion: number
  effect: string
  title: string
  fontFamily: string
  audioMode: string
}

function templateInvalid(): never {
  throw new AnimationError('ANIMATION_TEMPLATE_INVALID', '模板内容不符合动画配方模板约定')
}

function recipeForbidden(): never {
  throw new AnimationError('ANIMATION_RECIPE_FORBIDDEN', '动画配方未获授权')
}

function validTitle(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    Array.from(value).length <= 60 &&
    !hasForbiddenTitleChar(value)
  )
}

function templateFields(record: Record<string, unknown>): RawTemplateParts {
  const recipe = exactRecord(record.recipe, ['id', 'version'])
  const font = exactRecord(record.font, ['family'])
  const audio = exactRecord(record.audio, ['mode'])
  const recipeId = identifierOf(recipe?.id)
  const recipeVersion = integerOf(recipe?.version, 1, 1000)
  const effect = nonEmptyText(record.effect, 64)
  const fontFamily = nonEmptyText(font?.family, 80)
  const audioMode = nonEmptyText(audio?.mode, 32)
  const title = validTitle(record.title) ? record.title : ''
  const fields = [recipeId, recipeVersion, effect, title, fontFamily, audioMode]
  if (fields.some((value) => value === undefined || value === '')) templateInvalid()
  return {
    recipeId: recipeId as string,
    recipeVersion: recipeVersion as number,
    effect: effect as string,
    title,
    fontFamily: fontFamily as string,
    audioMode: audioMode as string,
  }
}

function templateParts(value: unknown): RawTemplateParts {
  const record = exactRecord(value, ['format', 'recipe', 'effect', 'title', 'font', 'audio'])
  if (!record || record.format !== ANIMATION_TEMPLATE_FORMAT) templateInvalid()
  return templateFields(record)
}

function authorizedRecipe(parts: RawTemplateParts): AnimationRecipe {
  const recipe = findAnimationRecipe(parts.recipeId, parts.recipeVersion)
  if (!recipe) recipeForbidden()
  if (parts.effect !== recipe.effect.id) recipeForbidden()
  if (parts.fontFamily !== recipe.font.family) recipeForbidden()
  if (parts.audioMode !== recipe.audio.mode) recipeForbidden()
  return recipe
}

export type ParsedAnimationTemplate = {
  document: AnimationTemplateDocument
  recipe: AnimationRecipe
}

export function parseAnimationTemplateDocument(value: unknown): ParsedAnimationTemplate {
  const parts = templateParts(value)
  const recipe = authorizedRecipe(parts)
  return {
    recipe,
    document: {
      format: ANIMATION_TEMPLATE_FORMAT,
      recipe: { id: recipe.id, version: recipe.version },
      effect: recipe.effect.id,
      title: parts.title,
      font: { family: recipe.font.family },
      audio: { mode: recipe.audio.mode },
    },
  }
}
