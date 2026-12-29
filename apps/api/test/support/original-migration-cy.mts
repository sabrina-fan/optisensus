import { PDFDocument } from 'pdf-lib'
import {
  CREATED,
  UPDATED,
  syntheticBytes,
  writeBytes,
  writeText,
  writeJson,
  pad,
} from './original-migration-files.mts'

async function syntheticPdf(pageCount: number): Promise<Buffer> {
  const document = await PDFDocument.create()
  for (let page = 0; page < pageCount; page += 1) {
    document.addPage([600, 800])
  }
  return Buffer.from(await document.save())
}

async function writeBookRenders(root: string, directory: string, index: number) {
  for (let render = 1; render <= 30; render += 1) {
    await writeBytes(
      root,
      `${directory}/renders/render-${pad(render)}.png`,
      syntheticBytes(`book-${index}-render-${render}`, 'png'),
    )
  }
  for (let extra = 1; extra <= 5; extra += 1) {
    await writeBytes(
      root,
      `${directory}/layout-${extra}.png`,
      syntheticBytes(`book-${index}-layout-${extra}`, 'png'),
    )
  }
  await writeText(root, `${directory}/render.log`, 'Synthetic render log\n')
  await writeText(root, `${directory}/BookFilm.tsx`, 'export const SyntheticBookFilm = null\n')
}

export async function writeCyBooks(root: string): Promise<void> {
  const pageCounts = [5, 5, 5, 6, 6]
  const ideaCounts = [2, 1, 1, 1, 1]
  const draftCounts = [0, 1, 1, 0, 0]
  const assetCounts = [1, 0, 0, 1, 0]
  for (let index = 0; index < 5; index += 1) {
    const bookId = `book-${pad(index + 1)}`
    const pageCount = pageCounts[index]!
    const directory = `cy-books/${bookId}.book-studio`
    const pdf = await syntheticPdf(pageCount)
    await writeBytes(root, `${directory}/source.pdf`, pdf)
    await writeBytes(root, `${directory}/1.jpg`, syntheticBytes(`book-${index}-cover`))
    await writeJson(
      root,
      `${directory}/pages.json`,
      Array.from({ length: pageCount }, (_, page) => ({
        page: page + 1,
        text: `Synthetic page ${page + 1}`,
        rotation: 0,
      })),
    )
    await writeJson(root, `${directory}/book.json`, {
      id: bookId,
      title: `Synthetic book ${index + 1}`,
      originalName: 'source.pdf',
      author: 'Synthetic Author',
      pageCount,
      coverPage: 1,
      created: CREATED,
      updated: UPDATED,
      ideas: Array.from({ length: ideaCounts[index]! }, (_, idea) => ({
        id: `idea-${index}-${idea}`,
        title: `Synthetic idea ${idea}`,
        category: 'pages',
        script: 'Synthetic idea script',
        pageRefs: [1],
      })),
      drafts: Array.from({ length: draftCounts[index]! }, (_, draft) => ({
        id: `draft-${index}-${draft}`,
        title: `Synthetic draft ${draft}`,
        category: 'pages',
        script: 'Synthetic draft script',
        pageRefs: [1],
      })),
      assets: Array.from({ length: assetCounts[index]! }, (_, asset) => ({
        id: `asset-${index}-${asset}`,
        name: `Synthetic asset ${asset}`,
      })),
    })
    if (index >= 3) await writeBookRenders(root, directory, index)
  }
  await writeBytes(
    root,
    'cy-books/incomplete.book-studio/source.pdf',
    Buffer.from('synthetic-incomplete-pdf'),
  )
}

export async function writeCyStudio(root: string): Promise<void> {
  const mediaCounts = [6, 6, 6, 5, 5, 5, 5, 5]
  const codeCounts = [7, 7, 7, 7, 7, 7, 6, 6]
  const beatCounts = [2, 2, 1, 1, 1, 1, 1, 1]
  const clipCounts = [1, 1, 1, 1, 0, 0, 0, 0]
  const captionCounts = [2, 2, 2, 2, 2, 2, 2, 1]
  for (let index = 0; index < 8; index += 1) {
    const directory = `cy-studio/studio-${pad(index + 1)}`
    await writeJson(root, `${directory}/project.json`, {
      id: `studio-${index + 1}`,
      module: 'synthetic-remotion',
      beats: Array.from({ length: beatCounts[index]! }, () => ({})),
      clips: Array.from({ length: clipCounts[index]! }, () => ({})),
      captions: Array.from({ length: captionCounts[index]! }, () => ({})),
      assets: Array.from({ length: index === 0 ? 1 : 0 }, () => ({})),
      exports: Array.from({ length: index === 0 ? 1 : 0 }, () => ({})),
    })
    for (let file = 1; file <= mediaCounts[index]!; file += 1) {
      await writeBytes(
        root,
        `${directory}/media/media-${pad(file)}.mp4`,
        syntheticBytes(`studio-${index}-media-${file}`),
      )
    }
    for (let file = 1; file <= codeCounts[index]!; file += 1) {
      await writeText(
        root,
        `${directory}/src/code-${pad(file)}.tsx`,
        `export const synthetic${index}_${file} = null\n`,
      )
    }
    for (let file = 1; file <= 4; file += 1) {
      await writeJson(root, `${directory}/misc/note-${pad(file)}.json`, { synthetic: file })
    }
  }
}

const jobCount = 11
const jobDir = (index: number): string => `cy-jobs/job-${pad((index % jobCount) + 1)}`

async function writeJobMedia(root: string) {
  for (let index = 0; index < 130; index += 1) {
    const extension = index % 3 === 0 ? 'png' : index % 3 === 1 ? 'mp4' : 'wav'
    await writeBytes(
      root,
      `${jobDir(index)}/media/media-${pad(index, 3)}.${extension}`,
      syntheticBytes(`job-media-${index}`),
    )
  }
  for (let index = 0; index < 12; index += 1) {
    await writeBytes(
      root,
      `${jobDir(index)}/finals/final-${pad(index + 1)}.mp4`,
      syntheticBytes(`job-final-${index}`),
    )
    await writeText(
      root,
      `${jobDir(index)}/finals/final-${pad(index + 1)}.srt`,
      `1\n00:00:00,000 --> 00:00:01,000\nSynthetic ${index + 1}\n`,
    )
  }
}

export async function writeCyJobs(root: string): Promise<void> {
  for (let index = 0; index < jobCount; index += 1) {
    await writeJson(root, `${jobDir(index)}/job.json`, {
      id: `job-${index + 1}`,
      status: 'synthetic',
    })
  }
  await writeJobMedia(root)
  for (let index = 0; index < 256; index += 1) {
    await writeText(
      root,
      `${jobDir(index)}/src/code-${pad(index, 3)}.tsx`,
      `export const jobCode${index} = null\n`,
    )
  }
  for (let index = 0; index < 15; index += 1) {
    await writeJson(root, `${jobDir(index)}/transcripts/t-${pad(index + 1)}/transcript.json`, {
      text: `Synthetic transcript ${index + 1}`,
    })
  }
  for (let index = 0; index < 6; index += 1) {
    await writeJson(root, `${jobDir(index)}/audio/sound-${pad(index + 1)}/book-sound.json`, {
      synthetic: true,
    })
    await writeJson(root, `${jobDir(index)}/audio/sources-${pad(index + 1)}/book-sources.json`, {
      synthetic: true,
    })
  }
  for (let index = 0; index < 4; index += 1) {
    await writeJson(root, `${jobDir(index)}/edit/edl-${pad(index + 1)}/edl.json`, { clips: [] })
  }
  for (let index = 0; index < 26; index += 1) {
    await writeJson(root, `${jobDir(index)}/plans/plan-${pad(index + 1)}/plan.json`, { steps: [] })
  }
  for (let index = 0; index < 92; index += 1) {
    await writeJson(root, `${jobDir(index)}/misc/misc-${pad(index + 1, 3)}.json`, {
      synthetic: index + 1,
    })
  }
}
