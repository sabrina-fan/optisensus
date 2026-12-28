import { useId } from 'react'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import type { useRunExecution } from './use-run-panel.ts'
import styles from './AssistantLab.module.css'

function automaticHint(modes: ModelCapability['chatModes']) {
  if (!modes)
    return '首次使用原生工具。收到模型回退信号时改用结构化 JSON，最多额外调用一次。两次调用分别计量，可能增加费用。回退成功后，同一对话中若授权、工具范围和模型配置不变，后续可直接沿用结构化 JSON。每轮都会重新核验权限。'
  const json = modes.jsonSchema ? '普通 JSON Schema' : modes.promptJson ? '提示词 JSON' : ''
  if (!modes.nativeTools)
    return json ? '模型未声明原生工具，直接使用' + json + '。' : '当前档案没有可保留完整工具参数的协议。'
  if (!json) return '使用原生工具。没有可用的 JSON 兼容方式，不会额外调用。'
  return (
    '优先使用原生工具。仅收到专用回退信号时改用' +
    json +
    '，最多额外调用一次。两次调用分别计量，可能增加费用。同一对话在授权、范围和配置不变时沿用成功方式。'
  )
}

export function ToolModeField({
  state,
  modes,
}: {
  state: ReturnType<typeof useRunExecution>
  modes: ModelCapability['chatModes']
}) {
  const description = useId()
  return (
    <div className={styles.modeSettings}>
      <details>
        <summary>高级设置</summary>
        <label className={styles.field}>
          工具调用方式
          <select
            className={styles.select}
            data-testid="assistant-tool-mode"
            aria-describedby={description}
            value={state.toolMode}
            disabled={state.running}
            onChange={(event) => state.changeMode(event.target.value)}
          >
            <option value="auto">自动回退</option>
            <option value="native">原生工具{modes && !modes.nativeTools && '（未声明，仅查看历史）'}</option>
            <option value="strict-json" disabled>
              严格 JSON Schema（无法保留动作上限）
            </option>
            <option value="structured-json">
              结构化 JSON（普通 Schema）{modes && !modes.jsonSchema && '（未声明，仅查看历史）'}
            </option>
            <option value="prompt-json">
              提示词 JSON{modes && !modes.promptJson && '（未声明，仅查看历史）'}
            </option>
          </select>
        </label>
      </details>
      <span className={styles.muted} id={description} aria-live="polite">
        {state.toolMode === 'auto'
          ? automaticHint(modes)
          : '原生工具直接传参，普通 Schema 约束回复结构，提示词 JSON 由助手解析并校验。'}
        各方式独立保存对话。切换不会自动发送，再次运行可能扣费。
      </span>
    </div>
  )
}
