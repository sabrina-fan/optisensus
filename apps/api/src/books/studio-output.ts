import { STUDIO_FPS } from './studio-constants.ts'
import type { StudioCaption } from './studio-types.ts'

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0')
}

function srtTime(frames: number, fps: number): string {
  const totalMs = Math.round((frames * 1000) / fps)
  const ms = totalMs % 1000
  const totalSeconds = Math.floor(totalMs / 1000)
  const seconds = totalSeconds % 60
  const totalMinutes = Math.floor(totalSeconds / 60)
  const minutes = totalMinutes % 60
  const hours = Math.floor(totalMinutes / 60)
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(ms, 3)}`
}

export function buildSrt(captions: readonly StudioCaption[], fps = STUDIO_FPS): string {
  return captions
    .map(
      (caption, index) =>
        `${index + 1}\n${srtTime(caption.from, fps)} --> ${srtTime(caption.to, fps)}\n${caption.text}\n`,
    )
    .join('\n')
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[index] = value >>> 0
  }
  return table
})()

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

type ZipEntry = { name: string; data: Buffer }

function zipLocalEntry(name: Buffer, data: Buffer, crc: number): Buffer {
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(0, 6)
  local.writeUInt16LE(0, 8)
  local.writeUInt16LE(0, 10)
  local.writeUInt16LE(0, 12)
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(data.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(name.length, 26)
  local.writeUInt16LE(0, 28)
  return local
}

function zipDirectoryEntry(name: Buffer, data: Buffer, crc: number, offset: number): Buffer {
  const directory = Buffer.alloc(46)
  directory.writeUInt32LE(0x02014b50, 0)
  directory.writeUInt16LE(20, 4)
  directory.writeUInt16LE(20, 6)
  directory.writeUInt16LE(0, 8)
  directory.writeUInt16LE(0, 10)
  directory.writeUInt16LE(0, 12)
  directory.writeUInt16LE(0, 14)
  directory.writeUInt32LE(crc, 16)
  directory.writeUInt32LE(data.length, 20)
  directory.writeUInt32LE(data.length, 24)
  directory.writeUInt16LE(name.length, 28)
  directory.writeUInt16LE(0, 30)
  directory.writeUInt16LE(0, 32)
  directory.writeUInt16LE(0, 34)
  directory.writeUInt16LE(0, 36)
  directory.writeUInt32LE(0, 38)
  directory.writeUInt32LE(offset, 42)
  return directory
}

function zipEndRecord(count: number, centralLength: number, offset: number): Buffer {
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(count, 8)
  end.writeUInt16LE(count, 10)
  end.writeUInt32LE(centralLength, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return end
}

export function zipProject(entries: readonly ZipEntry[]): Buffer {
  const chunks: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const crc = crc32(entry.data)
    const local = zipLocalEntry(name, entry.data, crc)
    chunks.push(local, name, entry.data)
    central.push(zipDirectoryEntry(name, entry.data, crc, offset), name)
    offset += local.length + name.length + entry.data.length
  }
  const centralBuffer = Buffer.concat(central)
  return Buffer.concat([...chunks, centralBuffer, zipEndRecord(entries.length, centralBuffer.length, offset)])
}
