export type PanoramaSource = {
  key: string
  title: string
  path: string
  digest: string
  width: number
  height: number
}

export const PANORAMA_SOURCES = [
  {
    key: 'image:grid',
    title: 'grid.png',
    path: '/ic-004/fixtures/grid.png',
    digest: '32372da6a5ef7c9eb52a8a59d168030bcd0cccec174ed1e8475c5d212bad32cd',
    width: 1024,
    height: 512,
  },
  {
    key: 'image:grid-alt',
    title: 'grid-alt.png',
    path: '/ic-004/fixtures/grid-alt.png',
    digest: 'ff07b9fa6005af43b8d4b6b7129e87de2dde155bddaf4f1d15d5e7ebc7aca43f',
    width: 1024,
    height: 512,
  },
] as const satisfies readonly PanoramaSource[]

export const DEFAULT_PANORAMA_KEY = 'image:grid'

export function panoramaSource(key: string): PanoramaSource {
  return PANORAMA_SOURCES.find((source) => source.key === key) ?? PANORAMA_SOURCES[0]
}
