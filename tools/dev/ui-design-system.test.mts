// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { usePendingActions } from '../../packages/ui/src/usePendingActions.ts'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

test('usePendingActions 同键防重且不同键可并行', async () => {
  const { result } = renderHook(() => usePendingActions())
  let releaseA!: () => void
  let releaseB!: () => void
  let duplicateCalls = 0
  let first: Promise<boolean> | undefined
  let duplicate: Promise<boolean> | undefined
  let other: Promise<boolean> | undefined

  act(() => {
    first = result.current.run(
      'a',
      () =>
        new Promise<void>((resolve) => {
          releaseA = resolve
        }),
    )
    duplicate = result.current.run('a', () => {
      duplicateCalls += 1
    })
    other = result.current.run(
      'b',
      () =>
        new Promise<void>((resolve) => {
          releaseB = resolve
        }),
    )
  })

  expect(duplicateCalls).toBe(0)
  expect([...result.current.pending].sort()).toEqual(['a', 'b'])
  expect(await duplicate).toBe(false)
  await act(async () => {
    releaseA()
    releaseB()
    expect(await Promise.all([first, other])).toEqual([true, true])
  })
  expect(result.current.pending.size).toBe(0)
})

test('usePendingActions 冷却期间保持锁定，卸载清理计时器', async () => {
  vi.useFakeTimers()
  const { result, unmount } = renderHook(() => usePendingActions(200))
  await act(async () => {
    await result.current.run('a', () => undefined)
  })
  expect(result.current.pending.has('a')).toBe(true)
  let repeated = 0
  await act(async () => {
    expect(
      await result.current.run('a', () => {
        repeated += 1
      }),
    ).toBe(false)
  })
  expect(repeated).toBe(0)
  await act(async () => {
    vi.advanceTimersByTime(200)
  })
  expect(result.current.pending.has('a')).toBe(false)

  await act(async () => {
    await result.current.run('b', () => undefined)
  })
  expect(vi.getTimerCount()).toBe(1)
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.(?:css|ts|tsx)$/u.test(entry.name) ? [path] : []
  })
}

function colorTokens(block: string): Set<string> {
  return new Set(block.match(/--os-color-[a-z0-9-]+/gu) ?? [])
}

test('公共样式和页面引用的颜色令牌在双主题中均有定义', () => {
  const tokensCss = readFileSync(resolve('packages/ui/src/tokens.css'), 'utf8')
  const lightStart = tokensCss.indexOf(":root,\n[data-theme='light']")
  const lightEnd = tokensCss.indexOf('}', lightStart)
  const darkStart = tokensCss.indexOf("[data-theme='dark']")
  const darkEnd = tokensCss.indexOf('}', darkStart)
  expect(lightStart).toBeGreaterThanOrEqual(0)
  expect(darkStart).toBeGreaterThanOrEqual(0)
  const light = colorTokens(tokensCss.slice(lightStart, lightEnd))
  const dark = colorTokens(tokensCss.slice(darkStart, darkEnd))
  const used = new Set<string>()
  for (const directory of ['packages/ui/src', 'apps/web/app']) {
    for (const file of sourceFiles(directory)) {
      for (const token of colorTokens(readFileSync(file, 'utf8'))) used.add(token)
    }
  }
  expect([...used].filter((token) => !light.has(token)).sort()).toEqual([])
  expect([...used].filter((token) => !dark.has(token)).sort()).toEqual([])
})
