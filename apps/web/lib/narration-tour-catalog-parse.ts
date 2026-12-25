import { asRecord, isText, parseList, type JsonRecord } from './narration-tour-parse-primitives.ts'
import {
  parseTourSettings,
  type TourAreaOption,
  type TourCatalog,
  type TourStyleOption,
  type TourThemeCatalog,
} from './narration-tour-types.ts'

function isNonEmptyText(value: unknown, max: number): value is string {
  return isText(value, max) && value.trim().length > 0
}

function textRecord(value: unknown): Record<string, string> | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const output: Record<string, string> = {}
  for (const [key, item] of Object.entries(record)) {
    if (key.length === 0 || typeof item !== 'string') return undefined
    output[key] = item
  }
  return output
}

function textList(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return undefined
  return value as string[]
}

function parseStyle(value: unknown): TourStyleOption | undefined {
  const record = asRecord(value)
  if (!record || !isNonEmptyText(record.id, 64)) return undefined
  if (!isNonEmptyText(record.title, 200) || !isNonEmptyText(record.description, 1000)) return undefined
  return { id: record.id, title: record.title, description: record.description }
}

function parseAreaHead(
  record: JsonRecord,
): Omit<TourAreaOption, 'outfits' | 'shot_destinations' | 'destinations'> | undefined {
  const { id, title, description, ambience, sound } = record
  if (!isNonEmptyText(id, 64) || !isNonEmptyText(title, 200) || !isNonEmptyText(description, 1000)) {
    return undefined
  }
  if (typeof ambience !== 'string' || typeof sound !== 'string') return undefined
  return { id, title, description, ambience, sound }
}

function parseArea(value: unknown): TourAreaOption | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const head = parseAreaHead(record)
  const outfits = textList(record.outfits)
  const shotDestinations = textList(record.shot_destinations)
  const destinations = textList(record.destinations)
  if (!head || !outfits || !shotDestinations || !destinations) return undefined
  if (!Array.isArray(record.routes)) return undefined
  return {
    ...head,
    outfits,
    shot_destinations: shotDestinations,
    destinations,
  }
}

function parseTheme(value: unknown): TourThemeCatalog | undefined {
  const record = asRecord(value)
  if (!record || !isNonEmptyText(record.title, 200)) return undefined
  const styles = parseList(record.styles, parseStyle)
  const areas = parseList(record.areas, parseArea)
  if (!styles || !areas) return undefined
  if (styles.length === 0 || areas.length === 0) return undefined
  return { title: record.title, styles, areas }
}

function parseThemes(value: unknown): Record<string, TourThemeCatalog> | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const themes: Record<string, TourThemeCatalog> = {}
  for (const [id, item] of Object.entries(record)) {
    const theme = parseTheme(item)
    if (!theme) return undefined
    themes[id] = theme
  }
  return Object.keys(themes).length > 0 ? themes : undefined
}

function parseCatalog(value: unknown): TourCatalog | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const themes = parseThemes(record.themes)
  const outfits = textRecord(record.outfits)
  const products = textRecord(record.products)
  const defaults = parseTourSettings(record.defaults)
  if (!themes || !outfits || !products || !defaults) return undefined
  return { themes, outfits, products, defaults }
}

export function parseTourCatalogEnvelope(payload: unknown): TourCatalog | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  return parseCatalog(body.catalog)
}
