import { galleryBasePath } from './gallery-model.ts'
import { bundleClient, type BundleResource } from './bundles.ts'
import { scriptPairingAssetsBase, uploadCyFile } from './script-pairing-upload.ts'
import { sha256OfBlob } from './upload-stream.ts'
import { createGalleryTemplate } from './gallery-client.ts'
export async function saveStyle(workspaceId: string, item: BundleResource) {
  const result = await createGalleryTemplate(galleryBasePath(workspaceId), { bundleId: item.id })
  if (!result.ok) throw new Error(result.message)
  return result.data
}
export async function readMedia(workspaceId: string, item: BundleResource, key: string) {
  const asset = item.media.find((m) => m.key === key)
  if (!asset) throw new Error('缺少对应媒体')
  const res = await fetch(bundleClient(workspaceId, 'cy').mediaURL(item.id, key), {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  })
  if (!res.ok) throw new Error('媒体已下架或不可用')
  const blob = await res.blob()
  if (
    blob.size !== asset.bytes ||
    asset.contentType !== blob.type ||
    (await sha256OfBlob(blob)) !== asset.sha256
  )
    throw new Error('媒体核验未通过')
  return blob
}
export async function projectMedia(
  workspaceId: string,
  projectId: string,
  item: BundleResource,
  blob: Blob,
  category: 'image' | 'audio' | 'video',
) {
  const ext: Record<string, string> = {
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
  }
  if (!ext[blob.type] || !blob.type.startsWith(category + '/')) throw new Error('媒体格式不支持')
  const fileName = item.key + '-v' + item.version + '.' + ext[blob.type]
  const file = new File([blob], fileName, { type: blob.type })
  const base = scriptPairingAssetsBase(workspaceId, projectId)
  const result = await uploadCyFile(base, file, category)
  return { ...result, fileName }
}

export { galleryBasePath, galleryProjectBasePath } from './gallery-model.ts'
