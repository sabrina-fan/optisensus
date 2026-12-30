import { expect } from '@playwright/test'
import { canvasMedia } from '../lib/business-api/ic.ts'
import { archive, denied, installGlobal, project, target, test } from './business-ic-canvas-offline.mts'

// 单声道 PCM16，前半静音，后半为方波。
function syntheticWave() {
  const bytes = Buffer.alloc(44 + 3200)
  bytes.write('RIFF')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(16000, 24)
  bytes.writeUInt32LE(32000, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(3200, 40)
  for (let i = 800; i < 1600; i++) bytes.writeInt16LE(i % 32 < 16 ? 16000 : -16000, 44 + i * 2)
  return bytes
}

test('IC-003 解码归档音频波形按版本和节点读取，拒绝不解码', async ({ http, page }) => {
  let decodes = 0
  // 将 worker 中的 Web Audio 调用交给离线 Chromium，实际解析 WAV。
  class BrowserAudio {
    async decodeAudioData(buffer: ArrayBuffer) {
      decodes++
      const samples = await page.evaluate(
        async (data) => {
          const context = new OfflineAudioContext(1, 1600, 16000)
          const audio = await context.decodeAudioData(Uint8Array.from(data).buffer)
          return Array.from(audio.getChannelData(0))
        },
        Array.from(new Uint8Array(buffer)),
      )
      return { numberOfChannels: 1, getChannelData: () => Float32Array.from(samples) }
    }
    close() {
      return Promise.resolve()
    }
  }
  const restore = installGlobal('window', { AudioContext: BrowserAudio })
  try {
    const src = canvasMedia.previewBase(target.workspaceId, project) + encodeURIComponent('audio+1')
    const read = () => canvasMedia.readPeaks(src, AbortSignal.timeout(5000))
    const expected = [['GET', archive + '/media/preview?version=3&nodeId=audio%2B1']]
    http.reply = () => new Response(syntheticWave(), { headers: { 'content-type': 'audio/wav' } })
    const peaks = await read()
    expect(peaks).toHaveLength(160)
    expect(peaks.slice(0, 80)).toEqual(Array(80).fill(0.12))
    // 正负 PCM16 样本转浮点时的归一化分母可能相差 1。
    for (const peak of peaks.slice(80)) expect(Math.abs(1 - peak)).toBeLessThanOrEqual(1 / 32767)
    expect(http.calls.splice(0)).toEqual(expected)
    http.reply = denied
    await expect(read()).rejects.toThrow(/无法读取波形/u)
    expect(http.calls).toEqual(expected)
    expect(decodes).toBe(1)
  } finally {
    restore()
  }
})
