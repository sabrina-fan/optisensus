import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FRAME_PROBE_FIXTURES } from '../../../../tools/frame-baseline/fixtures.mts'
import { contextOf, issueReadGrant, recordOf, type Json, type Remote } from './qa-frame-remote-api.mts'

export type SampleName = 'CFR24' | 'CFR25' | 'CFR30' | 'VFR' | 'VFR-offset' | 'VFR-turn'

export type Probe = {
  width: number
  height: number
  codedWidth: number
  codedHeight: number
  rotation: number
  firstPts: number
  durationPts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
  frameRateNumerator: number
  frameRateDenominator: number
  endConfirmed: boolean
  endReason?: string
}

export const SAMPLES: SampleName[] = ['CFR24', 'CFR25', 'CFR30', 'VFR', 'VFR-offset', 'VFR-turn']
const inputsDir = '/Users/tongchong/Desktop/optisensus-archive/baseline-20261223/evidence/inputs'
const root = fileURLToPath(new URL('../../../..', import.meta.url))
const csvPath = resolve(root, '.scratch/cy-007-frame/frame-observations.csv')

export function inputsPathOf(sample: SampleName): string {
  return resolve(inputsDir, `${sample}.mp4`)
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a
  let y = b < 0n ? -b : b
  while (y !== 0n) [x, y] = [y, x % y]
  return x || 1n
}

export function fractionOf(text: string): { n: bigint; d: bigint } {
  const trimmed = text.trim()
  const ratio = /^(\d+)\/(\d+)$/u.exec(trimmed)
  if (ratio) {
    const n = BigInt(ratio[1]!)
    const d = BigInt(ratio[2]!)
    const divisor = gcd(n, d)
    return { n: n / divisor, d: d / divisor }
  }
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/u.exec(trimmed)
  if (!match) throw new Error(`无效请求秒数: ${text}`)
  const digits = `${match[2]}${match[3] ?? ''}`
  const denominator = 10n ** BigInt((match[3] ?? '').length)
  const sign = match[1] === '-' ? -1n : 1n
  const divisor = gcd(sign * BigInt(digits), denominator)
  return { n: (sign * BigInt(digits)) / divisor, d: denominator / divisor }
}

export function exactSecondsOf(row: Json, obs: string): string {
  const table = FRAME_PROBE_FIXTURES.boundaryExactRequestSeconds as Record<string, string>
  return table[obs] ?? String(row.request)
}

export function ticksOf(exact: string, probe: Probe): { ok: true; pts: number } | { ok: false } {
  const seconds = fractionOf(exact)
  const numerator = seconds.n * BigInt(probe.timeBaseDenominator)
  const denominator = seconds.d * BigInt(probe.timeBaseNumerator)
  if (numerator % denominator !== 0n) return { ok: false }
  const ticks = numerator / denominator
  if (ticks < 0n || ticks > BigInt(Number.MAX_SAFE_INTEGER)) return { ok: false }
  return { ok: true, pts: Number(ticks) }
}

export function savedSecondsOf(ticks: number, probe: Probe): string {
  const numerator = BigInt(ticks) * BigInt(probe.timeBaseNumerator) * 1000n
  const denominator = BigInt(probe.timeBaseDenominator)
  const whole = numerator / denominator
  const remainder = numerator % denominator
  const rounded = remainder * 2n >= denominator ? whole + 1n : whole
  return `${rounded / 1000n}.${String(rounded % 1000n).padStart(3, '0')}`
}

export function framePtsOf(sample: SampleName): number[] {
  return [...FRAME_PROBE_FIXTURES.sourceProbe[sample].pts]
}

export function sourceProbeShaOf(sample: SampleName): string {
  return FRAME_PROBE_FIXTURES.sourceProbe[sample].inputSha256
}

export function probeViewOf(probe: Probe): Json {
  return {
    width: probe.width,
    height: probe.height,
    codedWidth: probe.codedWidth,
    codedHeight: probe.codedHeight,
    rotation: probe.rotation,
    firstPts: probe.firstPts,
    durationPts: probe.durationPts,
    timeBase: `${probe.timeBaseNumerator}/${probe.timeBaseDenominator}`,
    frameRate: `${probe.frameRateNumerator}/${probe.frameRateDenominator}`,
    endConfirmed: probe.endConfirmed,
    endReason: probe.endReason ?? null,
  }
}

export function parseCsv(): Json[] {
  const lines = readFileSync(csvPath, 'utf8').trim().split(/\r?\n/u)
  const header = lines[0]!.split(',')
  return lines.slice(1).map((line) => {
    const cells = line.split(',')
    const row: Record<string, string> = {}
    header.forEach((name, index) => {
      row[name] = cells[index] ?? ''
    })
    return {
      sourceTable: row['来源表'],
      observationFile: row['观测文件'],
      sample: row['样片'],
      request: row['请求秒'],
      readback: row['回读秒'] || null,
      saved: row['保存秒'],
      requestFrame: Number(row['请求对应帧']),
      readbackFrame: row['回读对应帧'] === '' ? null : Number(row['回读对应帧']),
      savedFrame: row['保存秒对应帧'] === '' ? null : Number(row['保存秒对应帧']),
      actualFrame: Number(row['实截图帧']),
      originalJpegSha256: row['JPEG_SHA256'],
    }
  })
}

export async function probeSource(remote: Remote, version: Json, sample: SampleName): Promise<Probe> {
  const read = await issueReadGrant(remote, String(version.versionId))
  if (read.status !== 201) throw new Error(`读授权失败: ${read.status} ${read.text}`)
  const grant = read.grant
  const body = {
    contractVersion: '0.3.0',
    context: contextOf(remote, `qa41-probe-${sample}`),
    assetVersionId: version.versionId,
    source: {
      role: 'source',
      url: grant.url,
      expiresAt: grant.expiresAt,
      sha256: version.inputSha256,
      byteSize: version.byteSize,
      objectVersion: version.versionId,
    },
  }
  const probe = await remote.request('POST', '/v3/media/probe', { body })
  if (probe.status !== 200) throw new Error(`${sample} 探测失败: ${probe.status} ${probe.text}`)
  return recordOf(probe.body) as unknown as Probe
}
