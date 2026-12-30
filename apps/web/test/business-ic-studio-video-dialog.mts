import { expect } from '@playwright/test'
import { JSDOM } from 'jsdom'

type Api = { readonly requests: unknown[][] }

/** 在一个隔离文档中运行核价弹窗，并恢复原全球文档。 */
export async function withDialog(api: Api, action: string, run: () => Promise<unknown>) {
  const { window } = new JSDOM()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { value: window.document, configurable: true })
  // jsdom 缺少原生模态方法。业务弹窗、按钮事件和确认令牌均由公开入口处理。
  const proto = window.HTMLDialogElement.prototype
  const opened = new Promise<void>((resolve) => {
    proto.showModal = function () {
      this.open = true
      resolve()
    }
  })
  proto.close = function (value = '') {
    this.returnValue = value
    this.open = false
    this.dispatchEvent(new window.Event('close'))
  }
  try {
    await confirmDialog(api, window, action, opened, run)
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
    window.close()
  }
}

async function confirmDialog(
  api: Api,
  window: JSDOM['window'],
  action: string,
  opened: Promise<void>,
  run: () => Promise<unknown>,
) {
  const pending = run()
  await Promise.race([opened, pending])
  const dialog = window.document.querySelector('dialog')
  expect(dialog?.textContent).toContain('新版 · movie-v2 · 第 2 段')
  expect(dialog?.textContent).toContain('管理员估价 ¥1.50')
  expect(dialog?.textContent).toContain('当前可用 ¥8.00')
  expect(api.requests.slice(0, 2)).toEqual(quoteAndProfileCalls)
  const label = action === '取消' ? '暂不生成' : '确认生成'
  const button = Array.from(window.document.querySelectorAll('button')).find(
    (item) => item.textContent === label,
  )
  expect(button).toBeDefined()
  button?.click()
  if (action === '取消') await expect(pending).rejects.toThrow(/已取消/u)
  else if (action === '提交被拒')
    await expect(pending).rejects.toMatchObject({ status: 403, code: 'ACCESS_DENIED' })
  else expect(await pending).toMatchObject({ copy: { copyId: 'copy/1' }, tasks: [submitted] })
  expect(api.requests.slice(2)).toEqual(action === '取消' ? [] : [confirmCall])
  expect(window.document.querySelector('dialog')).toBeNull()
}

export const quoteCall = [
  'POST',
  '/api/workbench/workspaces/w%201/workbenches/ic/projects/p%202/script-videos/copy%2F1/tasks/retry',
  { version: 3, taskId: 'task-7', videoAction: 'quote' },
]
export const profileCall = [
  'GET',
  '/api/workbench/workspaces/w%201/workbenches/ic/projects/p%202/script-videos/model-profiles?purpose=video.generate',
  '',
]
export const quoteAndProfileCalls = [quoteCall, profileCall]
export const confirmCall = [
  'POST',
  '/api/workbench/workspaces/w%201/workbenches/ic/projects/p%202/script-videos/copy%2F1/tasks/retry',
  { version: 3, taskId: 'task-7', videoAction: 'confirm', confirmation: 'b'.repeat(64) },
]
export const submitted = {
  taskId: 'task-7',
  version: 3,
  kind: 'video',
  itemKey: '2',
  status: 'pending',
  attempt: 2,
  profileKey: 'local-video',
  invocationId: null,
  result: { videoPurpose: 'video.generate' },
  errorCode: null,
  errorMessage: null,
  updatedAt: '2026-01-02T10:00:00Z',
}
