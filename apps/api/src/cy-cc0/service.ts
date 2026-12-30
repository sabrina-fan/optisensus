import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { isAbsolute, join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import {
  openMediaWorkspace,
  closeMediaWorkspace,
  decodePcm,
  SAMPLE_RATE,
  CHANNELS,
} from '../sound-media-tools.ts'
import { ImportsDatabaseService } from '../imports-database.service.ts'
import { FixtureCyCc0Source } from './fixture.ts'
import { ControlledHttpsClient } from './network.ts'
import { BundleCyCc0CatalogRepository } from './repository.ts'
import { ControlledCyCc0Source, type CyCc0Fetch } from './source.ts'
import { CyCc0CacheStore } from './store.ts'
import { CyCc0CatalogSynchronizer } from './synchronizer.ts'
import type { CyCc0Mode, CyCc0PublicStatus } from './types.ts'

type Runner = {
  synchronizer: CyCc0CatalogSynchronizer
  mode: CyCc0Mode
  auto: boolean
}

function enabledOf(value: string | undefined): boolean {
  return value === 'true'
}

function autoSyncOf(value: string | undefined): boolean | null {
  if (value === undefined || value === 'true') return true
  if (value === 'false') return false
  return null
}

@Injectable()
export class CyCc0CatalogService implements OnModuleInit, OnModuleDestroy {
  private runner: Runner | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private pending: Promise<CyCc0PublicStatus> | undefined
  private closed = false
  private configurationFailure: { mode: CyCc0Mode | 'disabled'; message: string } | undefined

  constructor(@Inject(ImportsDatabaseService) private readonly imports: ImportsDatabaseService) {}

  async onModuleInit(): Promise<void> {
    this.configure()
    if (!this.runner?.auto) return
    const status = await this.safeStatus()
    if (status.state === 'syncing' || status.nextRefreshAt === null) {
      void this.run(false).catch(() => undefined)
      return
    }
    this.schedule(status)
  }

  async onModuleDestroy(): Promise<void> {
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
    await this.pending?.catch(() => undefined)
  }

  private configure(): void {
    if (!enabledOf(process.env.OPTISENSUS_CY_CC0_CATALOG_ENABLED)) return
    const requestedMode = process.env.OPTISENSUS_CY_CC0_MODE ?? 'live'
    const mode = configuredMode(requestedMode)
    const fail = (message: string) => {
      this.configurationFailure = { mode, message }
    }
    if (mode === 'disabled') return fail('联网目录模式配置无效')
    if (mode === 'fixture' && process.env.NODE_ENV !== 'test') return fail('协议替身只允许在测试环境启用')
    const auto = autoSyncOf(process.env.OPTISENSUS_CY_CC0_AUTO_SYNC)
    if (auto === null) return fail('后台同步配置无效')
    const bundleRoot = process.env.OPTISENSUS_BUNDLE_ROOT
    const cacheRoot = process.env.OPTISENSUS_CY_CC0_CACHE_ROOT
    if (!absolutePath(bundleRoot)) return fail('未配置随包资源目录')
    if (!absolutePath(cacheRoot)) return fail('未配置 CC0 缓存目录')
    const source = this.source(mode)
    if (!source) return fail('未配置有效的协议替身文件')
    const repository = new BundleCyCc0CatalogRepository(
      async () => ({ bundles: (await this.imports.store()).bundles }),
      bundleRoot,
    )
    const synchronizer = new CyCc0CatalogSynchronizer({
      mode,
      cache: new CyCc0CacheStore(cacheRoot),
      repository,
      source,
      probeAudio: decodeAudio,
    })
    this.runner = { synchronizer, auto, mode }
  }

  private source(mode: CyCc0Mode): CyCc0Fetch | null {
    if (mode === 'live') return new ControlledCyCc0Source(ControlledHttpsClient.production())
    const path = process.env.OPTISENSUS_CY_CC0_FIXTURE_FILE
    return path && isAbsolute(path) ? new FixtureCyCc0Source(path) : null
  }
  private disabledStatus(): CyCc0PublicStatus {
    const enabled = enabledOf(process.env.OPTISENSUS_CY_CC0_CATALOG_ENABLED)
    if (!enabled)
      return {
        configured: false,
        onlineEnabled: false,
        mode: 'disabled',
        fixture: false,
        state: 'disabled',
        itemCount: 0,
        updatedAt: null,
        nextRefreshAt: null,
        rejectedCount: 0,
        message: '联网 CC0 目录未启用，仅使用本地音效',
      }
    const failure = this.configurationFailure
    return {
      configured: true,
      onlineEnabled: false,
      mode: failure?.mode ?? 'disabled',
      fixture: failure?.mode === 'fixture',
      state: 'unavailable',
      itemCount: 0,
      updatedAt: null,
      nextRefreshAt: null,
      rejectedCount: 0,
      message: failure?.message ?? '联网 CC0 目录配置无效，仅使用本地音效',
    }
  }

  private async safeStatus(): Promise<CyCc0PublicStatus> {
    if (!this.runner) return this.disabledStatus()
    try {
      return await this.runner.synchronizer.status()
    } catch {
      return {
        ...this.disabledStatus(),
        configured: true,
        state: 'unavailable',
        message: 'CC0 目录状态不可读，仅使用本地音效',
      }
    }
  }

  status(): Promise<CyCc0PublicStatus> {
    return this.safeStatus()
  }

  accepts(mode: CyCc0Mode) {
    return this.runner?.mode === mode
  }

  refreshable(): boolean {
    return this.runner !== undefined
  }

  async refresh(): Promise<CyCc0PublicStatus> {
    if (!this.runner) return this.disabledStatus()
    return this.run(true)
  }

  private run(force: boolean): Promise<CyCc0PublicStatus> {
    if (!this.runner) return Promise.resolve(this.disabledStatus())
    if (this.pending) return this.pending
    const pending = this.runner.synchronizer
      .sync({ force })
      .catch(() => ({
        ...this.disabledStatus(),
        configured: true,
        state: 'offline' as const,
        message: '同步失败，将稍后重试',
      }))
      .then((status) => {
        this.schedule(status)
        return status
      })
      .finally(() => {
        if (this.pending === pending) this.pending = undefined
      })
    this.pending = pending
    return pending
  }

  private schedule(status: CyCc0PublicStatus): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
    if (this.closed || !this.runner?.auto) return
    const requested = status.nextRefreshAt === null ? Number.NaN : Date.parse(status.nextRefreshAt)
    const delay = Number.isFinite(requested) ? Math.max(0, requested - Date.now()) : 15 * 60 * 1000
    this.timer = setTimeout(() => {
      this.timer = undefined
      if (!this.closed) void this.run(false).catch(() => undefined)
    }, delay)
    this.timer.unref()
  }
}

function configuredMode(v: string) {
  return v === 'live' || v === 'fixture' ? v : 'disabled'
}
function absolutePath(v: string | undefined): v is string {
  return !!v && isAbsolute(v)
}

async function decodeAudio(bytes: Buffer) {
  const workspace = await openMediaWorkspace()
  try {
    const path = join(workspace.media.inputRoot, 'effect.bin')
    await writeFile(path, bytes, { mode: 0o444 })
    const pcm = await decodePcm(workspace.media, path, {
      label: '校验 CC0 音效',
      maxOutputBytes: SAMPLE_RATE * CHANNELS * 4 * 5,
      errorCode: 'SOUND_RENDER_FAILED',
    })
    return { durationSeconds: pcm.length / (SAMPLE_RATE * CHANNELS) }
  } finally {
    await closeMediaWorkspace(workspace)
  }
}
