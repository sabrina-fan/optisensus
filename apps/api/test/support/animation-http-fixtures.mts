import { readFileSync } from 'node:fs'
import { fixturePath } from './hypit-fixtures.mts'

export function challengePng(): Buffer {
  return readFileSync(fixturePath('project/rounded.png'))
}
