import { resolve } from 'node:path'
import type { PreparedRecipe, RenderManifest, RenderOptions, ResolvedTools } from './engine-types.ts'
import {
  executeEngine,
  prepareRecipe,
  remainingMs,
  resolveTools,
  verifyCleanup,
  verifyOutputFile,
} from './engine-support.ts'
import { assertInputUnchanged, materializeFragment, verifyRecipeInput, type VerifiedInput } from './input.ts'
import { defaultRenderApprovals } from './license.ts'
import { readToolVersions } from './media.ts'
import { buildManifest } from './manifest.ts'
import { buildSandboxEnv } from './sandbox-policy.ts'
import { createSandboxJob } from './sandbox-runtime.ts'
import {
  assertPublishPath,
  cleanupSandboxScratch,
  createSandboxScratch,
  createStageTarget,
  renderScratchBase,
  type SandboxScratch,
  type StageTarget,
} from './scratch.ts'

type RenderIntoStageInput = {
  lookMedia?: ReadonlyMap<string, Buffer> | undefined
  prepared: PreparedRecipe
  verified: VerifiedInput
  tools: ResolvedTools
  scratch: SandboxScratch
  stage: StageTarget
  deadline: number
  outputPath: string
  inputsRoot: string
}

async function renderIntoStage(input: RenderIntoStageInput): Promise<RenderManifest> {
  const { prepared, verified, tools, scratch, stage, deadline } = input
  const env = buildSandboxEnv({
    tmpDir: scratch.tmpDir,
    homeDir: scratch.homeDir,
    configDir: scratch.configDir,
    cacheDir: scratch.cacheDir,
  })
  const job = createSandboxJob(scratch)
  const toolVersions = await readToolVersions(
    { ffmpegPath: tools.ffmpegPath, ffprobePath: tools.ffprobePath },
    env,
    remainingMs(deadline, '工具版本检查'),
    job,
  )
  if (prepared.fragment !== undefined) {
    await materializeFragment(prepared.fragment.source, scratch.inputDir)
  }
  const engineResult = await executeEngine({
    lookMedia: input.lookMedia,
    prepared,
    verified,
    scratch,
    job,
    stagePath: stage.stagePath,
    env,
    tools,
    deadline,
  })
  const output = await verifyOutputFile({
    stagePath: engineResult.stagePath,
    recipe: prepared.recipe,
    job,
    tools,
    env,
    deadline,
  })
  await assertInputUnchanged(input.inputsRoot, prepared.recipe.input, verified.snapshot)
  await stage.publish()
  await cleanupSandboxScratch(scratch)
  verifyCleanup(scratch, stage)
  return buildManifest({
    prepared,
    verified,
    engineResult,
    toolVersions,
    output,
    outputPath: input.outputPath,
    envKeys: Object.keys(env).sort(),
  })
}

export async function renderFixedRecipe(options: RenderOptions): Promise<RenderManifest> {
  const approvals = options.approvals ?? defaultRenderApprovals()
  const prepared = prepareRecipe(options.recipe, approvals)
  const tools = resolveTools(options.tools)
  const inputsRoot = resolve(options.inputsRoot)
  const scratchBase = resolve(options.scratchRoot ?? renderScratchBase())
  const outputPath = assertPublishPath(options.outputPath, inputsRoot, scratchBase)
  const verified = await verifyRecipeInput(inputsRoot, prepared.recipe.input)
  const deadline = Date.now() + prepared.recipe.timeoutMs
  const scratch = await createSandboxScratch(scratchBase)
  let stage: StageTarget | undefined
  try {
    stage = await createStageTarget(outputPath, { stageRoot: scratch.stageDir })
    return await renderIntoStage({
      lookMedia: options.lookMedia,
      prepared,
      verified,
      tools,
      scratch,
      stage,
      deadline,
      outputPath,
      inputsRoot,
    })
  } catch (error) {
    await stage?.cleanup().catch(() => undefined)
    await cleanupSandboxScratch(scratch).catch(() => undefined)
    throw error
  }
}
