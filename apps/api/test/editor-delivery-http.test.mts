import {
  verifyLayerDelivery,
  runResolutionScenario,
  verifyAspect,
} from './support/editor-delivery-resolution.mts'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import { editorContext } from './support/editor-http-flow.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { runAutoEditDeliveryScenario } from './support/editor-delivery-http-auto.mts'
import { runBookDraftDeliveryScenario } from './support/editor-delivery-http-book.mts'
import { runMissingAssetScenario } from './support/editor-delivery-http-missing.mts'
import { runDeliveryGuardsScenario } from './support/editor-delivery-http-guards.mts'

let env: ApiHttpTestEnvironment
let ctx: FlowContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'editordelivery',
    label: '成片与工程交接 API',
    partSizeBytes: 1024 * 1024,
  })
  ctx = editorContext(env)
})

after(async () => {
  await env?.stop()
})

test('CY-016 自动剪辑交接、失败项单独重试、MP4/SRT/ZIP 下载、解包核对、改稿重载再导出与重复交接复用', async () => {
  await runAutoEditDeliveryScenario(ctx, env)
})

test('CY-016 图书草稿交接、图书元数据保留、打开修改重载再导出与重复交接复用', async () => {
  await runBookDraftDeliveryScenario(ctx)
})

test('CY-016 缺素材明确提示且不破坏原任务、历史导出与修订', async () => {
  await runMissingAssetScenario(ctx, env)
})

test('CY-016 权限隔离、viewer 只读、请求篡改、未初始化导出与导出项错误', async () => {
  await runDeliveryGuardsScenario(ctx)
})

test('CY-016 导出规格保留时间线、音轨与字幕，重试和请求重放隔离修订', async () => {
  await runResolutionScenario(ctx, env)
})

test('CY-016 导出规格横片等比居中、方形画面与无声源补轨', async () => {
  await verifyAspect(ctx)
})

test('CY-LAYER-REPLACE 下载三层同帧成片和工程包，单层还原后重新导出', () => verifyLayerDelivery(ctx))
