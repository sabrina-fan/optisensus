import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Injectable } from '@nestjs/common'
import { renderApprovalsFromEnv } from '../render/config.js'
import { renderFixedRecipe } from '../render/engine.js'
import type { RenderManifest } from '../render/engine-types.js'
import { isRenderError } from '../render/errors.js'
import type { RenderRecipe } from '../render/recipe.js'
import { createRenderWorkRoot } from '../render/scratch.js'
import { ScriptVideoError } from './errors.ts'

export type ScriptRenderResult = {
  manifest: RenderManifest
  outputBytes: Buffer
}

function renderFailure(error: unknown): never {
  if (isRenderError(error)) {
    throw new ScriptVideoError(
      'SCRIPT_VIDEO_RENDER_FAILED',
      `隔离渲染失败（${error.code}）：${error.message}`,
    )
  }
  throw error
}

@Injectable()
export class ScriptVideoRenderer {
  async render(recipe: RenderRecipe, png: Buffer): Promise<ScriptRenderResult> {
    const workRoot = await createRenderWorkRoot('optisensus-script-video-')
    try {
      const inputsRoot = join(workRoot, 'inputs')
      const scratchRoot = join(workRoot, 'scratch')
      const outDir = join(workRoot, 'out')
      await mkdir(inputsRoot, { recursive: true })
      await mkdir(scratchRoot, { recursive: true })
      await mkdir(outDir, { recursive: true })
      const inputPath = join(inputsRoot, recipe.input.path)
      await mkdir(dirname(inputPath), { recursive: true })
      await writeFile(inputPath, png, { mode: 0o444 })
      const outputPath = join(outDir, 'card.mp4')
      let manifest: RenderManifest
      try {
        manifest = await renderFixedRecipe({
          recipe,
          inputsRoot,
          outputPath,
          scratchRoot,
          approvals: renderApprovalsFromEnv(),
        })
      } catch (error) {
        return renderFailure(error)
      }
      return { manifest, outputBytes: await readFile(outputPath) }
    } finally {
      await rm(workRoot, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
    }
  }
}
