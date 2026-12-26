import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { publishStagedFile } from '../render/scratch.ts'

type StagedTarget = {
  stageDir: string
  stagePath: string
  outputPath: string
  publish(): Promise<void>
  cleanup(): Promise<void>
}

async function prepareStagedOutput(
  outputPath: string,
  fileName: string,
  stageRoot?: string,
): Promise<StagedTarget> {
  const output = resolve(outputPath)
  await mkdir(dirname(output), { recursive: true })
  const parent = stageRoot === undefined ? dirname(output) : resolve(stageRoot)
  await mkdir(parent, { recursive: true })
  const stageDir = await mkdtemp(join(parent, '.hypit-stage-'))
  return {
    stageDir,
    stagePath: join(stageDir, fileName),
    outputPath: output,
    async publish() {
      await publishStagedFile(join(stageDir, fileName), output)
      await rm(stageDir, { recursive: true, force: true })
    },
    async cleanup() {
      await rm(stageDir, { recursive: true, force: true })
    },
  }
}

export async function withStagedOutput<T>(
  outputPath: string,
  fileName: string,
  action: (stagePath: string, stageDir: string) => Promise<T>,
  options: { stageRoot?: string } = {},
): Promise<T> {
  const staged = await prepareStagedOutput(outputPath, fileName, options.stageRoot)
  try {
    const value = await action(staged.stagePath, staged.stageDir)
    await staged.publish()
    return value
  } catch (error) {
    await staged.cleanup()
    throw error
  }
}
