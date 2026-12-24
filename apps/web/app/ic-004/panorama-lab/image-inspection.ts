export type ImageInspection = {
  name: string
  width: number
  height: number
  bytes: number
  mimeType: string
  isPanoramaRatio: boolean
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('无法读取图像尺寸'))
    image.src = url
  })
}

export async function inspectImageFile(file: File): Promise<ImageInspection> {
  const url = URL.createObjectURL(file)
  try {
    const image = await loadImage(url)
    return {
      name: file.name,
      width: image.naturalWidth,
      height: image.naturalHeight,
      bytes: file.size,
      mimeType: file.type || 'application/octet-stream',
      isPanoramaRatio: image.naturalWidth === image.naturalHeight * 2,
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}
