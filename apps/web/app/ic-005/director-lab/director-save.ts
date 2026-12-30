import { openCanvas, saveCanvasDocument, type CanvasProject } from '../../../lib/canvas-archive-client.ts'
import { rememberWriter, watchAccess } from './director-offline.ts'
import { errorMessage } from './capture.ts'
import { asRecord } from '../../../lib/canvas-archive-wire.ts'
import { checkWriter, directorUser } from './director-access.ts'
import { directorWriter, type DirectorDraft } from './director-draft.ts'
import type { LabDocument } from './model.ts'

export const writeBlocks = {
  503: '已收到写回回执，但暂时无法核对权限，请刷新画布确认版本。',
  412: '画布版本已变化，请返回画布后重新打开导演台',
  403: '无权写入当前画布，请刷新页面核对权限',
}
export type WriteBlock = keyof typeof writeBlocks
export type SaveOptions = {
  canvas: Pick<CanvasProject, 'id' | 'version'> & Partial<Pick<CanvasProject, 'document'>>
  workspaceId: string
  userId: string
  draft: DirectorDraft
  onBlock: (code: WriteBlock, hide: boolean) => void
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    const row = asRecord(item)
    return row
      ? Object.fromEntries(
          Object.keys(row)
            .sort()
            .map((k) => [k, row[k]]),
        )
      : item
  })
}

function payload(canvas: CanvasProject, { nodes, edges, media }: LabDocument) {
  return { ...canvas.document, nodes, edges, media }
}

type Status = { text: string; retry: boolean; version: number; dirty: boolean }
export class DirectorSave {
  private version: number
  private remote?: CanvasProject
  private current: LabDocument
  private confirmed?: LabDocument
  private pending: { document: LabDocument; shot: boolean } | undefined
  private active: Promise<void> | undefined
  private timer: number | undefined
  private dirty: boolean
  private local = true
  private check = false
  private stopped = false
  private blocked: WriteBlock | null = null
  private paused = false

  constructor(
    private options: SaveOptions,
    private notify: (status: Status) => void,
  ) {
    const { draft, canvas } = options
    this.version = draft.base ?? canvas.version
    this.current = draft.document
    this.dirty = draft.base !== undefined
    this.check = this.dirty
  }

  private show(message: string, retry = false) {
    const detail = this.dirty ? (this.local ? ' · 已本地暂存' : ' · 本地暂存失败，修改尚未保存') : ''
    this.notify({ text: message + detail, retry, version: this.version, dirty: this.dirty })
  }

  private block(code: WriteBlock, hide = code === 403 && this.dirty): never {
    this.blocked = code
    this.options.onBlock(code, hide)
    throw new Error(writeBlocks[code])
  }

  private ensureActive() {
    if (this.stopped || this.blocked) throw new Error('导演台已关闭或不可写')
  }

  // 保存发生在服务端。旧会话的成功回执不能推进新会话的版本，也不能清除它的草稿。
  private async verifyReceipt() {
    this.ensureActive()
    const { workspaceId, userId } = this.options
    const actor = await checkWriter(workspaceId).catch(() => undefined)
    this.ensureActive()
    if (actor === undefined) this.block(503, true)
    if (actor !== userId) {
      rememberWriter(workspaceId, null)
      this.block(403, true)
    }
  }

  private async reconcile() {
    const { workspaceId, canvas } = this.options
    const result = await openCanvas(workspaceId, canvas.id)
    this.ensureActive()
    if (!result.ok) this.fail(result.error)
    const remote = result.value
    if (remote.id !== canvas.id || remote.status !== 'active') this.block(403)
    this.remote = remote
    if (remote.version === this.version) return
    if (remote.version !== this.version + 1) this.block(412)
    await this.verifyReceipt()
    this.confirmReceipt(remote)
  }

  private document(next: LabDocument) {
    const { canvas, draft } = this.options
    if (canvas.document)
      return { ...canvas.document, nodes: next.nodes, edges: next.edges, media: next.media }
    if (!this.remote) throw new Error('请先联网核对画布')
    return payload(this.remote, draft.merge(next, this.remote.document))
  }

  private confirmReceipt(remote: CanvasProject) {
    // 只有回读确认的同一修改才能消除丢回执状态。不得据此重放截图。
    const previous = this.pending?.document ?? this.current
    if (this.pending?.shot || canonical(remote.document) !== canonical(this.document(previous)))
      this.block(412)
    this.accept(previous)
  }

  private fail(error: { status: number; message: string }): never {
    if (error.status === 413) throw new Error('画布文档超过大小限制，无法继续追加截图')
    if (error.status === 412) this.block(412)
    if ([401, 403, 404].includes(error.status)) {
      rememberWriter(this.options.workspaceId, null)
      this.block(403)
    }
    throw new Error(error.message)
  }

  private accept(next: LabDocument, shot = false) {
    this.version++
    this.confirmed = next
    this.pending = undefined
    this.check = false
    // 写回回执先于调用方提交文档。先推进当前快照，让等待中的自动保存识别并丢弃旧稿。
    if (shot) this.current = next
    if (next !== this.current) {
      this.local = this.options.draft.save(this.current, this.version)
      this.schedule()
      return
    }
    this.dirty = false
    try {
      this.options.draft.clear()
    } catch {
      this.show('已保存，本地草稿清理失败')
      return
    }
    this.show('已保存')
  }

  private async authorize(shot: boolean) {
    const { workspaceId, userId } = this.options
    const actor = shot && !this.dirty ? await directorUser() : await directorWriter(workspaceId)
    // 未编辑的手动截图由原写接口处理会话过期并跳转登录。
    if (actor !== userId && !(shot && !this.dirty && actor === null)) this.block(403)
  }

  private async write(next: LabDocument, shot: boolean) {
    const { workspaceId, canvas } = this.options
    this.show('保存中')
    if (!this.confirmed && this.version > canvas.version) this.block(412)
    await this.authorize(shot)
    if (this.check) await this.reconcile()
    this.ensureActive()
    if (this.confirmed === next) return
    this.check = true
    this.pending = { document: next, shot }
    const saved = await saveCanvasDocument(workspaceId, canvas.id, this.version, this.document(next))
    this.ensureActive()
    if (!saved.ok) this.fail(saved.error)
    if (saved.value.id !== canvas.id || saved.value.version !== this.version + 1)
      throw new Error('画布版本不匹配')
    await this.verifyReceipt()
    this.accept(next, shot)
  }

  private async flush(next: LabDocument, shot = false): Promise<void> {
    if (this.active) {
      await this.active
      if (!shot && next !== this.current) return
      return this.flush(next, shot)
    }
    if (this.blocked) throw new Error(writeBlocks[this.blocked])
    this.ensureActive()
    if (this.confirmed === next) return
    this.active = this.write(next, shot)
    try {
      await this.active
    } catch (error) {
      this.show('保存失败 · ' + errorMessage(error), !this.blocked && this.dirty)
      throw error
    } finally {
      this.active = undefined
    }
  }

  retry = () => {
    window.clearTimeout(this.timer)
    if (!this.dirty || this.blocked || this.paused || this.stopped) return
    if (!navigator.onLine) {
      this.offline()
      return
    }
    void this.flush(this.current).catch(() => {})
  }

  private schedule() {
    window.clearTimeout(this.timer)
    if (this.blocked) {
      this.show('保存失败 · ' + writeBlocks[this.blocked])
      return
    }
    if (!navigator.onLine) {
      this.offline()
      return
    }
    this.show('保存中')
    if (!this.paused) this.timer = window.setTimeout(this.retry, 1400)
  }

  edit(next: LabDocument) {
    if (this.stopped || this.blocked === 403 || this.blocked === 503) return
    this.current = next
    if (next === this.confirmed) return
    this.dirty = true
    this.local = this.options.draft.save(next, this.version)
    this.schedule()
  }

  async insertModel({ next, declaration }: ReturnType<typeof import('./library-model.ts').attachModel>) {
    this.pause(true)
    try {
      if (this.active) await this.active
      if (this.blocked || this.stopped) throw new Error('当前画布不可写')
      await this.authorize(false)
      if (this.check) await this.reconcile()
      const { canvas, workspaceId } = this.options
      if (this.stopped) throw new Error('画布已关闭')
      const saved = await saveCanvasDocument(workspaceId, canvas.id, this.version, this.document(next), [
        declaration,
      ])
      this.ensureActive()
      if (!saved.ok) this.fail(saved.error)
      if (saved.value.id !== canvas.id || saved.value.version !== this.version + 1)
        throw new Error('画布版本不匹配')
      await this.verifyReceipt()
      const { nodes, edges, media } = saved.value.document
      this.current = { ...next, nodes, edges, media }
      this.accept(this.current)
      return this.current
    } finally {
      this.pause(false)
    }
  }
  manual = (next: LabDocument) => this.flush(next, next !== this.current)

  discard(onClose: (saved: boolean) => void) {
    if (!window.confirm('放弃本窗口暂存的修改，重新读取服务器版本？')) return
    try {
      this.options.draft.clear()
    } catch {
      this.show('本地草稿清理失败')
      return
    }
    onClose(true)
  }
  pause(value: boolean) {
    this.paused = value
    if (value) window.clearTimeout(this.timer)
    else if (!this.stopped && this.dirty && !this.check && !this.active && !this.blocked) this.schedule()
  }

  private offline = () => {
    this.check = true
    if (this.dirty) this.show('网络已断开，联网后自动同步', true)
  }
  private online = () => {
    this.check = true
    this.retry()
  }
  start() {
    this.stopped = false
    if (this.dirty) this.schedule()
    else this.show(this.options.draft.warning || '编辑后自动保存')
    const unwatch = watchAccess(this.options.workspaceId, this.options.userId, () => {
      this.blocked = 403
      this.options.onBlock(403, true)
    })
    window.addEventListener('online', this.online)
    window.addEventListener('offline', this.offline)
    return () => {
      unwatch()
      this.stopped = true
      window.clearTimeout(this.timer)
      window.removeEventListener('online', this.online)
      window.removeEventListener('offline', this.offline)
    }
  }
  close(onClose: (saved: boolean) => void) {
    if (this.dirty) {
      const message = this.local
        ? '修改尚未同步，已本地暂存。返回画布？'
        : '本地暂存失败，关闭会丢失尚未保存的修改。仍要返回画布？'
      if (!window.confirm(message)) return
    }
    onClose(this.version !== this.options.canvas.version || !!this.active)
  }
}
