import { checkCreation } from './book-creation-control.js'
import { setTimeout as delay } from 'node:timers/promises'
import { BookError } from './books/errors.js'
import type { SpeechSubmitInput } from './mp-006-contract.js'
import type { SpeechTranscriptionView } from './mp-006-views.js'
import type { SpeechGatewayApi } from './platform-gateway.service.js'
import type { SpeechGatewayCaller } from './speech-gateway.client.js'

export type BookSpeechInput = {
  versionId: string
  sha256: string
  byteSize: number
  idempotencyKey: string
  model: SpeechSubmitInput['model']
}

export async function transcribeBookAudio(
  speech: Pick<SpeechGatewayApi, 'submitTranscription' | 'getTranscription'>,
  caller: SpeechGatewayCaller,
  input: BookSpeechInput,
  grant: { url: string; expiresAt: string },
  trace: string,
): Promise<SpeechTranscriptionView> {
  checkCreation()
  const submitted = await speech.submitTranscription(
    caller,
    {
      idempotencyKey: input.idempotencyKey,
      source: {
        readGrant: {
          url: grant.url,
          expiresAt: grant.expiresAt,
          sha256: input.sha256,
          byteSize: input.byteSize,
          objectVersion: input.versionId,
        },
      },
      model: input.model,
    },
    trace,
  )
  return waitTranscription(speech, caller, input, submitted, trace)
}

export class TerminalTranscriptionError extends BookError {
  constructor() {
    super('BOOK_SPEECH_FAILED', '配音对齐失败，请稍后重试。')
  }
}

function checkSpeechReceipt(
  input: BookSpeechInput,
  receipt: SpeechTranscriptionView,
  expectedId = receipt.transcriptionId,
): void {
  const { source } = receipt
  if (
    receipt.transcriptionId !== expectedId ||
    receipt.profileKey !== input.model.profileKey ||
    receipt.purpose !== input.model.purpose ||
    source.objectVersion !== input.versionId ||
    source.sha256 !== input.sha256 ||
    source.byteSize !== input.byteSize
  ) {
    throw new BookError('BOOK_SPEECH_FAILED', '配音转写回执与请求不匹配。')
  }
}

async function waitTranscription(
  speech: Pick<SpeechGatewayApi, 'getTranscription'>,
  caller: SpeechGatewayCaller,
  input: BookSpeechInput,
  submitted: SpeechTranscriptionView,
  trace: string,
): Promise<SpeechTranscriptionView> {
  const deadline = Date.now() + 60_000
  checkSpeechReceipt(input, submitted)
  let current = submitted
  while (current.status !== 'succeeded') {
    if (current.status === 'failed' || current.status === 'cancelled') {
      throw new TerminalTranscriptionError()
    }
    if (Date.now() >= deadline) {
      throw new BookError('BOOK_SPEECH_FAILED', '配音对齐超时，请稍后重试。')
    }
    await delay(100)
    // 同稿同版本的转写按素材复用，只退出本次等待。
    checkCreation()
    current = await speech.getTranscription(caller, submitted.transcriptionId, trace)
    checkSpeechReceipt(input, current, submitted.transcriptionId)
  }
  return current
}
