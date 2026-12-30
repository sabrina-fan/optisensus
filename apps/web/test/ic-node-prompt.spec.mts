import { expect, test } from '@playwright/test'
import { nodeHost } from './ic-node-html.mts'

test('IC-NODE-PROMPT HTML 改稿后复制原始多行输入，无反推或生成请求', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const calls = await nodeHost(
    page,
    '../lib/ic/canvas/node-prompt-snapshot.ts',
    `
    <h1>图片生成</h1><textarea aria-label="提示词"></textarea>
    <button>复制原提示词</button><output></output>
    <script type="module">
      import {copyNodePrompt,promptHint} from '/entry.js'
      const node = {type:'image',metadata:{generationInvocationId:'job',generationSnapshot:{prompt:'晨光\\n海面'}}}
      const draft = document.querySelector('textarea')
      draft.placeholder = promptHint(node)
      draft.oninput = () => node.metadata.prompt = draft.value
      document.querySelector('button').onclick = async () => {
        document.querySelector('output').textContent = await copyNodePrompt(node,true)
      }
    </script>`,
  )
  await page.getByLabel('提示词').fill('新草稿')
  await page.getByRole('button').click()
  await expect(page.locator('output')).toHaveText('已复制原提示词')
  await page.screenshot({ path: '../../.cache/ic-node/prompt-html.png' })
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('晨光\n海面')
  await expect(page.getByLabel('提示词')).toHaveValue('新草稿')
  expect(calls).toEqual([])
})

test('IC-NODE-PROMPT React 取消、确认、切换和复制原文互不串稿', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const { nodePage } = await import('./ic-node-react.mts')
  await nodePage(page, async ({ photo, movie, read }) => {
    await samePrompt(page, (await read()).nodes[1]!)
    const panel = page.getByTestId('canvas-node-generation')
    const choose = panel.getByLabel('生成节点')
    const draft = panel.locator('#node-draft')
    await choose.selectOption(photo.id)
    await expect(draft).toHaveValue('改稿')
    await panel.getByRole('button', { name: '放大编辑' }).click()
    const modal = page.getByRole('dialog', { name: '编辑提示词' })
    const text = modal.getByLabel('放大提示词')
    await text.fill('取消这一稿')
    await modal.getByRole('button', { name: '取消' }).click()
    await expect(draft).toHaveValue('改稿')
    await panel.getByRole('button', { name: '放大编辑' }).click()
    await text.fill('海面泛起金色微光\n远处一艘白帆船')
    await modal.screenshot({ path: '../../.cache/ic-node/prompt.png' })
    await modal.getByRole('button', { name: '确认编辑' }).click()
    await expect(draft).toHaveValue('海面泛起金色微光\n远处一艘白帆船')
    await choose.selectOption(movie.id)
    await expect(draft).toHaveValue('慢慢推近')
    await expect(draft).toHaveAttribute('placeholder', /视频/u)
    await page
      .locator('[data-node="' + photo.id + '"]')
      .first()
      .click()
    const copy = page.getByRole('button', { name: '复制原提示词' })
    await copy.click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('晨光\n海面')
    await expect(draft).toHaveValue('慢慢推近')
    await page.getByTestId('board').screenshot({ path: '../../.cache/ic-node/prompt-copy.png' })
    await choose.selectOption(photo.id)
    await expect(draft).toHaveValue('海面泛起金色微光\n远处一艘白帆船')
    await page.route(
      '**/canvases/*',
      (r) => r.fulfill({ status: 403, json: { code: 'CANVAS_WORKBENCH_FORBIDDEN', message: '权限已变化' } }),
      { times: 1 },
    )
    await page.evaluate(() => navigator.clipboard.writeText('保留原内容'))
    await copy.click()
    await expect(page.getByRole('status').filter({ hasText: '没有读取这张图片的权限' }).first()).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('保留原内容')
  })
})

async function samePrompt(
  page: import('@playwright/test').Page,
  photo: import('../lib/canvas-archive-types.ts').CanvasNode,
) {
  const html = await page.context().newPage()
  try {
    const unexpected = await nodeHost(
      html,
      '../lib/ic/canvas/node-prompt-snapshot.ts',
      `
      <h1>图片生成</h1><p>改稿</p><button>复制原提示词</button><output></output>
      <script type="module">
        import {copyNodePrompt} from '/entry.js'
        document.querySelector('button').onclick=async()=>{
          document.querySelector('output').textContent=await copyNodePrompt(${JSON.stringify(photo)},true)
        }
      </script>`,
    )
    await html.getByRole('button').click()
    await expect(html.locator('output')).toHaveText('已复制原提示词')
    expect(await html.evaluate(() => navigator.clipboard.readText())).toBe('晨光\n海面')
    await html.evaluate(() => navigator.clipboard.writeText(''))
    expect(unexpected).toEqual([])
  } finally {
    await html.close()
    await page.bringToFront()
  }
}
