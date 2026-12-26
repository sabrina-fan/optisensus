import { sample } from '../sample.mts'
import { parseImageCount } from '../../../apps/web/lib/image-creation-model.ts'
sample((options: string[]) => options.map((text) => parseImageCount(text) ?? null))
