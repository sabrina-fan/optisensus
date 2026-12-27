import { constants } from 'node:fs'
import { open, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import type { BuildProof } from '../hypit/build.js'
import { sha256Hex } from '../mp-003-contract-common.js'
import type { Run } from './types.js'
import { fail } from './policy.js'

function reject(): never {
  return fail('HYPIT_PROOF_INVALID', '成片与已确认的构建计划不符')
}
export function verifyProof(run: Run, proof: BuildProof) {
  const { plan, source } = run.snapshot
  if (
    proof.outcome !== 'succeeded' ||
    proof.outputCount !== 1 ||
    !proof.buildId ||
    proof.projectVersion !== source.expectedVersion
  )
    reject()
  if (proof.projectSha256 !== plan.projectSha256 || proof.programSha256 !== plan.programSha256) reject()
  if (proof.targets.length !== 1 || proof.targets[0] !== plan.target) reject()
  verifySpecs(run, proof.video)
}
function verifySpecs(run: Run, v: BuildProof['video']) {
  const { plan } = run.snapshot
  for (const key of ['width', 'height', 'frameRate', 'frameCount'] as const)
    if (v[key] !== plan[key]) reject()
  if (!Number.isFinite(v.durationSeconds) || Math.abs(v.durationSeconds - plan.durationSeconds) > 0.15)
    reject()
  verifyVideo(v)
}
function verifyVideo(v: BuildProof['video']) {
  if (!v.hasAudio || v.audioPolicy !== 'silent-aac' || !v.chineseFonts?.length) reject()
  if (
    !Number.isSafeInteger(v.bytes) ||
    v.bytes < 12 ||
    v.bytes > 128 * 1024 ** 2 ||
    !/^[a-f0-9]{64}$/u.test(v.sha256)
  )
    reject()
}
function path(run: Run) {
  const root = process.env.OPTISENSUS_RENDER_WORK_ROOT
  if (!root || !/^hbr_[0-9a-f]{64}$/u.test(run.id)) reject()
  return join(root, run.id + '.mp4')
}
function verifyBytes(proof: BuildProof, bytes: Buffer) {
  if (
    bytes.length !== proof.video.bytes ||
    bytes.toString('ascii', 4, 8) !== 'ftyp' ||
    sha256Hex(bytes) !== proof.video.sha256
  )
    reject()
}
// 私有根中独占写入。只有同步完成后才能把工作单推进到 built。
export async function stage(run: Run, proof: BuildProof, bytes: Buffer) {
  verifyProof(run, proof)
  verifyBytes(proof, bytes)
  const file = await open(path(run), 'wx', 0o600)
  try {
    await file.writeFile(bytes)
    await file.sync()
  } finally {
    await file.close()
  }
}
export async function staged(run: Run) {
  const { proof } = run
  if (!proof) reject()
  verifyProof(run, proof)
  const file = await open(path(run), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size !== proof.video.bytes || stat.nlink !== 1) reject()
    const bytes = await file.readFile()
    verifyBytes(proof, bytes)
    return bytes
  } finally {
    await file.close()
  }
}
export async function discard(run: Run) {
  await unlink(path(run)).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e
  })
}
