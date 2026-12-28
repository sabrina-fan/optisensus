import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
export const canvasEstimate = {
  source: 'admin',
  estimate: 1500000,
  available: 2000000,
  priceVersion: 'canvas-v1',
  confirmation: 'b'.repeat(64),
}
export function approveEstimate(t: TestContext) {
  const elements: { textContent?: string; onclick?: () => void }[] = []
  const document = {
    body: { append() {} },
    createElement() {
      const item = {
        dataset: {},
        style: {},
        setAttribute() {},
        append() {},
        remove() {},
        textContent: '',
        returnValue: '',
        onclose: () => {},
        onclick: () => {},
        close(value: string) {
          this.returnValue = value
          this.onclose()
        },
        showModal() {
          assert.ok(elements.some((e) => e.textContent === '管理员估价 ¥1.50'))
          elements.find((e) => e.textContent === '确认生成')?.onclick?.()
        },
      }
      elements.push(item)
      return item
    },
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { value: document, configurable: true })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  })
}
