import type { PlatformMediaClient } from '../mp-003-client.js'
import type { Inspection } from '../hypit-remake/inspect.js'
import type { HypitLedger, Mark, MediaOrder, Progress } from './hypit-ledger.js'
import type { PopostPlatformService } from '../popost/platform.service.js'
import type { OutputPlan } from './hypit-policy.js'
import { assistantFail } from './errors.js'

type Spec = Extract<OutputPlan, { action: 'tiles' }>['spec']
type Sheet = { spec: Spec; clock: NonNullable<Progress['clock']> }
export type TileTools = {
  renderTilePage(
    input: Sheet & { frames: readonly (Mark & { jpeg: Buffer })[] },
  ): Promise<{ bytes: Buffer; width: number; height: number }>
}
export type RunInput = {
  order: MediaOrder
  plan: OutputPlan
  authorize: () => Promise<void>
  ledger: HypitLedger
  runtime: Inspection & { media: PlatformMediaClient }
  platform: Pick<PopostPlatformService, 'downloadInput' | 'uploadOutput'>
  tiles?: TileTools
}
export type Session = RunInput & { progress: Progress; checkpoint: () => Promise<void> }
export const byteLimit = 64 * 1024 * 1024
export function unavailable(): never {
  return assistantFail('ASSISTANT_MEDIA_UNAVAILABLE', '媒体许可、核价或运行依赖未就绪')
}
export class InvalidOutput extends Error {}
export function invalidOutput(code = 'media_output_invalid'): never {
  throw new InvalidOutput(code)
}
