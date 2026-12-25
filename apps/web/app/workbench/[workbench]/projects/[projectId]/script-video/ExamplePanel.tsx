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
    <div className={styles.copyBox} data-testid="script-video-example-copy-box">
      <h3>另存为个人副本</h3>
      <p className={styles.small}>示例始终只读；先另存个人副本，再在副本上修改、预览与导出。</p>
      <div className={styles.inlineForm}>
        <input
          className={styles.input}
          data-testid="script-video-example-copy-name"
          value={copyName}
          maxLength={60}
          disabled={disabled}
          onChange={(event) => setCopyName(event.target.value)}
          aria-label="个人副本名称"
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
      {!canWrite ? <p className={styles.small}>当前账号为只读权限，不能另存副本。</p> : null}
    </div>
  )
}

function ExampleDetail({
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
      data-testid="script-video-example-detail"
      data-example-id={example.exampleId}
      data-readonly="true"
    >
      <div className={styles.detailHead}>
        <div>
          <h2>{example.title}</h2>
          <p className={styles.note}>{example.description}</p>
        </div>
        <span className={styles.badgeMuted} data-testid="script-video-example-readonly-badge">
          只读示例 · 不可修改
        </span>
      </div>
      <p className={styles.small}>
        示例摘要 {shortDigest(example.digest, 16)} · {example.rows.length} 条文案
      </p>
      <label className={styles.field}>
        <span className={styles.label}>示例原文案（只读）</span>
        <textarea
          className={styles.readonlyTextarea}
          data-testid="script-video-example-scripts"
          value={example.scriptsText}
          readOnly
          rows={12}
        />
      </label>
      <GraphPreview graph={example.preview} testId="script-video-example-graph" title="示例预览" />
      <ExampleCopyBox
        exampleId={example.exampleId}
        exampleTitle={example.title}
        canWrite={canWrite}
        busy={busy}
        controller={controller}
      />
    </div>
  )
}

export function ExamplePanel({
  controller,
  canWrite,
}: {
  controller: ScriptVideoWorkspaceController
  canWrite: boolean
}) {
  const state = controller.state
  return (
    <section className={styles.panel} data-testid="script-video-examples">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>随包示例</p>
          <h2>只读示例工程</h2>
        </div>
        <span className={styles.badgeMuted}>示例只读</span>
      </div>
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
      <ExampleDetail controller={controller} canWrite={canWrite} />
    </section>
  )
}
