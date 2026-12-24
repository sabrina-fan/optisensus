import type { Page } from '@playwright/test'
import { clean, squash } from './ui-001-layout-audit.mts'

type FocusedDescriptor = {
  desc: string
  focusVisible: boolean
  outline: string
}

type RawFocusedSnapshot = {
  tag: string
  testId: string
  aria: string | null
  labelledByText: string
  labelsText: string
  inner: string
  value: string
  title: string | null
  placeholder: string | null
  x: number
  y: number
  outlineStyle: string
  outlineWidth: string
}

type FocusedSnapshot = {
  tag: string
  testId: string
  ariaLabel: string
  labelledByText: string
  labelsText: string
  innerText: string
  value: string
  title: string
  placeholder: string
  x: number
  y: number
  focusVisible: boolean
  outline: string
}

function focusedSnapshot(raw: RawFocusedSnapshot): FocusedSnapshot {
  return {
    tag: raw.tag,
    testId: raw.testId,
    ariaLabel: clean(raw.aria),
    labelledByText: squash(raw.labelledByText),
    labelsText: squash(raw.labelsText),
    innerText: squash(raw.inner),
    value: raw.value,
    title: clean(raw.title),
    placeholder: clean(raw.placeholder),
    x: raw.x,
    y: raw.y,
    focusVisible: raw.outlineStyle !== 'none' && Number.parseFloat(raw.outlineWidth) >= 1,
    outline: `${raw.outlineStyle} ${raw.outlineWidth}`,
  }
}

async function readFocusedSnapshot(page: Page): Promise<FocusedSnapshot | null> {
  const raw = await page.evaluate((): RawFocusedSnapshot | null => {
    const element = document.activeElement
    if (!(element instanceof HTMLElement) || element === document.body) return null
    const labels = 'labels' in element ? (element as HTMLInputElement).labels : null
    const labelIds = element.getAttribute('aria-labelledby') ?? ''
    const labelledByText = labelIds
      .split(/\s+/u)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
    const labelsText = labels
      ? Array.from(labels)
          .map((label) => label.textContent ?? '')
          .join(' ')
      : ''
    const rect = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    const isInput = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
    let value = ''
    if (isInput) value = element.value
    return {
      tag: element.tagName.toLowerCase(),
      testId: element.getAttribute('data-testid') ?? '',
      aria: element.getAttribute('aria-label'),
      labelledByText,
      labelsText,
      inner: element.innerText,
      value,
      title: element.getAttribute('title'),
      placeholder: element.getAttribute('placeholder'),
      x: rect.x,
      y: rect.y + window.scrollY,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
    }
  })
  return raw ? focusedSnapshot(raw) : null
}

function focusedDescriptor(snapshot: FocusedSnapshot): FocusedDescriptor {
  const candidates = [
    snapshot.ariaLabel,
    snapshot.labelledByText,
    snapshot.labelsText,
    snapshot.innerText,
    snapshot.value,
    snapshot.title,
    snapshot.placeholder,
  ]
  const name = candidates.find((value) => value !== '') ?? ''
  const testId = snapshot.testId ? `#${snapshot.testId}` : ''
  return {
    desc: `${snapshot.tag}${testId}:${name.slice(0, 72)}@${Math.round(snapshot.x)},${Math.round(snapshot.y)}`,
    focusVisible: snapshot.focusVisible,
    outline: snapshot.outline,
  }
}

export async function captureFocusOrder(page: Page): Promise<string[]> {
  await page.evaluate(() => {
    const active = document.activeElement
    if (active instanceof HTMLElement) active.blur()
    window.scrollTo(0, 0)
  })
  const order: string[] = []
  let first: string | undefined
  for (let index = 0; index < 32; index += 1) {
    await page.keyboard.press('Tab')
    const snapshot = await readFocusedSnapshot(page)
    if (!snapshot) break
    const current = focusedDescriptor(snapshot)
    if (first === undefined) first = current.desc
    else if (current.desc === first) break
    if (!current.focusVisible) {
      throw new Error(`[UI-001] 键盘焦点不可见: ${current.desc}（outline=${current.outline}）`)
    }
    order.push(current.desc)
    if (order.length >= 30) break
  }
  return order
}
