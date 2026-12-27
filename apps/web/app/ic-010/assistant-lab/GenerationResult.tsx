import { asRecord } from '../../../lib/identity-client.ts'
import type { Data } from './use-media-chat.ts'

function text(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? value : '—'
}
export function GenerationResult({ result }: { result: Data }) {
  const draft = result.status === 'draft'
  const artifacts: unknown[] = Array.isArray(result.artifacts) ? result.artifacts : []
  return (
    <>
      <p>
        {text(result.profileKey)} · {text(result.modelId)} · v{text(result.configVersion)}
      </p>
      {draft ? (
        <p>已准备草稿，数量 {text(result.count)}。未调用生成模型。</p>
      ) : (
        <>
          <p>
            归档 {artifacts.length} 份 · 任务 {text(result.taskId)}
          </p>
          <details>
            <summary>核对用量和归档版本</summary>
            <p>用量记录 {text(result.usageId)}</p>
            <ol>
              {artifacts.map((value, i) => {
                const item = asRecord(value)
                return (
                  <li key={i}>
                    {text(item?.mediaType)} · {text(item?.byteSize)} 字节
                    <br />
                    素材 {text(item?.assetId)} · 版本 {text(item?.versionId)}
                    <br />
                    摘要 {text(item?.digest)}
                  </li>
                )
              })}
            </ol>
          </details>
        </>
      )}
      <p>请在下方变更列表单独确认回填，写入后可撤销。</p>
    </>
  )
}
