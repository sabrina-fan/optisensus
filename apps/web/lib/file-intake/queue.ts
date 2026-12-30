import { save, createIntent } from '../asset-catalog-client.ts'
import { deliveryContentType } from '../delivery-model.ts'
import { UploadPartError } from '../upload-grant.ts'
import { IntakeError, projectUpload, type Scope, type Source, type Receipt } from './client.ts'

function media(file: File): Source | string {
  if (!file.size) return '空文件，无法上传'
  if (!file.name.trim() || file.name.length > 200) return '文件名须为 1 到 200 个字符'
  const contentType = deliveryContentType(file.name, file.type)
  if (/^image\/(png|jpeg|webp|gif)$/u.test(contentType)) return { file, contentType, category: 'image' }
  if (/^video\/(mp4|webm|quicktime)$/u.test(contentType)) return { file, contentType, category: 'video' }
  if (/^audio\/(mpeg|wav|x-wav|aac|mp4|ogg|flac|webm)$/u.test(contentType))
    return { file, contentType, category: 'audio' }
  return '不支持此格式，请选择图片、视频或音频'
}

export type RowView = {
  status: (text: string, error?: boolean) => void
  progress: (sent: number, total: number) => void
  action: (label?: string, run?: () => void) => void
}

function describe(error: unknown) {
  return error instanceof UploadPartError || error instanceof IntakeError
    ? error.message
    : '上传中断，请检查网络后重试'
}

function offerPersonal(
  scope: Scope,
  signal: AbortSignal,
  onSaved: () => void,
  receipt: Receipt & { title: string },
  row: RowView,
) {
  const intent = createIntent()
  const input = { projectId: scope.projectId, ...receipt, category: '' }
  async function store() {
    if (signal.aborted) return
    row.action()
    row.status('已保存到项目，正在加入个人库…')
    const result = await save(scope, { ...input, requestId: intent.for(input) }, signal)
    if (signal.aborted) return
    if (!result.ok || !result.data.managed || result.data.version !== receipt.version) {
      row.status('已保存到项目，' + (result.ok ? '个人库版本未确认' : result.message), true)
      row.action('重试入库', () => void store())
      return
    }
    row.status('已保存到项目，已加入个人库')
    onSaved()
  }
  row.action('加入个人库', () => void store())
}

export function uploadQueue(scope: Scope, signal: AbortSignal, onSaved: () => void) {
  let tail = Promise.resolve()
  return (file: File, row: RowView) => {
    const source = media(file)
    if (typeof source === 'string') {
      row.status(source, true)
      return
    }
    const upload = projectUpload(scope, source)
    async function run() {
      if (signal.aborted) return
      row.status('正在核对文件…')
      let receipt: Receipt
      try {
        receipt = await upload((sent, total) => {
          if (!signal.aborted) row.progress(sent, total)
        }, signal)
      } catch (error) {
        if (signal.aborted) return
        row.status(describe(error), true)
        row.action('重试上传', enqueue)
        return
      }
      if (signal.aborted) return
      row.status('已保存到项目')
      offerPersonal(scope, signal, onSaved, { ...receipt, title: file.name }, row)
    }
    function enqueue() {
      row.action()
      row.status('等待上传')
      tail = tail.then(run)
    }
    enqueue()
  }
}
