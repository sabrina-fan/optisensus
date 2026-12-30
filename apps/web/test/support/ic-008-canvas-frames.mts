import { readFile } from 'node:fs/promises'
import { expect, type Page, type Response } from '@playwright/test'
import { parseImportArchive } from '../../../api/src/imports/index.ts'
import {
  IC008_ASSETS,
  readArchivedAsset,
  readArchivedVersionLink,
  type VideoRuntime,
} from './ic-008-video-runtime.mts'
import type { CanvasNode, CanvasEdge } from '../../lib/canvas-archive-types.ts'

export async function checkFrameOutput(runtime: VideoRuntime, response: Response) {
  const simulator = runtime.services.modelSimulator
  const request = simulator.requests.findLast((r) => r.method === 'POST' && r.path.endsWith('/invocations'))
  const { grid, tail } = IC008_ASSETS
  const expected = [grid, tail].map((a, i) => ({
    role: i ? 'last_frame' : 'first_frame',
    sample: { assetVersionId: a.versionId, digest: a.digest, mediaType: a.contentType },
  }))
  expect(request?.body).toMatchObject({
    parameters: { prompt: '从湖面摇到月亮', generateAudio: false },
    input: { generation: { kind: 'video', count: 1, references: expected } },
  })
  const result = (await response.json()) as {
    registered: { assetId: string; version: { versionId: string } }[]
  }
  expect(result.registered).toHaveLength(1)
  const output = result.registered[0]!
  expect(await readArchivedAsset(runtime, output.assetId)).toMatchObject({
    category: 'video',
    status: 'active',
    purpose: 'output',
    projectId: runtime.projectId,
  })
  expect(await readArchivedVersionLink(runtime, output.version.versionId)).toMatchObject({
    contentType: 'video/mp4',
    versionNumber: 1,
    platformVersionId: output.version.versionId,
  })
  console.log(
    '合成模型实收与归档核对通过',
    expected.map((r) => [r.role, r.sample.assetVersionId, r.sample.mediaType]),
    result.registered.length,
  )
}

async function exportGraph(page: Page) {
  const pending = page.waitForEvent('download')
  await page.getByTestId('archive-export-button').click()
  const file = await pending
  const parsed = parseImportArchive(await readFile(await file.path()), {
    fileName: file.suggestedFilename(),
    workbench: 'ic',
  })
  expect(parsed.report.ready).toBe(true)
  return parsed.projects[0]!.snapshot as { nodes: CanvasNode[]; connections: CanvasEdge[] }
}

export async function checkCleared(page: Page) {
  const graph = await exportGraph(page)
  const config = graph.nodes.find((n) => n.id === 'clip')!
  expect(config.metadata).not.toHaveProperty('firstFrameNodeId')
  expect(config.metadata).not.toHaveProperty('lastFrameNodeId')
  expect(config.metadata.composerContent).toBe('从湖面摇到月亮')
  expect(graph.connections.map((e) => e.referenceOrder)).toEqual([1, 0])
}

async function duplicate(page: Page) {
  const board = page.getByTestId('board')
  const nodes = page.getByTestId('board-node')
  await expect(nodes).toHaveCount(3)
  await board.scrollIntoViewIfNeeded()
  const rect = (await board.boundingBox())!
  await page.mouse.move(rect.x + 90, rect.y + 88)
  await page.mouse.down()
  await page.mouse.move(rect.x + 895, rect.y + 325, { steps: 8 })
  await page.mouse.up()
  await expect(board.locator('[data-node][data-selected=true]')).toHaveCount(3)
  await board.focus()
  await board.evaluate((el) => {
    const clipboardData = new DataTransfer()
    for (const event of ['copy', 'paste'])
      el.dispatchEvent(new ClipboardEvent(event, { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect(nodes).toHaveCount(6)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(nodes).toHaveCount(3)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(nodes).toHaveCount(6)
  await page.getByTestId('board-save').click()
  await expect(page.getByTestId('board-status')).toContainText('已保存')
  await page.reload()
  await expect(nodes).toHaveCount(6)
}

export async function checkCopiedFrames(page: Page) {
  await duplicate(page)
  await page.getByRole('button', { name: '节点工具', exact: true }).click()
  const graph = await exportGraph(page)
  expect(graph.nodes).toHaveLength(6)
  expect(graph.connections).toHaveLength(4)
  const other = graph.nodes.filter((n) => !['lake', 'moon', 'clip'].includes(n.id))
  const first = other.find((n) => n.title === '湖面')!.id
  const last = other.find((n) => n.title === '月亮')!.id
  const copy = other.find((n) => n.type === 'config')!
  expect(copy.metadata).toMatchObject({ firstFrameNodeId: first, lastFrameNodeId: last })
  expect(graph.nodes.find((n) => n.id === 'clip')?.metadata).toMatchObject({
    firstFrameNodeId: 'lake',
    lastFrameNodeId: 'moon',
  })
  expect(
    graph.connections.filter((e) => e.toNodeId === copy.id).map((e) => [e.fromNodeId, e.referenceOrder]),
  ).toEqual([
    [first, 1],
    [last, 0],
  ])
  const panel = page.getByTestId('canvas-node-generation')
  await panel.getByLabel('生成节点').selectOption(copy.id)
  await panel.getByLabel('模型档案').selectOption('video-ic')
  await expect(panel.getByLabel('首帧', { exact: true })).toHaveValue(first)
  await expect(panel.getByLabel('尾帧', { exact: true })).toHaveValue(last)
}

export function barrier() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
