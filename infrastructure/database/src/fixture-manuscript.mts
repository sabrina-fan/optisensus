type Row = Record<string, unknown>

type ManuscriptSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'

function manuscriptSnapshot(): Row {
  const source = {
    format: 'txt',
    fileName: 'fixture.txt',
    byteSize: 12,
    parsedBy: 'browser',
    digest: '9'.repeat(64),
    charCount: 4,
    text: '合成原稿',
    paragraphs: ['合成原稿'],
  }
  return {
    formatVersion: 1,
    source,
    timeline: { fps: 30, frameCount: 90, durationSeconds: 3 },
    alignment: { mode: 'transcribed', similarity: 0, corrections: [] },
    recognizedCues: [{ id: 'cue_1', fromFrame: 0, toFrame: 30, text: '合成字幕' }],
    cues: [
      {
        id: 'cue_1',
        fromFrame: 0,
        toFrame: 30,
        heardText: '合成字幕',
        autoText: '合成字幕',
        text: '合成字幕',
        corrected: false,
        edited: false,
      },
    ],
    punctuation: { issues: [], clean: true },
    insertions: [],
  }
}

function manuscriptSummary(snapshot: Row, userId: string): Row {
  const source = snapshot.source as Row
  return {
    revision: 0,
    kind: 'initial',
    description: '初版原稿 · 转写保留 · 插图 0 张',
    createdAt: CREATED_AT,
    createdByUserId: userId,
    timeline: snapshot.timeline,
    source: {
      format: source.format,
      fileName: source.fileName,
      byteSize: source.byteSize,
      parsedBy: source.parsedBy,
      digest: source.digest,
      charCount: source.charCount,
      paragraphCount: 1,
    },
    mode: 'transcribed',
    similarity: 0,
    cueCount: 1,
    correctedCount: 0,
    editedCount: 0,
    punctuationIssueCount: 0,
    insertionCount: 0,
    planSegments: [{ kind: 'source', fromFrame: 0, toFrame: 90, startSeconds: 0, endSeconds: 3 }],
  }
}

function manuscriptRevisionRow(seed: ManuscriptSeed): Row {
  const userId = `user-${seed.label}`
  const snapshot = manuscriptSnapshot()
  return {
    id: `project-manuscript-${seed.label}-cy-0`,
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
    revision: 0,
    snapshotJson: snapshot,
    summaryJson: manuscriptSummary(snapshot, userId),
    createdByUserId: userId,
    createdAt: CREATED_AT,
  }
}

export function manuscriptFixtureRows(seed: ManuscriptSeed): {
  projectManuscriptRevisions: Row[]
} {
  return { projectManuscriptRevisions: [manuscriptRevisionRow(seed)] }
}
