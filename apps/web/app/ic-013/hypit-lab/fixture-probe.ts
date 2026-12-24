import { probeMp4, type Mp4ProbeInfo } from './mp4-probe.ts'
import { sha256Hex } from './source-policy.ts'

export type ProbeView =
  | { ok: true; info: Mp4ProbeInfo; bytes: number; sha256: string }
  | { ok: false; diagnostic: { code: string; message: string } }

export async function loadFixtureProbe(name: 'cuts' | 'cfr25'): Promise<ProbeView> {
  try {
    const response = await fetch(`/ic-013/fixtures/${name}.mp4`)
    if (!response.ok)
      return { ok: false, diagnostic: { code: 'MEDIA_INVALID', message: `读取合成样例失败：${name}.mp4` } }
    const bytes = new Uint8Array(await response.arrayBuffer())
    const probed = probeMp4(bytes)
    if (!probed.ok) return probed
    return { ok: true, info: probed.info, bytes: bytes.length, sha256: await sha256Hex(bytes) }
  } catch (error) {
    const message = error instanceof Error ? error.message : '媒体探测失败'
    return { ok: false, diagnostic: { code: 'MEDIA_INVALID', message } }
  }
}
