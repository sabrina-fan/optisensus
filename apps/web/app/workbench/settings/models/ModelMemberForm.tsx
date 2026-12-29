'use client'

import { useRef, useState, type FormEvent } from 'react'
import { asRecord } from '../../../../lib/identity-client.ts'
import { submitModelInvocation } from '../../../../lib/model-settings-client.ts'
import {
  buildMemberParameters,
  type ModelCapability,
  type ModelInvocation,
} from '../../../../lib/model-settings-model.ts'
import { ParameterFields } from './ModelMemberFields.tsx'
import styles from './ModelSettingsPanel.module.css'
import { errorMessage, type ModelNotice } from './model-settings-ui.ts'
import { useSingleFlight } from './use-model-request.ts'

type InvocationFormProps = {
  base: string
  selected: ModelCapability | undefined
  canWrite: boolean
  busy: boolean
  values: Record<string, string | boolean>
  inputText: string
  onValueChange: (name: string, value: string | boolean) => void
  onInputChange: (value: string) => void
  onSubmit: (invocation: ModelInvocation) => void
  onNotice: (notice: ModelNotice | null) => void
  onBusyChange: (busy: boolean) => void
}

function newIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  return `model-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
}

function parseInvocationInput(
  text: string,
): { ok: true; value: Record<string, unknown> } | { ok: false; message: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, message: '调用输入不是合法 JSON' }
  }
  const record = asRecord(parsed)
  if (!record) return { ok: false, message: '调用输入必须是 JSON 对象' }
  return { ok: true, value: record }
}

function buildInvocationPayload(
  values: Record<string, string | boolean>,
  inputText: string,
  fields: Record<string, ModelCapability['parameters'][string]>,
):
  | { ok: true; value: { parameters: Record<string, unknown>; input: Record<string, unknown> } }
  | { ok: false; message: string } {
  const parameters = buildMemberParameters(fields, values)
  if (!parameters.ok) return parameters
  const input = parseInvocationInput(inputText)
  if (!input.ok) return input
  return { ok: true, value: { parameters: parameters.value, input: input.value } }
}

function useInvocationSubmit(props: InvocationFormProps) {
  const { base, selected, busy, values, inputText, onSubmit, onNotice, onBusyChange } = props
  const [formError, setFormError] = useState<string | null>(null)
  const pendingKey = useRef<{ signature: string; key: string } | null>(null)
  const { run, locked, mounted } = useSingleFlight(onBusyChange)

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (busy || locked.current) return
    setFormError(null)
    if (!selected || !selected.available) {
      setFormError('请选择当前可用的模型配置')
      return
    }
    const payload = buildInvocationPayload(values, inputText, selected.parameters)
    if (!payload.ok) {
      setFormError(payload.message)
      return
    }
    const signature = JSON.stringify({
      base,
      purpose: selected.purpose,
      profileKey: selected.profileKey,
      configVersion: selected.configVersion,
      parameters: payload.value.parameters,
      input: payload.value.input,
    })
    const existing = pendingKey.current
    const pending = existing?.signature === signature ? existing : { signature, key: newIdempotencyKey() }
    pendingKey.current = pending
    void run(async () => {
      try {
        const result = await submitModelInvocation(base, {
          purpose: selected.purpose,
          profileKey: selected.profileKey,
          idempotencyKey: pending.key,
          parameters: payload.value.parameters,
          input: payload.value.input,
        })
        if (!mounted.current) return
        if (pendingKey.current?.signature === signature) pendingKey.current = null
        onNotice({
          tone: 'ok',
          text: result.replayed
            ? `已重放任务 ${result.invocation.invocationId}`
            : `已提交模型调用 ${result.invocation.invocationId}`,
        })
        onSubmit(result.invocation)
      } catch (error) {
        if (!mounted.current) return
        const text = errorMessage(error)
        setFormError(text)
        onNotice({ tone: 'error', text })
      }
    })
  }

  return { formError, submit }
}

function SelectedConfigSummary({ profile }: { profile: ModelCapability }) {
  return (
    <div className={styles.metaText} data-testid="model-member-selected-summary">
      当前选择：{profile.displayName}（{profile.profileKey}）· v{profile.configVersion} · {profile.provider} /{' '}
      {profile.modelId}
    </div>
  )
}

function InvocationFormInput({
  selected,
  values,
  disabled,
  inputText,
  onValueChange,
  onInputChange,
}: {
  selected: ModelCapability | undefined
  values: Record<string, string | boolean>
  disabled: boolean
  inputText: string
  onValueChange: (name: string, value: string | boolean) => void
  onInputChange: (value: string) => void
}) {
  return (
    <>
      {selected ? (
        <ParameterFields
          fields={selected.parameters}
          values={values}
          disabled={disabled}
          onChange={onValueChange}
        />
      ) : (
        <p className={styles.metaText}>先在上方选择可用的模型配置。</p>
      )}
      <label className={styles.field}>
        <span>调用输入（JSON 对象）</span>
        <textarea
          className={styles.textarea}
          data-testid="model-invocation-input"
          rows={4}
          value={inputText}
          disabled={disabled}
          onChange={(event) => onInputChange(event.target.value)}
        />
      </label>
    </>
  )
}

export function InvocationForm(props: InvocationFormProps) {
  const { formError, submit } = useInvocationSubmit(props)
  const { selected, canWrite, busy, values, inputText, onValueChange, onInputChange } = props
  const disabled = busy || !canWrite || !selected || !selected.available
  return (
    <form className={styles.card} data-testid="model-invocation-form" onSubmit={submit}>
      <div className={styles.cardHead}>
        <h3>发起模型调用</h3>
        {selected ? <SelectedConfigSummary profile={selected} /> : null}
      </div>
      {!canWrite ? <p className={styles.noticeError}>当前角色只读，不能发起模型调用。</p> : null}
      <InvocationFormInput
        selected={selected}
        values={values}
        disabled={disabled}
        inputText={inputText}
        onValueChange={onValueChange}
        onInputChange={onInputChange}
      />
      {formError ? (
        <p className={styles.noticeError} data-testid="model-invocation-form-error">
          {formError}
        </p>
      ) : null}
      <div className={styles.actions}>
        <button
          className={styles.primaryButton}
          data-testid="model-invocation-submit"
          type="submit"
          disabled={disabled}
        >
          {busy ? '提交中…' : '提交调用'}
        </button>
      </div>
    </form>
  )
}
