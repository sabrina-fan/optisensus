import { expect } from '@playwright/test'
import { canvasNodes, imageProfiles } from '../lib/business-api/ic.ts'
import {
  archive,
  denied,
  edge,
  installGlobal,
  invocation,
  models,
  node,
  ok,
  picture,
  profile,
  project,
  root,
  target,
  test,
  time,
} from './business-ic-canvas-offline.mts'

const session = '/api/auth/get-session'
const capabilities = root + '/models/capabilities?purpose='
const vision = models + '/vision'
const text = { ...profile, purpose: 'text.generate', capabilities: ['text.generate', 'vision.analyze'] }
const config = {
  ...node,
  id: 'target',
  type: 'config',
  metadata: { generationMode: 'text' },
  ports: [{ id: 'in', direction: 'input', mediaType: 'image' }],
}
const canvas = { ...project, document: { ...project.document, nodes: [node, config], edges: [edge] } }
const run = { ...target, canvas, nodeId: 'target', draft: '描述图片', profile: text }
const request = {
  purpose: 'text.generate',
  profileKey: 'studio',
  parameters: {},
  input: { messages: [{ role: 'user', content: '描述图片' }] },
  references: [picture],
}
const scope = JSON.stringify(canvasNodes.nodeScope(run, request))

test('IC-003 图片能力按工作空间和生成用途查询，拒绝不返回可用模型', async ({ http }) => {
  const query = () => imageProfiles.fetchImageCapabilities(target.workspaceId)
  http.reply = () => ok({ profiles: [profile] })
  expect(await query()).toMatchObject({ ok: true, value: [profile] })
  expect(http.calls.splice(0)).toEqual([['GET', capabilities + 'media.generate']])
  http.reply = denied
  expect(await query()).toMatchObject({ ok: false, kind: 'rejected' })
  expect(http.calls).toEqual([['GET', capabilities + 'media.generate']])
})

function storage() {
  const values = new Map<string, string>()
  const restore = installGlobal('sessionStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  })
  return { values, restore }
}
function respond(path: string, user: string) {
  if (path === session) return ok({ user: { id: user } })
  if (path === archive) return ok({ canvas })
  if (path === capabilities + 'text.generate') return ok({ profiles: [text] })
  if (path === vision)
    return ok({
      replayed: false,
      invocation: {
        ...invocation,
        ...text,
        status: 'succeeded',
        output: { text: '蓝色山峰' },
        completedAt: time,
      },
    })
  return denied()
}

test('IC-003 理解连接图片并按看图账号读取固定系统词，切换账号不能复用', async ({ http }) => {
  const { restore } = storage()
  let actor = 'alice'
  http.reply = (path) => respond(path, actor)
  try {
    const result = await canvasNodes.runNode({
      ...run,
      workspacePrompt: '简述',
      verifyPrompt: async () => {},
    })
    expect(result).toEqual({ id: 'order-1', status: 'succeeded', output: '蓝色山峰' })
    const writes = http.calls.splice(0).filter(([method]) => method !== 'GET')
    expect(writes).toEqual([
      [
        'POST',
        vision,
        {
          ...request,
          input: { messages: [{ role: 'system', content: '简述' }, ...request.input.messages] },
          idempotencyKey: expect.stringMatching(/^ic003-[a-f0-9]{64}$/u),
        },
      ],
    ])
    const read = () => canvasNodes.savedSystem(scope, target.projectId)
    expect(await read()).toMatchObject({ actor: 'alice', value: '简述' })
    actor = 'bob'
    expect(await read()).toMatchObject({ actor: 'bob', value: null })
    http.reply = denied
    await expect(read()).rejects.toThrow(/登录/u)
    expect(http.calls).toEqual(Array.from({ length: 3 }, () => ['GET', session]))
  } finally {
    restore()
  }
})

test('IC-003 视觉调用前复核账号，身份变化不派单、不保存提示词或单号', async ({ http }) => {
  const { values, restore } = storage()
  let actor = 'alice'
  http.reply = (path) => {
    const response = respond(path, actor)
    if (path === session) actor = 'bob'
    return response
  }
  try {
    await expect(
      canvasNodes.runNode({ ...run, workspacePrompt: '简述', verifyPrompt: async () => {} }),
    ).rejects.toThrow(/用户已变化/u)
    expect(http.calls.filter(([, path]) => path === session)).toEqual([
      ['GET', session],
      ['GET', session],
    ])
    expect(http.calls.filter(([method]) => method !== 'GET')).toEqual([])
    expect(values.size).toBe(0)
  } finally {
    restore()
  }
})
