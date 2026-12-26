import type { PageSlot, StudioPages } from './book-studio-pages.js'
import { evaluatePage, type SandboxChromium } from './render/chromium.js'

export async function installPages(
  chromium: SandboxChromium,
  sessionId: string,
  pages: StudioPages | undefined,
  deadline: number,
  preview?: PageSlot,
) {
  if (!pages || preview === null) return
  for (const [number, jpeg] of pages.images) {
    if (preview && preview.page !== number && preview.behind !== number) continue
    await evaluatePage(
      chromium,
      sessionId,
      `installBookPage(${JSON.stringify(number)},"${jpeg.toString('base64')}")`,
      deadline,
    )
  }
}
