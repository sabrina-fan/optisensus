import { test } from '@playwright/test'
import { runPopostLoggedInFlow } from './support/ic-014-popost-browser.mts'
import {
  runFontFailureAndRecoveryFlow,
  runViewerReadonlyFlow,
} from './support/ic-014-popost-failure-flow.mts'
import { runMixRenderRerenderFlow } from './support/ic-014-popost-flow.mts'
import {
  IC014_EMAIL,
  IC014_VIEWER_EMAIL,
  setupPopostRuntime,
  type PopostRuntime,
} from './support/ic-014-popost-runtime.mts'

let runtime: PopostRuntime

test.beforeAll(async () => {
  runtime = await setupPopostRuntime()
})

test.afterAll(async () => {
  await runtime?.close()
})

test('IC-014 场景编排、混合旁白预览、MP-007-P 内部许可渲染打包与换旁白重渲染', async () => {
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_EMAIL,
    run: async ({ page }) => runMixRenderRerenderFlow(page, runtime),
  })
})

test('IC-014 缺字体阻断不发布错误成片、修正后自研引擎恢复与只读角色', async () => {
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_EMAIL,
    run: async ({ page }) => runFontFailureAndRecoveryFlow(page, runtime),
  })
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_VIEWER_EMAIL,
    run: async ({ page }) => runViewerReadonlyFlow(page, runtime),
  })
})
