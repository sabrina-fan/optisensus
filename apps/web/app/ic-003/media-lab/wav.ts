export type PcmWavInfo = {
  sampleRate: number
  channels: number
  bitsPerSample: number
  dataOffset: number
  dataBytes: number
  totalFrames: number
}

export type WavSliceResult = {
  wav: ArrayBuffer
  sampleRate: number
  channels: number
  bitsPerSample: number
  startSample: number
  endSample: number
  sampleCount: number
  durationSeconds: number
}

type WavFmt = {
  audioFormat: number
  channels: number
  sampleRate: number
  bitsPerSample: number
}

type WavChunks = { fmt: WavFmt | null; dataOffset: number; dataBytes: number }

function ascii(view: DataView, offset: number, length: number): string {
  let text = ''
  for (let index = 0; index < length; index += 1) {
    text += String.fromCharCode(view.getUint8(offset + index))
  }
  return text
}

function parseFmtChunk(view: DataView, body: number): WavFmt {
  return {
    audioFormat: view.getUint16(body, true),
    channels: view.getUint16(body + 2, true),
    sampleRate: view.getUint32(body + 4, true),
    bitsPerSample: view.getUint16(body + 14, true),
  }
}

function isFmtChunk(id: string, size: number, body: number, byteLength: number): boolean {
  return id === 'fmt ' && size >= 16 && body + 16 <= byteLength
}

function isDataChunk(id: string, body: number, size: number, byteLength: number): boolean {
  return id === 'data' && body + size <= byteLength
}

function readChunks(view: DataView, byteLength: number): WavChunks {
  let offset = 12
  let fmt: WavFmt | null = null
  let dataOffset = -1
  let dataBytes = 0
  while (offset + 8 <= byteLength) {
    const id = ascii(view, offset, 4)
    const size = view.getUint32(offset + 4, true)
    const body = offset + 8
    if (isFmtChunk(id, size, body, byteLength)) fmt = parseFmtChunk(view, body)
    if (isDataChunk(id, body, size, byteLength)) {
      dataOffset = body
      dataBytes = size
      break
    }
    offset = body + size + (size % 2)
  }
  return { fmt, dataOffset, dataBytes }
}

function validateHeader(chunks: WavChunks): PcmWavInfo {
  const { fmt, dataOffset, dataBytes } = chunks
  if (fmt === null || dataOffset < 0) throw new Error('WAV 缺少必要的数据块')
  if (fmt.audioFormat !== 1 || fmt.bitsPerSample !== 16) {
    throw new Error('仅支持 16-bit PCM WAV 音频')
  }
  if (fmt.channels < 1 || fmt.sampleRate <= 0) throw new Error('WAV 声道或采样率无效')
  if (dataBytes % (fmt.channels * 2) !== 0) throw new Error('WAV 数据块无效')
  return {
    sampleRate: fmt.sampleRate,
    channels: fmt.channels,
    bitsPerSample: fmt.bitsPerSample,
    dataOffset,
    dataBytes,
    totalFrames: dataBytes / (fmt.channels * 2),
  }
}

function parseHeader(buffer: ArrayBuffer): PcmWavInfo {
  if (buffer.byteLength < 44) throw new Error('WAV 文件过短')
  const view = new DataView(buffer)
  if (ascii(view, 0, 4) !== 'RIFF' || ascii(view, 8, 4) !== 'WAVE') {
    throw new Error('仅支持 RIFF/WAVE PCM 音频')
  }
  return validateHeader(readChunks(view, buffer.byteLength))
}

export function inspectPcmWav(buffer: ArrayBuffer): PcmWavInfo {
  return parseHeader(buffer)
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index))
  }
}

function buildWavHeader(info: PcmWavInfo, dataBytes: number): ArrayBuffer {
  const header = new ArrayBuffer(44)
  const view = new DataView(header)
  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, info.channels, true)
  view.setUint32(24, info.sampleRate, true)
  const blockAlign = info.channels * (info.bitsPerSample / 8)
  view.setUint32(28, info.sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, info.bitsPerSample, true)
  writeAscii(view, 36, 'data')
  view.setUint32(40, dataBytes, true)
  return header
}

export function slicePcmWav(buffer: ArrayBuffer, start: number, end: number): WavSliceResult {
  const info = parseHeader(buffer)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
    throw new Error('裁剪起止时间范围无效')
  }
  const duration = info.totalFrames / info.sampleRate
  if (end > duration + 1e-6) throw new Error('裁剪结束时间超出音频时长')
  const startSample = Math.round(start * info.sampleRate)
  const endSample = Math.min(info.totalFrames, Math.round(end * info.sampleRate))
  if (endSample <= startSample) throw new Error('裁剪区间没有可用采样')
  const blockAlign = info.channels * (info.bitsPerSample / 8)
  const byteOffset = startSample * blockAlign
  const byteCount = (endSample - startSample) * blockAlign
  const sourceBytes = new Uint8Array(buffer, info.dataOffset + byteOffset, byteCount)
  const dataBytes = byteCount
  const header = new Uint8Array(buildWavHeader(info, dataBytes))
  const wav = new Uint8Array(44 + dataBytes)
  wav.set(header, 0)
  wav.set(sourceBytes, 44)
  return {
    wav: wav.buffer,
    sampleRate: info.sampleRate,
    channels: info.channels,
    bitsPerSample: info.bitsPerSample,
    startSample,
    endSample,
    sampleCount: endSample - startSample,
    durationSeconds: (endSample - startSample) / info.sampleRate,
  }
}

export function encodePcm16Wav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const info: PcmWavInfo = {
    sampleRate,
    channels: 1,
    bitsPerSample: 16,
    dataOffset: 44,
    dataBytes: samples.length * 2,
    totalFrames: samples.length,
  }
  const header = new Uint8Array(buildWavHeader(info, info.dataBytes))
  const out = new ArrayBuffer(44 + info.dataBytes)
  new Uint8Array(out).set(header, 0)
  const view = new DataView(out)
  for (let index = 0; index < samples.length; index += 1) {
    const value = Math.max(-1, Math.min(1, samples[index] ?? 0))
    view.setInt16(44 + index * 2, Math.round(value * 32767), true)
  }
  return out
}
