export function referenceAssetLabel({ name, fileName }: { name: string; fileName: string }) {
  return name === fileName ? fileName : name + ' · ' + fileName
}
