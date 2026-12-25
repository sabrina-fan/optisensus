import { readFileSync } from 'node:fs'
import { splitScript } from '../../../apps/api/src/jm/balanced-segments.ts'

type Jm005Case = {
  text: string
  seconds?: number
  speed?: number
  total_seconds?: number
}

const raw = process.argv[2] ?? readFileSync(0, 'utf8')
const inputs = JSON.parse(raw || '[]') as Jm005Case[]
const results = inputs.map((input) => {
  try {
    const value = splitScript({
      text: input.text,
      ...(input.seconds === undefined ? {} : { seconds: input.seconds }),
      ...(input.speed === undefined ? {} : { speed: input.speed }),
      ...(input.total_seconds === undefined ? {} : { totalSeconds: input.total_seconds }),
    })
    return { value }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
})
console.log(JSON.stringify(results))
