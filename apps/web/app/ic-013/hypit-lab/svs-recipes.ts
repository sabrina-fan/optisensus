import { failInvalid } from './svml-common.ts'
import type { PreviewRecipe, PreviewRecipes } from './svml-types.ts'

function parseRecipeProps(block: string): PreviewRecipe {
  const props: PreviewRecipe = {}
  for (const match of block.matchAll(/([A-Za-z][\w-]*)\s*:\s*([^;]+);/gu)) {
    const name = match[1]
    const value = match[2]
    if (name === undefined || value === undefined) continue
    props[name] = value.trim()
  }
  return props
}

export function parseRecipesSheet(source: string): PreviewRecipes {
  if (!source.includes('<?svml using="@hypit/recipe@1"?>')) {
    failInvalid('SVS 缺少 @hypit/recipe@1 头部')
  }
  const cleaned = source.replace(/\/\*[\s\S]*?\*\//gu, '')
  const open = cleaned.match(/<sheet\b[^>]*>/u)
  if (open === null || open.index === undefined) failInvalid('SVS 缺少 <sheet>')
  if (!open[0].includes('version="1"')) failInvalid('SVS 根元素必须是 <sheet version="1">')
  const bodyStart = open.index + open[0].length
  const bodyEnd = cleaned.indexOf('</sheet>', bodyStart)
  if (bodyEnd < 0) failInvalid('SVS 缺少 </sheet>')
  const recipes: PreviewRecipes = {}
  const body = cleaned.slice(bodyStart, bodyEnd)
  for (const match of body.matchAll(/([A-Za-z][\w.-]*)\s*\{([^}]*)\}/gu)) {
    const name = match[1]
    const block = match[2]
    if (name === undefined || block === undefined) continue
    recipes[name] = parseRecipeProps(block)
  }
  if (Object.keys(recipes).length === 0) failInvalid('SVS 未声明任何配方')
  return recipes
}
