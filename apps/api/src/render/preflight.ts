import type { PreflightOptions, PreflightResult, PreparedRecipe } from './engine-types.ts'
import {
  expectedOutput,
  fontView,
  fragmentView,
  inputMediaView,
  prepareRecipe,
  probeTranscodeInput,
  resolveTools,
} from './engine-support.ts'
import type { VerifiedInput } from './input.ts'
import { verifyRecipeInput } from './input.ts'
import { defaultRenderApprovals } from './license.ts'
import { RENDER_RECIPE_FORMAT } from './recipe.ts'
import { buildSandboxPlan, SANDBOX_PROFILE } from './sandbox-policy.ts'
import { templateVersionLabel } from './templates.ts'

async function optionalInputMedia(
  prepared: PreparedRecipe,
  verified: VerifiedInput,
  tools: ReturnType<typeof resolveTools>,
): Promise<PreflightResult['inputMedia']> {
  if (prepared.recipe.engine !== 'ffmpeg') return undefined
  return inputMediaView(await probeTranscodeInput(prepared.recipe, verified, tools))
}

function preflightResult(
  prepared: PreparedRecipe,
  verified: VerifiedInput,
  inputMedia: PreflightResult['inputMedia'],
): PreflightResult {
  const font = fontView(prepared)
  const fragment = fragmentView(prepared)
  return {
    status: 'allowed',
    recipeDigest: prepared.digest,
    engine: prepared.recipe.engine,
    license: prepared.license,
    template: {
      id: prepared.template.id,
      version: prepared.template.version,
      label: templateVersionLabel(prepared.template),
      description: prepared.template.description,
    },
    versions: {
      recipe: RENDER_RECIPE_FORMAT,
      template: templateVersionLabel(prepared.template),
      engine: prepared.recipe.engine,
      sandbox: SANDBOX_PROFILE,
    },
    input: {
      path: verified.relativePath,
      sha256: verified.sha256,
      bytes: verified.bytes,
      kind: verified.kind,
    },
    ...(inputMedia === undefined ? {} : { inputMedia }),
    output: expectedOutput(prepared.recipe),
    ...(font === undefined ? {} : { font }),
    ...(fragment === undefined ? {} : { fragment }),
    sandbox: buildSandboxPlan(prepared.recipe.timeoutMs),
    checks: {
      recipeVersion: true,
      templateVersion: true,
      inputSha256: true,
      inputBytes: true,
      inputKind: true,
      license: true,
      font: true,
      fragment: true,
      audio: true,
      frames: true,
      duration: true,
      sandboxPolicy: true,
    },
  }
}

export async function preflightFixedRecipe(options: PreflightOptions): Promise<PreflightResult> {
  const approvals = options.approvals ?? defaultRenderApprovals()
  const prepared = prepareRecipe(options.recipe, approvals)
  const tools = resolveTools(options.tools)
  const verified = await verifyRecipeInput(options.inputsRoot, prepared.recipe.input)
  const inputMedia = await optionalInputMedia(prepared, verified, tools)
  return preflightResult(prepared, verified, inputMedia)
}
