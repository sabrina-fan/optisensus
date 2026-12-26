import { basename } from 'node:path'
import type { EngineResult, ManifestInput, PreparedRecipe, RenderManifest } from './engine-types.ts'
import { fragmentView } from './engine-support.ts'
import { RENDER_RECIPE_FORMAT, type RenderRecipe } from './recipe.ts'
import { buildSandboxPlan, SANDBOX_PROFILE } from './sandbox-policy.ts'
import { templateVersionLabel, type RenderTemplate } from './templates.ts'

function manifestVersions(input: {
  recipe: RenderRecipe
  template: RenderTemplate
  toolVersions: { ffmpeg: string; ffprobe: string }
  engineResult: EngineResult
}): RenderManifest['versions'] {
  const engineVersion =
    input.recipe.engine === 'chromium-static'
      ? `${input.engineResult.chromiumVersion ?? 'unknown'} / ${input.toolVersions.ffmpeg}`
      : input.toolVersions.ffmpeg
  return {
    recipe: RENDER_RECIPE_FORMAT,
    template: templateVersionLabel(input.template),
    engine: input.recipe.engine,
    engineVersion,
    ffmpeg: input.toolVersions.ffmpeg,
    ffprobe: input.toolVersions.ffprobe,
    chromium: input.engineResult.chromiumVersion,
    node: process.version,
    sandbox: SANDBOX_PROFILE,
  }
}

function manifestOutput(output: ManifestInput['output'], outputPath: string): RenderManifest['output'] {
  return {
    ...output.summary,
    fileName: basename(outputPath),
    sha256: output.sha256,
    bytes: output.bytes.length,
  }
}

function manifestSandbox(
  prepared: PreparedRecipe,
  engineResult: EngineResult,
  envKeys: string[],
): RenderManifest['sandbox'] {
  return {
    plan: buildSandboxPlan(prepared.recipe.timeoutMs),
    runtime: {
      envKeys,
      scratchCleaned: true,
      stageCleaned: true,
      networkBlocked: engineResult.networkBlocked,
      originalUnchanged: true,
    },
  }
}

export function buildManifest(input: ManifestInput): RenderManifest {
  const { prepared, verified, engineResult, output } = input
  const fragment = fragmentView(prepared)
  const manifest: RenderManifest = {
    format: 'optisensus.render-manifest@1',
    version: 1,
    ok: true,
    ...(prepared.recipe.layout ? { layout: prepared.recipe.layout } : {}),
    recipeDigest: prepared.digest,
    engine: prepared.recipe.engine,
    license: prepared.license,
    template: { id: prepared.template.id, version: prepared.template.version },
    versions: manifestVersions({
      recipe: prepared.recipe,
      template: prepared.template,
      toolVersions: input.toolVersions,
      engineResult,
    }),
    input: {
      path: verified.relativePath,
      sha256: verified.sha256,
      bytes: verified.bytes,
      kind: verified.kind,
      unchanged: true,
    },
    output: manifestOutput(output, input.outputPath),
    sandbox: manifestSandbox(prepared, engineResult, input.envKeys),
    checks: {
      recipeVersion: true,
      templateVersion: true,
      inputSha256: true,
      inputBytes: true,
      inputKind: true,
      originalUnchanged: true,
      font: true,
      fragment: true,
      frames: true,
      audio: true,
      duration: true,
      versions: true,
      tempFiles: true,
      networkBlocked: true,
    },
  }
  return {
    ...manifest,
    ...(fragment === undefined ? {} : { fragment }),
    ...(engineResult.font === undefined ? {} : { font: engineResult.font }),
  }
}
