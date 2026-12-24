import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

type StagedTarget = {
  stageDir: string
  stagePath: string
  outputPath: string
  publish(): Promise<void>
  cleanup(): Promise<void>
}

async function prepareStagedOutput(outputPath: string, fileName: string): Promise<StagedTarget> {
  const output = resolve(outputPath)
  const parent = dirname(output)
  await mkdir(parent, { recursive: true })
  const stageDir = await mkdtemp(join(parent, '.hypit-stage-'))
  return {
    stageDir,
    stagePath: join(stageDir, fileName),
    outputPath: output,
    async publish() {
      await rename(join(stageDir, fileName), output)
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
): Promise<T> {
  const staged = await prepareStagedOutput(outputPath, fileName)
  try {
    const value = await action(staged.stagePath, staged.stageDir)
    await staged.publish()
    return value
  } catch (error) {
    await staged.cleanup()
    throw error
  }
}
