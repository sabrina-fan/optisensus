export type BaselineTheme = 'light' | 'dark'

export const UI001_VIEWPORTS = {
  desktop: { name: 'desktop', width: 1440, height: 900 },
  tablet: { name: 'tablet', width: 768, height: 1024 },
  narrow: { name: 'narrow', width: 390, height: 844 },
} as const

export type BaselineViewportName = keyof typeof UI001_VIEWPORTS
export type BaselineViewport = (typeof UI001_VIEWPORTS)[BaselineViewportName]
