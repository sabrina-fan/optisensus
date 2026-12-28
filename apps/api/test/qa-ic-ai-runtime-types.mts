export const QA_IC_AI_PROFILE = 'qa-ic-ai-runtime'
export const QA_IC_AI_MODEL = 'qa-ic-ai-bailian-runtime'
export const QA_IC_AI_CREDENTIAL = 'qa-ic-ai-bailian-key'

export type JsonRecord = Record<string, unknown>

export type VendorReply = {
  readonly id?: string
  readonly status?: number
  readonly beforeReply?: () => Promise<void>
  readonly body: JsonRecord
}

export type VendorCall = {
  readonly method: string
  readonly path: string
  readonly authorization: string | undefined
  readonly body: JsonRecord | null
  readonly accepted: boolean
}

export type BusinessSummary = {
  readonly totals: {
    readonly limitAmount: number
    readonly reservedAmount: number
    readonly settledAmount: number
    readonly reversedAmount: number
    readonly availableAmount: number
  }
  readonly counts: {
    readonly accounts: number
    readonly reservations: number
    readonly ledgerEntries: number
  }
  readonly accounts: {
    readonly id: string
    readonly model: string
    readonly unit: string
    readonly limitAmount: number
    readonly reservedAmount: number
    readonly settledAmount: number
  }[]
  readonly reservations: {
    readonly updatedAt: string
    readonly id: string
    readonly taskId: string
    readonly accountId: string
    readonly model: string
    readonly unit: string
    readonly status: string
    readonly estimatedAmount: number
    readonly settledAmount: number
    readonly measuredQuantity: number | null
    readonly usageId: string | null
    readonly releaseReason: string | null
  }[]
  readonly ledgerEntries: {
    readonly id: string
    readonly taskId: string
    readonly reservationId: string | null
    readonly model: string
    readonly unit: string
    readonly kind: string
    readonly reason: string | null
    readonly reservedDelta: number
    readonly settledDelta: number
    readonly reversedDelta: number
  }[]
}

function usage() {
  return { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 }
}

export function plainReply(content: string): VendorReply {
  return {
    body: {
      choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage: usage(),
    },
  }
}

export function toolCallReply(name: string, argumentsValue: JsonRecord, id: string): VendorReply {
  return {
    body: {
      choices: [
        {
          message: {
            role: 'assistant',
            content: '',
            tool_calls: [
              {
                id,
                type: 'function',
                function: { name, arguments: JSON.stringify(argumentsValue) },
              },
            ],
          },
          finish_reason: 'tool_calls',
        },
      ],
      usage: usage(),
    },
  }
}
