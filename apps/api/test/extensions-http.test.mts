import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import {
  verifyMultiWorkbenchNamespaceIsolation,
  verifyRevocationIsolation,
  verifyUnauthorizedScopes,
} from './support/extensions-http-access.mts'
import {
  verifyDiscoveryFilters,
  verifyExampleExecution,
  verifyMultiWorkbenchDiscovery,
  verifySingleWorkbenchDiscovery,
  verifyViewerCannotDiscoverOrExecute,
} from './support/extensions-http-catalog.mts'
import { prepareExtensionHttpData, type ExtensionHttpData } from './support/extensions-http-data.mts'
import {
  verifyIncompatibleUpgradeKeepsHistoricalExecution,
  verifyInvalidCallsRejectedAndDesensitized,
} from './support/extensions-http-failures.mts'
import { startExtensionApiHarness } from './support/extensions-http-setup.mts'

let context: FlowContext
let data: ExtensionHttpData
let stop: () => Promise<void> = async () => undefined

before(async () => {
  const harness = await startExtensionApiHarness()
  stop = harness.stop
  context = harness.ctx
  data = await prepareExtensionHttpData(context)
})

after(async () => {
  await stop()
})

test('单工作台与多工作台按授权发现节点、供应商、特效和导出器', async () => {
  await verifySingleWorkbenchDiscovery(context, data)
  await verifyMultiWorkbenchDiscovery(context, data)
})

test('发现筛选覆盖种类、输入输出、版本兼容与非法参数', async () => {
  await verifyDiscoveryFilters(context, data)
})

test('未授权作用域、篡改身份和跨工作台访问统一拒绝且不泄露秘密', async () => {
  await verifyUnauthorizedScopes(context, data)
})

test('只读角色不可发现也不可执行或升级锁定', async () => {
  await verifyViewerCannotDiscoverOrExecute(context, data)
})

test('错误响应脱敏且失败调用不登记产物', async () => {
  await verifyInvalidCallsRejectedAndDesensitized(context, data)
})

test('不兼容升级失败不改变历史锁定版本的执行结果', async () => {
  await verifyIncompatibleUpgradeKeepsHistoricalExecution(context, data)
})

test('四类示例扩展可执行并登记产物，产物按工作台命名空间隔离', async () => {
  await verifyExampleExecution(context, data)
  await verifyMultiWorkbenchNamespaceIsolation(context, data)
})

test('撤权与移除成员后不可访问且产物随新命名空间隔离', async () => {
  await verifyRevocationIsolation(context, data)
})
