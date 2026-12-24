export type SemanticVersion = {
  readonly major: number
  readonly minor: number
  readonly patch: number
}

const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u

function integerPart(value: string): number | undefined {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : undefined
}

export function parseVersion(value: string): SemanticVersion | undefined {
  const match = versionPattern.exec(value)
  if (!match) return undefined
  const major = integerPart(match[1] ?? '')
  const minor = integerPart(match[2] ?? '')
  const patch = integerPart(match[3] ?? '')
  if (major === undefined || minor === undefined || patch === undefined) return undefined
  return { major, minor, patch }
}

export function isValidVersion(value: string): boolean {
  return parseVersion(value) !== undefined
}

export function compareVersions(left: SemanticVersion, right: SemanticVersion): number {
  if (left.major !== right.major) return left.major < right.major ? -1 : 1
  if (left.minor !== right.minor) return left.minor < right.minor ? -1 : 1
  if (left.patch !== right.patch) return left.patch < right.patch ? -1 : 1
  return 0
}

export function compareVersionStrings(left: string, right: string): number {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (!a || !b) throw new RangeError('无效版本号')
  return compareVersions(a, b)
}

export function isCompatibleUpgrade(base: string, candidate: string): boolean {
  const locked = parseVersion(base)
  const next = parseVersion(candidate)
  if (!locked || !next) return false
  if (next.major !== locked.major) return false
  if (locked.major === 0 && next.minor !== locked.minor) return false
  return compareVersions(next, locked) >= 0
}
