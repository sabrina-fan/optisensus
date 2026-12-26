import { readFileSync } from 'node:fs'

// 适配器只接收合成输入。预期值留在对照进程中。
export function sample<T>(evaluate: (input: T) => unknown) {
  const inputs = JSON.parse(readFileSync(0, 'utf8')) as T[]
  console.log(JSON.stringify(inputs.map((input) => ({ value: evaluate(input) }))))
}
