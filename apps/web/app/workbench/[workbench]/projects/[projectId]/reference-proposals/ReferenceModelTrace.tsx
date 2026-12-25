'use client'

import { shortReferenceDigest } from '../../../../../../lib/reference-proposal-model.ts'
import type {
  ReferenceProposal,
  ReferenceProposalInvocation,
} from '../../../../../../lib/reference-proposal-types.ts'
import styles from './reference.module.css'

function textOrEmpty(value: string | null | undefined): string {
  return value ?? ''
}

function textOrDash(value: string | null | undefined): string {
  return value ?? '—'
}

function configVersionText(value: number | null): string {
  return value === null ? '' : String(value)
}

function configVersionLabel(value: number | null): string {
  return value === null ? '—' : String(value)
}

function ModelTraceFacts({ invocation }: { invocation: ReferenceProposalInvocation }) {
  const digest = textOrEmpty(invocation.inputDigest)
  return (
    <dl className={styles.facts}>
      <div>
        <dt>调用状态</dt>
        <dd>
          {invocation.status} · 配置 {invocation.profileKey} v{configVersionLabel(invocation.configVersion)} ·{' '}
          {invocation.purpose}
        </dd>
      </div>
      <div>
        <dt>模型服务</dt>
        <dd>
          {textOrDash(invocation.provider)} / {textOrDash(invocation.modelId)}
        </dd>
      </div>
      <div>
        <dt>调用参数</dt>
        <dd>{JSON.stringify(invocation.parameters)}</dd>
      </div>
      <div>
        <dt>输入摘要</dt>
        <dd title={digest}>
          {shortReferenceDigest(invocation.inputDigest)} · 调用 ID{' '}
          {shortReferenceDigest(invocation.invocationId)}
        </dd>
      </div>
    </dl>
  )
}

export function ReferenceModelTrace({ proposal }: { proposal: ReferenceProposal }) {
  const invocation = proposal.invocation
  const invoked = proposal.kind === 'reference'
  return (
    <section
      className={styles.traceBox}
      data-testid="reference-trace"
      data-invoked={String(invoked)}
      data-provider={textOrEmpty(invocation.provider)}
      data-model-id={textOrEmpty(invocation.modelId)}
      data-config-version={configVersionText(invocation.configVersion)}
      data-profile-key={invocation.profileKey}
      data-purpose={invocation.purpose}
      data-status={invocation.status}
      data-input-digest={textOrEmpty(invocation.inputDigest)}
      data-invocation-id={textOrEmpty(invocation.invocationId)}
      data-replayed={String(invocation.replayed)}
    >
      <h3>模型调用追溯</h3>
      {invoked ? (
        <ModelTraceFacts invocation={invocation} />
      ) : (
        <p className={styles.note} data-testid="reference-trace-no-model">
          无参考排版提案未调用模型网关，无模型服务与输入摘要。
        </p>
      )}
    </section>
  )
}
