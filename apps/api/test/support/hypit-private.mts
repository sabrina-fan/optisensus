import { readFileSync } from 'node:fs'
import { fixturePath } from './hypit-fixtures.mts'
import type { PrivateInput } from '../../src/hypit/private-build.ts'

export function privateSample(entryFile = 'one-clip.svml'): PrivateInput {
  const read = (name: string) => readFileSync(fixturePath('project/' + name))
  const run = entryFile.endsWith('.svrun')
  const author = entryFile === 'build.svrun' ? 'preview.svml' : entryFile.replace('.svrun', '.svml')
  const files: Record<string, string> = {
    [author]: read(author).toString(),
    'recipes.svs': read('recipes.svs').toString(),
  }
  if (run) files[entryFile] = read(entryFile).toString()
  const images: Record<string, Buffer> = { 'rounded.png': read('rounded.png') }
  if (author !== 'one-clip.svml') images['flush.png'] = read('flush.png')
  return {
    project: {
      workspaceId: 'workspace',
      ownerNamespace: 'namespace',
      projectId: 'project',
      projectVersion: 4,
    },
    entryFile,
    files,
    images,
  }
}
