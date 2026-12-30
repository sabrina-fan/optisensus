import { expect, test } from '@playwright/test'
import {
  blockLocal,
  loginImageUser,
  openImageWorkbench,
  fillImageForm,
  submitImageForm,
  recordGenerationTraffic,
  waitImageWorkbenchReady,
  expectSucceededTask,
  parseBody,
} from './support/ic-007-image-flow.mts'
import {
  setupImageCreationRuntime,
  IC007_PROFILES,
  projectAssetCount,
} from './support/ic-007-image-runtime.mts'
import { assertArchivedAssets } from './support/ic-007-image-assertions.mts'
import { assertFieldReplay } from './support/field-replay.mts'

const old = {
  prompt: '旧稿红色列车',
  profileKey: IC007_PROFILES.async,
  aspectRatio: '4:3',
  countInput: '1',
}
const next = {
  prompt: '新版蓝色帆船',
  profileKey: IC007_PROFILES.standard,
  aspectRatio: '9:16',
  countInput: '2',
}

test('IC-007 换档案改提示词后重开，按新参数派单一次并归档', async ({ page }) => {
  const runtime = await setupImageCreationRuntime()
  try {
    const blocked = await blockLocal(page, runtime)
    await loginImageUser(page, runtime)
    await openImageWorkbench(page, runtime)
    const prompt = page.getByTestId('image-prompt-input')
    const reopen = async () => {
      await page.reload({ waitUntil: 'networkidle' })
      await waitImageWorkbenchReady(page, runtime)
      return prompt.inputValue()
    }
    await fillImageForm(page, old)
    expect(await reopen()).toBe(old.prompt)
    const traffic = recordGenerationTraffic(page)
    const simulator = runtime.services.modelSimulator
    const before = await projectAssetCount(runtime)
    await fillImageForm(page, next)
    const edited = await prompt.inputValue()
    const restored = await reopen()
    await expect(page.getByTestId('image-profile-select')).toHaveValue(next.profileKey)
    await submitImageForm(page)
    const assets = await expectSucceededTask(page, { ...next, count: 2, referenceAssetIds: [] })
    expect(traffic.submits).toHaveLength(1)
    const body = parseBody(traffic.submits[0]!.body)
    expect(body).toMatchObject({ profileKey: next.profileKey, count: 2, aspectRatio: next.aspectRatio })
    const calls = simulator.requests.filter((r) => r.method === 'POST' && r.path.endsWith('/invocations'))
    expect(calls).toHaveLength(1)
    const wire = calls[0]!.body as { parameters: { prompt: string } }
    expect(wire).toMatchObject({
      profileKey: next.profileKey,
      input: { generation: { count: 2, aspectRatio: next.aspectRatio } },
    })
    expect(simulator.operations.filter((op) => op.kind === 'submit')).toMatchObject([
      { modelId: 'vendor-l-ic-image-v1' },
    ])
    assertFieldReplay(old.prompt, next.prompt, {
      edited,
      restored,
      request: (body.parameters as { prompt: string }).prompt,
      execution: wire.parameters.prompt,
      result: await page.getByTestId('image-task-prompt').textContent(),
    })
    expect(await projectAssetCount(runtime)).toBe(before + 2)
    await assertArchivedAssets(runtime, assets)
    expect(blocked).toEqual([])
    await page.screenshot({ path: test.info().outputPath('field-replay.png'), fullPage: true })
  } finally {
    await runtime.close()
  }
})
