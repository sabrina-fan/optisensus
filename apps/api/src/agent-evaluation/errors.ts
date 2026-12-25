export class EvaluationError extends Error {
  override readonly name = 'EvaluationError'

  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message)
  }
}

export function evaluationFail(code: string, message: string, status = 400): never {
  throw new EvaluationError(code, message, status)
}
