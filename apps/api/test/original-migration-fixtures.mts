import { mkdir } from 'node:fs/promises'
import { buildZip, type ZipEntrySpec } from './support/imports-zip-builder.mts'
import { writeIcZips, writeIcSqlite } from './support/original-migration-ic.mts'
import { writeCyBooks, writeCyJobs, writeCyStudio } from './support/original-migration-cy.mts'
import { writeJmLibraries, writeJmTasks } from './support/original-migration-jm.mts'
import {
  CREATED,
  UPDATED,
  syntheticBytes,
  writeBytes,
  writeJson,
  pad,
} from './support/original-migration-files.mts'

type JsonObject = Record<string, unknown>

export async function writeScriptVideo(root: string): Promise<void> {
  const directory = 'script-video'
  const nodes: JsonObject[] = []
  for (let index = 1; index <= 4; index += 1) {
    nodes.push({
      id: `source-${index}`,
      type: 'text',
      title: `source-${index}`,
      metadata: { content: `Synthetic row ${index}`, seconds: 3 },
    })
  }
  for (let index = 1; index <= 4; index += 1) {
    nodes.push({
      id: `prompt-${index}`,
      type: 'text',
      title: `prompt-${index}`,
      metadata: { content: `Synthetic prompt ${index}` },
    })
  }
  for (let index = 1; index <= 4; index += 1) {
    nodes.push({ id: `video-${index}`, type: 'video', title: `video-${index}`, metadata: {} })
  }
  const connections = Array.from({ length: 8 }, (_, index) => ({
    id: `edge-${index + 1}`,
    fromNodeId: nodes[index % nodes.length]!.id,
    toNodeId: nodes[(index + 5) % nodes.length]!.id,
    referenceOrder: index,
  }))
  await writeJson(root, `${directory}/project.json`, {
    project: {
      id: 'script-video-1',
      title: 'Synthetic script video',
      createdAt: CREATED,
      updatedAt: UPDATED,
      nodes,
      connections,
    },
    files: [{ name: '01.mp4' }, { name: '02.mp4' }, { name: '03.mp4' }, { name: '04.mp4' }],
  })
  for (let index = 1; index <= 4; index += 1) {
    await writeBytes(root, `${directory}/${pad(index)}.mp4`, syntheticBytes(`script-video-${index}`))
  }
  await writeBytes(root, `${directory}/cover.webp`, syntheticBytes('script-video-cover', 'png'))
}

async function writePopost(root: string): Promise<void> {
  const videoZip = (index: number): Buffer =>
    buildZip([
      {
        name: 'video.json',
        data: JSON.stringify({ segments: [{}, {}] }),
      },
      {
        name: 'canvas.json',
        data: JSON.stringify({ scenes: [{}, {}, {}] }),
      },
      { name: `media-${index}-a.mp4`, data: syntheticBytes(`popost-${index}-a`) },
      { name: `media-${index}-b.png`, data: syntheticBytes(`popost-${index}-b`, 'png') },
    ])
  await writeBytes(root, 'popost/archive-01.zip', videoZip(1))
  await writeBytes(root, 'popost/archive-02.zip', videoZip(2))
  const graphicMembers: ZipEntrySpec[] = [
    {
      name: 'social-studio-project.json',
      data: JSON.stringify({ pages: [{}, {}], assets: [], reviews: [] }),
    },
    ...Array.from({ length: 8 }, (_, index) => ({
      name: `graphic-${index + 1}.txt`,
      data: `Synthetic graphic ${index + 1}`,
    })),
  ]
  await writeBytes(root, 'popost/archive-03.zip', buildZip(graphicMembers))
  for (let index = 1; index <= 5; index += 1) {
    await writeBytes(
      root,
      `popost-media/popost-${pad(index)}.png`,
      syntheticBytes(`popost-media-${index}`, 'png'),
    )
  }
}

function remakeReview(keyCount: number, flaggedCount: number, noteCount: number): JsonObject {
  const value: JsonObject = {
    flagged: Array.from({ length: flaggedCount }, () => ({})),
    notes: Array.from({ length: noteCount }, () => 'Synthetic note'),
  }
  for (let index = Object.keys(value).length; index < keyCount; index += 1) {
    value[`field${index}`] = index
  }
  return value
}

async function writeRemake(root: string): Promise<void> {
  const mediaCounts = [5, 5, 4, 4]
  const segmentCounts = [2, 2, 3, 3]
  const shotCounts = [2, 2, 3, 3]
  const reviewCounts = [10, 10, 11, 12]
  const flaggedCounts = [1, 0, 1, 0]
  for (let index = 0; index < 4; index += 1) {
    const media = Array.from({ length: mediaCounts[index]! }, (_, mediaIndex) => ({
      name: `media-${index + 1}-${mediaIndex + 1}.mp4`,
      data: syntheticBytes(`remake-${index}-${mediaIndex}`),
    }))
    const otherCount = 8 - media.length
    const entries: ZipEntrySpec[] = [
      {
        name: 'video.json',
        data: JSON.stringify({ segments: Array.from({ length: segmentCounts[index]! }, () => ({})) }),
      },
      {
        name: 'remake-map.json',
        data: JSON.stringify({ shots: Array.from({ length: shotCounts[index]! }, () => ({})) }),
      },
      {
        name: 'remake-review.json',
        data: JSON.stringify(
          remakeReview(reviewCounts[index]!, flaggedCounts[index]!, index % 2 === 0 ? 1 : 2),
        ),
      },
      ...media,
      ...Array.from({ length: otherCount }, (_, otherIndex) => ({
        name: `other-${index + 1}-${otherIndex + 1}.txt`,
        data: `Synthetic other ${otherIndex + 1}`,
      })),
    ]
    await writeBytes(root, `remake/archive-${pad(index + 1)}.zip`, buildZip(entries))
  }
  for (let index = 1; index <= 7; index += 1) {
    await writeBytes(root, `remake-media/remake-${pad(index)}.mp4`, syntheticBytes(`remake-media-${index}`))
  }
}

export async function createOriginalMigrationFixture(root: string): Promise<string> {
  await mkdir(root, { recursive: true, mode: 0o700 })
  await writeIcZips(root)
  await writeIcSqlite(root)
  await writeCyBooks(root)
  await writeCyStudio(root)
  await writeCyJobs(root)
  await writeJmLibraries(root)
  await writeJmTasks(root)
  await writeScriptVideo(root)
  await writePopost(root)
  await writeRemake(root)
  return root
}
