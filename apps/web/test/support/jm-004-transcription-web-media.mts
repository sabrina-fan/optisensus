import { expect, type Page } from '@playwright/test'

export type Jm004MediaProbe = {
  play: number
  pause: number
  currentTimes: number[]
  copied: string[]
}

export async function installJm004MediaProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const probe = { play: 0, pause: 0, currentTimes: [] as number[], copied: [] as string[] }
    const host = window as unknown as Record<string, unknown>
    host.__jm004Probe = probe
    let currentTime = 0
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
      configurable: true,
      get: () => currentTime,
      set: (value: number) => {
        currentTime = Number(value)
        probe.currentTimes.push(Number(value))
      },
    })
    HTMLMediaElement.prototype.play = () => {
      probe.play += 1
      return Promise.resolve()
    }
    HTMLMediaElement.prototype.pause = () => {
      probe.pause += 1
    }
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          probe.copied.push(text)
          return Promise.resolve()
        },
      },
    })
  })
}

export async function readJm004MediaProbe(page: Page): Promise<Jm004MediaProbe> {
  return page.evaluate(() => {
    const host = window as unknown as Record<string, unknown>
    return host.__jm004Probe as {
      play: number
      pause: number
      currentTimes: number[]
      copied: string[]
    }
  })
}

async function jumpPlayer(page: Page, seconds: number): Promise<void> {
  await page.getByTestId('transcription-player').evaluate((node, value) => {
    const video = node as HTMLVideoElement
    video.currentTime = value
    video.dispatchEvent(new Event('timeupdate'))
  }, seconds)
}

export async function assertSegmentListenWindows(page: Page): Promise<void> {
  const player = page.getByTestId('transcription-player')
  await expect(player).toBeVisible()
  await expect(page.getByTestId('transcription-listen-0')).toBeEnabled()
  await expect(page.getByTestId('transcription-listen-0')).toHaveText('回听 0:00—0:04')
  await expect(page.getByTestId('transcription-listen-1')).toHaveText('回听 0:05—0:09')

  await page.getByTestId('transcription-listen-0').click()
  let probe = await readJm004MediaProbe(page)
  expect(probe.play).toBe(1)
  expect(probe.currentTimes.at(-1)).toBeCloseTo(0, 3)
  await jumpPlayer(page, 4.6)
  probe = await readJm004MediaProbe(page)
  expect(probe.pause).toBe(1)

  await page.getByTestId('transcription-listen-1').click()
  probe = await readJm004MediaProbe(page)
  expect(probe.play).toBe(2)
  expect(probe.currentTimes.at(-1)).toBeCloseTo(5.61, 3)
  await jumpPlayer(page, 9.95)
  probe = await readJm004MediaProbe(page)
  expect(probe.pause).toBe(2)
}

export async function assertCopyText(page: Page, testId: string, expected: string): Promise<void> {
  await page.getByTestId(testId).click()
  await expect(page.getByTestId(`${testId}-status`)).toHaveText('已复制')
  const probe = await readJm004MediaProbe(page)
  expect(probe.copied.at(-1)).toBe(expected)
}
