import assert from 'node:assert/strict'
import type { Page } from '@playwright/test'
import type { BaselineTheme } from './ui-001-catalog.mts'

export type LayoutInspection = {
  overflowX: number
  h1Count: number
  theme: string
  preference: string
  issues: string[]
}

type RawControl = {
  tag: string
  testId: string
  display: string
  visibility: string
  opacity: string
  width: number
  height: number
  left: number
  right: number
  inner: string
  aria: string | null
  labelledByText: string
  labelsText: string
  title: string | null
  placeholder: string | null
  name: string | null
}

type AccessibleFields = {
  ariaLabel: string
  labelledByText: string
  labelsText: string
  innerText: string
  title: string
  placeholder: string
  name: string
}

type ControlSnapshot = AccessibleFields & {
  description: string
  left: number
  right: number
}

type LayoutMetrics = {
  viewportWidth: number
  overflowX: number
  h1Count: number
  theme: string
  preference: string
}

export function clean(value: string | null | undefined): string {
  if (!value) return ''
  return value.trim()
}

export function squash(value: string | null | undefined): string {
  return clean(value).replace(/\s+/gu, ' ').trim()
}

function isVisibleControl(control: RawControl): boolean {
  if (control.display === 'none' || control.visibility === 'hidden') return false
  if (Number.parseFloat(control.opacity) === 0) return false
  return control.width >= 1 && control.height >= 1
}

function accessibleFields(raw: RawControl): AccessibleFields {
  return {
    ariaLabel: clean(raw.aria),
    labelledByText: squash(raw.labelledByText),
    labelsText: squash(raw.labelsText),
    innerText: squash(raw.inner),
    title: clean(raw.title),
    placeholder: clean(raw.placeholder),
    name: clean(raw.name),
  }
}

function controlDescription(tag: string, testId: string, inner: string, aria: string | null): string {
  const label = squash(inner || aria).slice(0, 48)
  const id = testId ? `#${testId}` : ''
  const quoted = label ? ` "${label}"` : ''
  return `<${tag}${id}${quoted}>`
}

function toControlSnapshot(raw: RawControl): ControlSnapshot {
  return {
    description: controlDescription(raw.tag, raw.testId, raw.inner, raw.aria),
    ...accessibleFields(raw),
    left: raw.left,
    right: raw.right,
  }
}

async function collectRawControls(page: Page): Promise<RawControl[]> {
  return page.evaluate(() => {
    const selector = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"]'
    return Array.from(document.querySelectorAll<HTMLElement>(selector)).map((element) => {
      const style = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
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
      return {
        tag: element.tagName.toLowerCase(),
        testId: element.getAttribute('data-testid') ?? '',
        display: style.display,
        visibility: style.visibility,
        opacity: style.opacity,
        width: rect.width,
        height: rect.height,
        left: rect.left,
        right: rect.right,
        inner: element.innerText,
        aria: element.getAttribute('aria-label'),
        labelledByText,
        labelsText,
        title: element.getAttribute('title'),
        placeholder: element.getAttribute('placeholder'),
        name: element.getAttribute('name'),
      }
    })
  })
}

async function collectControls(page: Page): Promise<ControlSnapshot[]> {
  const raw = await collectRawControls(page)
  return raw.filter(isVisibleControl).map(toControlSnapshot)
}

async function collectOcclusion(page: Page): Promise<Array<string | null>> {
  return page.evaluate(() => {
    const selector = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"]'
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight
    function describe(element: Element): string {
      const html = element as HTMLElement
      const testId = html.getAttribute('data-testid')
      const text = (html.innerText || html.getAttribute('aria-label') || '')
        .replace(/\s+/gu, ' ')
        .trim()
        .slice(0, 48)
      return `<${html.tagName.toLowerCase()}${testId ? `#${testId}` : ''}${text ? ` "${text}"` : ''}>`
    }
    function hitDescriptor(element: HTMLElement, rect: DOMRect): string | null {
      if (rect.top < 0 || rect.bottom > viewportHeight) return null
      const x = Math.min(Math.max(rect.left + rect.width / 2, 0), viewportWidth - 1)
      const y = Math.min(Math.max(rect.top + rect.height / 2, 0), viewportHeight - 1)
      const hit = document.elementFromPoint(x, y)
      if (!hit || element.contains(hit) || hit.contains(element)) return null
      return describe(hit)
    }
    const hits: Array<string | null> = []
    for (const element of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
      const style = getComputedStyle(element)
      if (style.display === 'none' || style.visibility === 'hidden') continue
      if (Number.parseFloat(style.opacity) === 0) continue
      const rect = element.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) continue
      hits.push(hitDescriptor(element, rect))
    }
    return hits
  })
}

async function inspectResponsiveNav(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = window.innerWidth
    const issues: string[] = []
    function describe(element: Element): string {
      const html = element as HTMLElement
      const testId = html.getAttribute('data-testid')
      const text = (html.innerText || html.getAttribute('aria-label') || '')
        .replace(/\s+/gu, ' ')
        .trim()
        .slice(0, 48)
      return `<${html.tagName.toLowerCase()}${testId ? `#${testId}` : ''}${text ? ` "${text}"` : ''}>`
    }
    function toggleIssue(toggle: HTMLElement): string {
      const display = getComputedStyle(toggle).display
      if (width >= 900) {
        return display === 'none'
          ? ''
          : `桌面视口不应显示移动导航按钮: ${describe(toggle)} [display=${display}]`
      }
      return display === 'none' ? `移动视口缺少导航按钮: ${describe(toggle)}` : ''
    }
    function sidebarIssue(sidebar: HTMLElement): string {
      const style = getComputedStyle(sidebar)
      if (width >= 900) {
        return style.visibility === 'hidden' ? `桌面视口侧栏不可见: ${describe(sidebar)}` : ''
      }
      const open = sidebar.getAttribute('data-open') === 'true'
      if (open || style.visibility === 'hidden') return ''
      return `移动视口侧栏未收起时应隐藏: ${describe(sidebar)} [visibility=${style.visibility}]`
    }
    const toggle = document.querySelector<HTMLElement>('[data-testid="nav-toggle"]')
    if (!toggle) return issues
    const toggleMessage = toggleIssue(toggle)
    if (toggleMessage) issues.push(toggleMessage)
    const sidebar = document.querySelector<HTMLElement>('.os-sidebar')
    if (!sidebar) return issues
    const sidebarMessage = sidebarIssue(sidebar)
    if (sidebarMessage) issues.push(sidebarMessage)
    return issues
  })
}

function accessibleNameFrom(control: ControlSnapshot): string {
  const candidates = [
    control.ariaLabel,
    control.labelledByText,
    control.labelsText,
    control.innerText,
    control.title,
    control.placeholder,
    control.name,
  ]
  return candidates.find((value) => value !== '') ?? ''
}

function controlIssues(
  controls: readonly ControlSnapshot[],
  hits: readonly (string | null)[],
  viewportWidth: number,
): string[] {
  if (hits.length !== controls.length) return ['控件交互状态在检查期间发生变化']
  const issues: string[] = []
  for (const [index, control] of controls.entries()) {
    if (control.left < -1 || control.right > viewportWidth + 1) {
      issues.push(
        `横向超出视口: ${control.description} [${Math.round(control.left)},${Math.round(control.right)}]`,
      )
    }
    if (!accessibleNameFrom(control)) {
      issues.push(`缺少可访问名称: ${control.description}`)
    }
    const hit = hits[index]
    if (hit) issues.push(`控件被遮挡: ${control.description} 命中 ${hit}`)
  }
  return issues
}

async function inspectLayout(page: Page): Promise<LayoutInspection> {
  const metrics = await page.evaluate((): LayoutMetrics => {
    const doc = document.documentElement
    return {
      viewportWidth: window.innerWidth,
      overflowX: Math.max(doc.scrollWidth, document.body.scrollWidth) - window.innerWidth,
      h1Count: document.querySelectorAll('h1').length,
      theme: doc.dataset.theme ?? '',
      preference: doc.dataset.themePreference ?? '',
    }
  })
  const controls = await collectControls(page)
  const hits = await collectOcclusion(page)
  const navIssues = await inspectResponsiveNav(page)
  return {
    overflowX: metrics.overflowX,
    h1Count: metrics.h1Count,
    theme: metrics.theme,
    preference: metrics.preference,
    issues: controlIssues(controls, hits, metrics.viewportWidth).concat(navIssues),
  }
}

export async function assertPageHealthy(
  page: Page,
  label: string,
  expectedTheme?: BaselineTheme,
): Promise<LayoutInspection> {
  const result = await inspectLayout(page)
  assert.equal(result.theme, expectedTheme ?? result.theme, `[UI-001] ${label} 主题状态不符`)
  assert.ok(result.h1Count >= 1, `[UI-001] ${label} 缺少 h1 标题`)
  assert.ok(
    result.overflowX <= 1,
    `[UI-001] ${label} 横向溢出 ${result.overflowX}px（视口 ${await page.evaluate(() => window.innerWidth)}px）`,
  )
  assert.deepEqual(result.issues, [], `[UI-001] ${label} 控件布局或可访问名称问题`)
  return result
}
