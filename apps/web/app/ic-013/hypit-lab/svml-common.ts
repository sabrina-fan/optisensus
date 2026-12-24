import { attrText, markupFail, type MiniElement } from './mini-xml.ts'

const PERCENT_PATTERN = /^\d+(?:\.\d+)?%$/u

export function failInvalid(message: string): never {
  return markupFail('SVML_INVALID', message)
}

export function parseIntegerAttr(
  element: MiniElement,
  name: string,
  label: string,
  min: number,
  max: number,
): number {
  const raw = attrText(element, name)
  if (!/^\d+$/u.test(raw)) return failInvalid(`${label} 不合法：${raw}`)
  const value = Number(raw)
  if (value < min || value > max) return failInvalid(`${label} 超出范围：${raw}`)
  return value
}

export function parseNumberAttr(element: MiniElement, name: string, min: number, max: number): number {
  const raw = attrText(element, name)
  const value = Number(raw)
  if (!Number.isFinite(value) || value < min || value > max) {
    return failInvalid(`<${element.name}> 属性 ${name} 超出范围：${raw}`)
  }
  return value
}

export function parsePercentAttr(element: MiniElement, name: string, label: string): number {
  const raw = attrText(element, name)
  if (!PERCENT_PATTERN.test(raw)) return failInvalid(`${label} 必须是百分比：${raw}`)
  const value = Number(raw.slice(0, -1))
  if (!Number.isFinite(value) || value < 0 || value > 100) return failInvalid(`${label} 超出范围：${raw}`)
  return value
}
