'use client'
import { modelInputs } from './library-model.ts'

import { useRef, useState } from 'react'
import { errorMessage, type RuntimeTable } from './capture.ts'
import { BROKEN_FIXTURE, PROP_FIXTURE } from './fixtures.ts'
import type { Mesh } from './geometry.ts'
import type { DirectorAsset } from './model.ts'
import { MAX_STAGE_FILE_BYTES } from './model.ts'
import { fetchFixtureModel, importLocalModel, loadFixtureIntoDocument } from './model-actions.ts'
import type { PersistentDocument } from './use-persistent-document.ts'

type LoadStatusState = 'idle' | 'loading' | 'ok' | 'error'

export type LoadStatus = {
  state: LoadStatusState
  text: string
}

export type ModelLoadState = {
  loadStatus: LoadStatus
  loadFailure: string | null
  loading: boolean
  start: (text: string) => void
  finish: () => void
  succeed: (text: string) => void
  fail: (error: unknown) => void
  clearError: () => void
}

type BindAsset = (asset: DirectorAsset, mesh: Mesh, sha256: string) => void

const IDLE_LOAD: LoadStatus = {
  state: 'idle',
  text: '模型加载就绪：可加载合成道具或导入本机 FBX / OBJ（静态网格，不读取外部贴图）',
}

export function useModelLoadState(): ModelLoadState {
  const [loadStatus, setLoadStatus] = useState<LoadStatus>(IDLE_LOAD)
  const [loadFailure, setLoadFailure] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const start = (text: string): void => {
    setLoading(true)
    setLoadStatus({ state: 'loading', text })
  }
  const finish = (): void => setLoading(false)
  const succeed = (text: string): void => {
    setLoadFailure(null)
    setLoadStatus({ state: 'ok', text })
  }
  const fail = (error: unknown): void => {
    const message = errorMessage(error)
    setLoadFailure(message)
    setLoadStatus({
      state: 'error',
      text: `模型加载失败：${message}；未创建节点或图片`,
    })
  }
  const clearError = (): void => {
    setLoadFailure(null)
    setLoadStatus({ state: 'ok', text: '已清除模型加载错误，可继续取景' })
  }
  return { loadStatus, loadFailure, loading, start, finish, succeed, fail, clearError }
}

export function useFixtureLoadActions(options: {
  persistent: PersistentDocument
  bindAsset: BindAsset
  load: ModelLoadState
}): { loadProp: () => Promise<void>; loadBroken: () => Promise<void> } {
  const { persistent, bindAsset, load } = options
  const loadProp = async (): Promise<void> => {
    load.start('正在加载合成道具模型…')
    try {
      const original = persistent.documentRef.current
      const result = await loadFixtureIntoDocument(original, PROP_FIXTURE)
      if (original !== persistent.documentRef.current) throw new Error('载入时工程已修改')
      bindAsset(result.asset, result.loaded.mesh, result.loaded.sha256)
      persistent.commitDocument(result.document)
      load.succeed(
        `已加载 ${PROP_FIXTURE.label} v${result.asset.version}（${result.asset.storageKey ?? ''}）`,
      )
    } catch (error) {
      load.fail(error)
    } finally {
      load.finish()
    }
  }
  const loadBroken = async (): Promise<void> => {
    load.start('正在加载损坏样例模型…')
    try {
      await fetchFixtureModel(BROKEN_FIXTURE)
      throw new Error('损坏样例未按预期失败')
    } catch (error) {
      load.fail(error)
    } finally {
      load.finish()
    }
  }
  return { loadProp, loadBroken }
}

export function useLocalImportAction(options: {
  persistent: PersistentDocument
  runtime: RuntimeTable
  bindAsset: BindAsset
  load: ModelLoadState
}): { importLocalFile: (files: File[]) => Promise<void> } {
  const { persistent, runtime, bindAsset, load } = options
  const runtimeRef = useRef(runtime)
  runtimeRef.current = runtime
  const importLocalFile = async (files: File[]): Promise<void> => {
    const file = files.find((f) => /\.(fbx|obj)$/iu.test(f.name)) ?? files[0]!
    load.start(`正在读取本机模型 ${file.name}…`)
    try {
      if (file.size === 0) throw new Error('模型文件为空')
      if (files.reduce((sum, f) => sum + f.size, 0) > MAX_STAGE_FILE_BYTES)
        throw new Error('模型文件超过 512 KB 上限')
      const inputs = await Promise.all(
        files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
      )
      const document = persistent.documentRef.current
      const outcome = await importLocalModel({
        document,
        runtime: runtimeRef.current,
        fileName: file.name,
        files: inputs,
      })
      if (document !== persistent.documentRef.current) throw new Error('导入时工程已修改，请重新选择文件')
      modelInputs.set(outcome.loaded.mesh, inputs)
      bindAsset(outcome.asset, outcome.loaded.mesh, outcome.loaded.sha256)
      const note = ' · ' + outcome.loaded.notice
      if (outcome.mode === 'reimport') {
        load.succeed(
          `已重新导入 ${outcome.asset.name} v${outcome.asset.version}（摘要一致，继续使用保存版本）${note}`,
        )
      } else {
        persistent.commitDocument(outcome.document)
        load.succeed(
          `已导入本地模型 ${outcome.asset.name} v${outcome.asset.version}（仅保存在当前设备，重开需重新导入）${note}`,
        )
      }
    } catch (error) {
      load.fail(error)
    } finally {
      load.finish()
    }
  }
  return { importLocalFile }
}
