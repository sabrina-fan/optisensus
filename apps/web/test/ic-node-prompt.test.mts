import assert from 'node:assert/strict'
import { test } from 'node:test'
import { copyNodePrompt, promptHint } from '../lib/ic/canvas/node-prompt-snapshot.ts'

const node = {
  id: 'photo',
  type: 'image',
  title: '海边',
  position: { x: 0, y: 0 },
  width: 240,
  height: 140,
  ports: [],
  metadata: {
    generationInvocationId: 'task-1',
    prompt: '新输入',
    generationSnapshot: { prompt: '  海面\n落日  ' },
    assetReference: { assetId: 'a', versionId: 'v1' },
  },
}

test('IC-NODE-PROMPT 只复制已授权结果的多行原文，拒绝和无快照均不回退到当前输入', async () => {
  const writes: string[] = []
  const write = async (text: string) => {
    writes.push(text)
  }
  assert.equal(await copyNodePrompt(node, true, write), '已复制原提示词')
  assert.match(await copyNodePrompt(node, false, write), /权限/u)
  assert.match(await copyNodePrompt({ ...node, metadata: { prompt: '新输入' } }, true, write), /没有/u)
  assert.match(
    await copyNodePrompt(node, true, async () => {
      throw Error()
    }),
    /剪贴板/u,
  )
  assert.deepEqual(writes, ['  海面\n落日  '])
  assert.match(promptHint(node), /修改/u)
  assert.match(promptHint({ ...node, type: 'config', metadata: { generationMode: 'audio' } }), /音频/u)
})
