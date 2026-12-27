import { base64Of } from '../../../lib/canvas-archive-wire.ts'

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(data.length + 12)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, data.length)
  bytes.set(new TextEncoder().encode(type), 4)
  bytes.set(data, 8)
  // PNG CRC covers the chunk type and data, excluding the length.
  let crc = 0xffffffff
  for (const byte of bytes.subarray(4, -4)) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  view.setUint32(bytes.length - 4, ~crc)
  return bytes
}

// The canvas document carries every shot inline. Use lossless PNG Sub filtering
// and browser DEFLATE instead of the fast, large toDataURL output.
export async function encodeCanvasPng(ctx: CanvasRenderingContext2D): Promise<string> {
  const { width, height } = ctx.canvas
  const rgba = ctx.getImageData(0, 0, width, height).data
  const stride = width * 4
  const rows = new Uint8Array((stride + 1) * height)
  let offset = 0
  for (let y = 0; y < height; y++) {
    rows[offset++] = 1
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x
      rows[offset++] = rgba[i]! - (x < 4 ? 0 : rgba[i - 4]!)
    }
  }
  const compressed = new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'))
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header.set([8, 6], 8)
  const png = new Blob([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', new Uint8Array(await new Response(compressed).arrayBuffer())),
    chunk('IEND', new Uint8Array()),
  ])
  return 'data:image/png;base64,' + base64Of(new Uint8Array(await png.arrayBuffer()))
}
