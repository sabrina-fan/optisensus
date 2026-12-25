import { THEMES, THEME_ORDER } from './catalog-areas.ts'
import { DEFAULTS, PRODUCTS, WARDROBES, outfitsAt, styleOf, stylesFor } from './catalog-options.ts'
import { shotOptions } from './shots.ts'
import { routeDestinations, routeOptions } from './routes.ts'
import { ambienceOf, setting } from './sound.ts'
import type { TourArea, TourThemeId } from './types.ts'

export { DEFAULTS, PRODUCTS, THEMES, WARDROBES }
export type { TourArea }

export function areaOf(theme: string, area: string): TourArea | undefined {
  return THEMES[theme as TourThemeId]?.areas.find((entry) => entry.id === area)
}

export function areaTitle(theme: string, area: string): string {
  return areaOf(theme, area)?.title ?? area
}

export function styleCatalog(theme: string) {
  return stylesFor(theme)
}

export function selectedStyle(theme: string, style: string) {
  return styleOf(theme, style)
}

export function allowedOutfits(theme: string, area: string): string[] {
  if (!areaOf(theme, area)) return []
  return outfitsAt(area)
}

export function ambience(theme: string, area: string): string {
  return ambienceOf(theme, area)
}

export function soundSetting(theme: string, area: string): string {
  return setting(theme, area)
}

export function tourCatalog() {
  const themes = Object.fromEntries(
    THEME_ORDER.map((id) => [
      id,
      {
        title: THEMES[id].title,
        styles: stylesFor(id),
        areas: THEMES[id].areas.map((area) => ({
          id: area.id,
          title: area.title,
          description: area.description,
          ambience: setting(id, area.id),
          sound: ambienceOf(id, area.id),
          outfits: outfitsAt(area.id),
          shot_destinations: shotOptions(id, area.id),
          destinations: routeDestinations(id, area.id),
          routes: routeOptions(id, area.id),
        })),
      },
    ]),
  )
  return {
    themes,
    outfits: Object.fromEntries(Object.entries(WARDROBES).map(([id, value]) => [id, value.title])),
    products: {
      auto: '按文案判断',
      ...Object.fromEntries(Object.entries(PRODUCTS).map(([id, value]) => [id, value.title])),
    },
    defaults: { ...DEFAULTS },
  }
}
