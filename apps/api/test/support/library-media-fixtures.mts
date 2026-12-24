export type Mp4Options = {
  width?: number
  height?: number
  durationMs?: number
  tag?: string
  padding?: number
}

function box(type: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(header.length + payload.length, 0)
  header.write(type, 4, 'latin1')
  return Buffer.concat([header, payload])
}

function mvhdBox(durationMs: number): Buffer {
  const payload = Buffer.alloc(100)
  payload.writeUInt8(0, 0)
  payload.writeUInt32BE(1000, 12)
  payload.writeUInt32BE(durationMs, 16)
  return box('mvhd', payload)
}

function tkhdBox(width: number, height: number): Buffer {
  const payload = Buffer.alloc(84)
  payload.writeUInt8(0, 0)
  payload.writeUInt32BE(Math.round(width * 65_536), 76)
  payload.writeUInt32BE(Math.round(height * 65_536), 80)
  return box('tkhd', payload)
}

export function makeMp4(options: Mp4Options = {}): Buffer {
  const { width = 1080, height = 1920, durationMs = 3000, tag = 'a', padding = 0 } = options
  const ftyp = box('ftyp', Buffer.from('isom' + '\0\0\0\0' + 'isomiso2avc1mp41', 'latin1'))
  const freePayload = Buffer.concat([Buffer.from(tag, 'utf8'), Buffer.alloc(padding, 0x61)])
  const free = box('free', freePayload)
  const trak = box('trak', tkhdBox(width, height))
  const moov = box('moov', Buffer.concat([mvhdBox(durationMs), trak]))
  return Buffer.concat([ftyp, free, moov])
}

export function makePng(width = 1080, height = 1920): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(25)
  ihdr.writeUInt32BE(13, 0)
  ihdr.write('IHDR', 4, 'latin1')
  ihdr.writeUInt32BE(width, 8)
  ihdr.writeUInt32BE(height, 12)
  return Buffer.concat([signature, ihdr])
}

export function corruptVideo(): Buffer {
  return Buffer.from('synthetic-corrupt-video-bytes', 'utf8')
}
