'use client'

import { useEffect, useState } from 'react'
import { shortDigest } from '../../../../../../lib/script-video-model.ts'
import { GraphPreview } from './GraphPreview.tsx'
import type { ScriptVideoWorkspaceController } from './use-script-video-workspace.ts'
import styles from './script-video.module.css'

function ExampleCopyBox({
  exampleId,
  exampleTitle,
  canWrite,
  busy,
  controller,
}: {
  exampleId: string
  exampleTitle: string
  canWrite: boolean
  busy: boolean
  controller: ScriptVideoWorkspaceController
}) {
  const [copyName, setCopyName] = useState('')
  useEffect(() => {
    setCopyName(`${exampleTitle} · 个人副本`)
  }, [exampleId, exampleTitle])
  const disabled = !canWrite || busy
  const create = () => {
    const name = copyName.trim()
    if (name.length === 0) return
    void controller.createCopy({ exampleId, name })
  }
  return (
    <div
      hidden={!canWrite}
      className={canWrite ? styles.copyBox : undefined}
      data-testid="script-video-example-copy-box"
    >
      <label className={styles.label} htmlFor="copy-name">
        个人副本名称
      </label>

      <div className={styles.inlineForm}>
        <input
          id="copy-name"
          className={styles.input}
          data-testid="script-video-example-copy-name"
          value={copyName}
          maxLength={60}
          disabled={disabled}
          onChange={(event) => setCopyName(event.target.value)}

          placeholder="输入个人副本名称"
        />
        <button
          type="button"
          className={styles.button}
          data-testid="script-video-example-copy-button"
          disabled={disabled || copyName.trim().length === 0}
          onClick={create}
        >
          另存个人副本
        </button>
      </div>
    </div>
  )
}

export function ExampleDetail({
  controller,
  canWrite,
}: {
  controller: ScriptVideoWorkspaceController
  canWrite: boolean
}) {
  const example = controller.state.exampleDetail
  const busy = controller.state.busy !== null
  if (!example) return null
  return (
    <div
      className={styles.exampleDetail}
      id="script-example"
      tabIndex={-1}
      data-testid="script-video-example-detail"
      data-example-id={example.exampleId}
      data-readonly="true"
    >
      <div className={styles.stack}>
        <div className={styles.detailHead}>
          <h2>{example.title}</h2>
          <span className={styles.badgeMuted} data-testid="script-video-example-readonly-badge">
            只读示例
          </span>
        </div>
        {canWrite ? (
          <p className={styles.note}>{example.description}</p>
        ) : (
          <details className={styles.note}>
            <summary>示例说明</summary>
            <p>{example.description}</p>
          </details>
        )}
        <ExampleCopyBox
          exampleId={example.exampleId}
          exampleTitle={example.title}
          canWrite={canWrite}
          busy={busy}
          controller={controller}
        />
        <label className={styles.field}>
          <span className={styles.label}>示例原文案（只读）</span>
          <textarea
            className={styles.readonlyTextarea}
            data-testid="script-video-example-scripts"
            value={example.scriptsText}
            readOnly
            rows={7}
          />
        </label>
        <p className={styles.small}>示例摘要 {shortDigest(example.digest, 16)}</p>
      </div>
      <GraphPreview graph={example.preview} testId="script-video-example-graph" title="示例预览" />
    </div>
  )
}

export function ExamplePanel({ controller }: { controller: ScriptVideoWorkspaceController }) {
  const state = controller.state
  return (
    <section className={styles.panel} data-testid="script-video-examples">
      <div className={styles.panelHead}>
        <div>
          <h2>示例工程</h2>
        </div>
        <span className={styles.badgeMuted}>只读</span>
      </div>
      {!state.examples.length && <p className={styles.empty}>暂无示例。</p>}
      <div className={styles.exampleList}>
        {state.examples.map((example) => {
          const selected = example.exampleId === state.selectedExampleId
          return (
            <button
              key={example.exampleId}
              type="button"
              className={selected ? styles.exampleItemActive : styles.exampleItem}
              data-testid="script-video-example-item"
              data-example-id={example.exampleId}
              aria-pressed={selected}
              disabled={state.exampleLoading}
              data-selected={String(selected)}
              onClick={() => void controller.selectExample(example.exampleId)}
            >
              <strong>{example.title}</strong>
              <span className={styles.small}>
                {example.scriptCount} 条文案 · {example.nodeCount} 节点 · {example.edgeCount} 连线
              </span>
            </button>
          )
        })}
      </div>
      {state.exampleLoading ? (
        <p className={styles.note} data-testid="script-video-example-loading">
          正在加载示例详情…
        </p>
      ) : null}
    </section>
  )
}
