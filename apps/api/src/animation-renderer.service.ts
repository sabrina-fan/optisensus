import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Injectable } from '@nestjs/common'
import { AnimationError } from './animation/errors.js'
import type { AnimationMode, AnimationSnapshotPayload } from './animation/types.js'
import { renderFixedRecipe } from './render/engine.js'
import type { RenderManifest } from './render/engine-types.js'
import { isRenderError } from './render/errors.js'
import { renderApprovalsFromEnv } from './render/config.js'
import { createRenderWorkRoot } from './render/scratch.js'
import type { RenderRecipe } from './render/recipe.js'

export type AnimationRenderRequest = {
  lookMedia?: ReadonlyMap<string, Buffer> | undefined
  mode: AnimationMode
  snapshot: AnimationSnapshotPayload
  recipe: RenderRecipe
  inputBytes: Buffer
}

export type AnimationRenderResult = {
  manifest: RenderManifest
  outputBytes: Buffer
}

function renderFailure(error: unknown): never {
  if (isRenderError(error)) {
    throw new AnimationError('ANIMATION_RENDER_FAILED', `渲染失败（${error.code}）：${error.message}`)
  }
  throw error
}

@Injectable()
export class SandboxAnimationRenderer {
  async render(input: AnimationRenderRequest): Promise<AnimationRenderResult> {
    const workRoot = await createRenderWorkRoot('optisensus-animation-')
    try {
      return await this.renderIn(workRoot, input)
    } finally {
      await rm(workRoot, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
    }
  }

  private async renderIn(workRoot: string, input: AnimationRenderRequest): Promise<AnimationRenderResult> {
    const inputsRoot = join(workRoot, 'inputs')
    const scratchRoot = join(workRoot, 'scratch')
    const outDir = join(workRoot, 'out')
    await mkdir(inputsRoot, { recursive: true })
    await mkdir(scratchRoot, { recursive: true })
    await mkdir(outDir, { recursive: true })
    const inputPath = join(inputsRoot, input.recipe.input.path)
    await mkdir(dirname(inputPath), { recursive: true })
    await writeFile(inputPath, input.inputBytes, { mode: 0o444 })
    const outputPath = join(outDir, `animation-${input.mode}.mp4`)
    let manifest: RenderManifest
    try {
      manifest = await renderFixedRecipe({
        recipe: input.recipe,
        lookMedia: input.lookMedia,
        inputsRoot,
        outputPath,
        scratchRoot,
        approvals: renderApprovalsFromEnv(),
      })
    } catch (error) {
      return renderFailure(error)
    }
    const outputBytes = await readFile(outputPath)
    return { manifest, outputBytes }
  }
}
