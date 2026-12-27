import { useState } from 'react'
import type { Choice, CreationState } from './dialog-interaction.ts'
import type { useRunExecution } from './use-run-panel.ts'
import styles from './AssistantLab.module.css'

type Execution = ReturnType<typeof useRunExecution>
const phaseNames = new Map([
  ['intake', '需求梳理'],
  ['concept', '创意构思'],
  ['script', '剧本'],
  ['breakdown', '剧本拆解'],
  ['references', '参考素材'],
  ['storyboard', '分镜'],
  ['video', '视频'],
  ['audio', '音频'],
  ['review', '复核'],
  ['complete', '完成'],
])
function Choices({ questions, state }: { questions: Choice[]; state: Execution }) {
  const [answers, setAnswers] = useState<number[]>([])
  const ready = questions.every((_, i) => answers[i] !== undefined)
  const disabled = state.running || state.disabled
  return (
    <div className={styles.card} data-testid="dialog-choices">
      <strong>请选择每道题的答案</strong>
      {questions.map(({ question, options }, index) => (
        <fieldset key={index} className={styles.card} disabled={disabled}>
          <legend>
            {index + 1}. {question}
          </legend>
          <div className={styles.row}>
            {options.map((option, i) => (
              <label key={i} className={styles.checkItem}>
                <input
                  type="radio"
                  name={'choice-' + index}
                  checked={answers[index] === i}
                  onChange={() =>
                    setAnswers((previous) => {
                      const next = previous.slice()
                      next[index] = i
                      return next
                    })
                  }
                />
                {option}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <p className={styles.hint}>
        按题序发送答案，仅续一轮只读对话。调用文本模型可能计费，不会批准画布修改或媒体生成。
      </p>
      <button
        type="button"
        data-testid="choice-submit"
        className={styles.primaryButton}
        disabled={!ready || disabled}
        onClick={() => state.answer(answers)}
      >
        提交答案并继续
      </button>
    </div>
  )
}
function Memory({ value }: { value: CreationState }) {
  return (
    <div data-testid="agent-state">
      <strong>创作阶段 · {phaseNames.get(value.phase) ?? value.phase}</strong>
      {value.brief ? <p>助手记录 · {value.brief}</p> : null}
      {value.targetDurationSeconds ? <p>目标时长 {value.targetDurationSeconds} 秒</p> : null}
      {value.referenceNodeIds?.length ? <p>参考节点 {value.referenceNodeIds.join('、')}</p> : null}
      {value.approvedPlan ? <p>本人已确认方案 · {value.approvedPlan}</p> : null}
      {value.approvedNodeIds?.length ? <p>本人已确认节点 {value.approvedNodeIds.join('、')}</p> : null}
    </div>
  )
}
export function DialogInteraction({ state }: { state: Execution }) {
  const { questions, agentState, pendingApproval: pending } = state.dialog.interaction
  return (
    <>
      {agentState ? (
        <div data-testid="dialog-state" className={styles.card}>
          <Memory value={agentState} />
          <p className={styles.hint}>仅保存于本次对话，不授权操作或费用。</p>
          {pending ? (
            <div data-testid="state-pending" className={styles.card}>
              <strong>助手建议 · 等待本人确认</strong>
              {pending.approvedPlan ? <p>方案 · {pending.approvedPlan}</p> : null}
              {pending.approvedNodeIds ? (
                <p>节点 · {pending.approvedNodeIds.join('、') || '清空已确认节点'}</p>
              ) : null}
              <label className={styles.checkItem}>
                <input
                  type="checkbox"
                  data-testid="state-approve"
                  checked={state.approval === pending.id}
                  disabled={state.running || state.disabled}
                  onChange={(event) => state.setApproval(event.target.checked ? pending.id : '')}
                />
                我确认以上内容，随下一条消息保存。勾选后仅只读续轮，未勾选发送则放弃本次建议。
              </label>
            </div>
          ) : null}
        </div>
      ) : null}
      {questions ? <Choices questions={questions} state={state} /> : null}
    </>
  )
}
