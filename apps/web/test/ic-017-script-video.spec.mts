import { test } from '@playwright/test'
import { runLoggedInFlow } from './support/ic-017-script-video-browser.mts'
import {
  runCrossWorkbenchFlow,
  runMemberCopiesFlow,
  runOwnerCopiesFlow,
  runViewerCopiesFlow,
} from './support/ic-017-script-video-copies-flow.mts'
import { runModelsFlow } from './support/ic-017-script-video-models-flow.mts'
import { runRenderFlow } from './support/ic-017-script-video-render-flow.mts'
import {
  IC017_EMAIL,
  IC017_MEMBER_EMAIL,
  IC017_VIEWER_EMAIL,
  setupScriptVideoRuntime,
  type ScriptVideoRuntime,
} from './support/ic-017-script-video-runtime.mts'

let runtime: ScriptVideoRuntime

test.beforeAll(async () => {
  runtime = await setupScriptVideoRuntime()
})

test.afterEach(() => {
  runtime?.services.modelSimulator.setProfileEnabled(runtime.namespace, 'storyboard-default', true)
})

test.afterAll(async () => {
  await runtime?.close()
})

test('IC-017 示例只读、个人副本隔离与权限', async () => {
  await runLoggedInFlow({
    runtime,
    email: IC017_EMAIL,
    run: async ({ page }) => runOwnerCopiesFlow(page, runtime),
  })
  await runLoggedInFlow({
    runtime,
    email: IC017_MEMBER_EMAIL,
    run: async ({ page }) => runMemberCopiesFlow(page, runtime),
  })
  await runLoggedInFlow({
    runtime,
    email: IC017_VIEWER_EMAIL,
    run: async ({ page }) => runViewerCopiesFlow(page, runtime),
  })
  await runLoggedInFlow({
    runtime,
    email: IC017_EMAIL,
    run: async ({ page }) => runCrossWorkbenchFlow(page, runtime),
  })
})

test('IC-017 AI 分镜、自动生成与失败重试', async () => {
  await runLoggedInFlow({
    runtime,
    email: IC017_EMAIL,
    run: async ({ page }) => runModelsFlow(page, runtime),
  })
})

test('IC-017 隔离渲染失败重试、归档重试与下载授权', async () => {
  await runLoggedInFlow({
    runtime,
    email: IC017_EMAIL,
    run: async ({ page }) => runRenderFlow(page, runtime),
  })
})
