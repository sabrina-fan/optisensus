import { readZipEntry as readEntry, ZipReadError } from './zip-reader.ts'

export { ZipReadError }

export async function readZipEntry(
  bytes: Uint8Array,
  entryName: string,
  maxBytes: number,
): Promise<Uint8Array | undefined> {
  try {
    return await readEntry(bytes, entryName, maxBytes)
  } catch (error) {
    if (error instanceof ZipReadError && error.kind === 'too-large') {
      throw new ZipReadError(error.kind, 'Word 文档正文过大')
    }
    throw error
  }
}
