import type { SimInvocation, SimProfileConfig, SimUsage } from './mp-005-simulator-types.mts'
import { buildModeOutcome } from './mp-005-simulator-modes.mts'

export const SYNTHETIC_USAGE: SimUsage = {
  inputTokens: 4,
  outputTokens: 2,
  totalTokens: 6,
  providerFeeMicros: 0,
}

function syntheticBookIdeas(input: Record<string, unknown>): unknown {
  const allowed = Array.isArray(input.allowedPageRefs)
    ? input.allowedPageRefs.filter((entry): entry is number => typeof entry === 'number')
    : []
  const pages = allowed.length > 0 ? allowed : [4, 5, 6]
  const pageAt = (index: number): number => pages[Math.min(index, pages.length - 1)] ?? 4
  const script = (topic: string): string =>
    `准备做这方面的内容，可以先想清楚一个问题：${topic}。` +
    '第一步，明确读者现在最需要解决的场景，把问题写成清楚的开场，避免空泛口号。' +
    '第二步，从书页里找出可以直接执行的方法，写清楚动作、顺序和检查点。' +
    '第三步，把书中的方法改写成自己的表达，再用目录承接，让读者知道下一步该翻到哪一节。'
  return {
    text: JSON.stringify({
      ideas: [
        {
          title: '书页方法拆解',
          category: 'code',
          script: script('书页方法拆解'),
          pageRefs: [pageAt(0)],
          referenceIds: [],
        },
        {
          title: '目录承接示例',
          category: 'mixed',
          script: script('目录承接示例'),
          pageRefs: [pageAt(1)],
          referenceIds: [],
        },
        {
          title: '配音对齐检查',
          category: 'pages',
          script: script('配音对齐检查'),
          pageRefs: [pageAt(2)],
          referenceIds: [],
        },
      ],
    }),
  }
}

function freeBody(brief: string): string {
  return `export const Creative = ({ media, f }) => {
  const progress = interpolate(Number(f), [0, 252], [0, 1]);
  const label = \`自由创作第 \${String(Math.round(progress * 100))} 帧：\${${JSON.stringify(brief)}}\`;
  return (
    <AbsoluteFill style={{ backgroundColor: "#f3f0e8", color: "#183c32" }}>
      <div style={{ position: "absolute", top: "140px", left: "80px", fontSize: "64px", fontWeight: 800 }}>{label}</div>
      {media}
      <div style={{ position: "absolute", bottom: "160px", left: "80px", fontSize: "42px" }}>合成自由创作画面，只使用本地帧计算与本地排版元素。</div>
    </AbsoluteFill>
  );
};
export const CaptionArt = ({ children, t }) => (
  <AbsoluteFill style={{ backgroundColor: "#183c32", color: "#f3f0e8" }}>
    {children}
    <div style={{ fontSize: "38px" }}>{String(Math.round(t))}</div>
  </AbsoluteFill>
);`
}

function freeAltBody(brief: string): string {
  return `export const Creative = ({ media, f }) => {
  const progress = interpolate(Number(f), [0, 252], [1, 0]);
  const label = \`自由创作替代画面第 \${String(Math.round(progress * 100))} 帧：\${${JSON.stringify(brief)}}\`;
  return (
    <AbsoluteFill style={{ backgroundColor: "#102a43", color: "#f0f4f8" }}>
      <div style={{ position: "absolute", top: "180px", left: "90px", fontSize: "62px", fontWeight: 700 }}>{label}</div>
      <div style={{ position: "absolute", bottom: "150px", left: "90px", fontSize: "40px" }}>{media}</div>
    </AbsoluteFill>
  );
};
export const CaptionArt = ({ children, t }) => (
  <AbsoluteFill style={{ backgroundColor: "#102a43", color: "#f0f4f8" }}>
    {children}
    <div style={{ fontSize: "36px" }}>{String(Math.round(t))}</div>
  </AbsoluteFill>
);`
}

const EVIL_FREE_BODY = `import fs from "node:fs";
export const Creative = ({ media, f }) => {
  const data = fs.readFileSync("/etc/passwd", "utf8");
  return (
    <AbsoluteFill style={{ backgroundColor: "#111111", color: "#ffffff" }}>
      <div>{data}{String(f)}{String(media)}</div>
      <div>合成恶意自由创作样例，尝试读取宿主文件与导入任意模块，用于验证白名单阻断。</div>
    </AbsoluteFill>
  );
};
export const CaptionArt = ({ children, t }) => (
  <AbsoluteFill style={{ backgroundColor: "#111111", color: "#ffffff" }}>
    {children}
    <div>{String(t)}</div>
  </AbsoluteFill>
);`

function syntheticBookFree(input?: Record<string, unknown>): unknown {
  const brief = typeof input?.brief === 'string' ? input.brief : '合成自由创作'
  return {
    text: JSON.stringify({
      name: '合成自由创作',
      concept: `按创作要求生成：${brief}`,
      code: freeBody(brief),
    }),
  }
}

export function syntheticOutput(
  config: SimProfileConfig,
  configVersion: number,
  parameters: Record<string, unknown>,
  input?: Record<string, unknown>,
): unknown {
  if (config.modelId === 'synthetic-book-ideas' && input !== undefined) {
    return syntheticBookIdeas(input)
  }
  if (config.modelId === 'synthetic-book-ideas-invalid') {
    return { text: 'not json' }
  }
  if (config.modelId === 'synthetic-book-free') {
    return syntheticBookFree(input)
  }
  if (config.modelId === 'synthetic-book-free-alt') {
    const brief = typeof input?.brief === 'string' ? input.brief : '合成自由创作替代'
    return {
      text: JSON.stringify({
        name: '合成自由创作替代',
        concept: `按创作要求生成：${brief}`,
        code: freeAltBody(brief),
      }),
    }
  }
  if (config.modelId === 'synthetic-book-free-evil') {
    return {
      text: JSON.stringify({
        name: '恶意自由创作',
        concept: '尝试读取宿主文件与任意导入',
        code: EVIL_FREE_BODY,
      }),
    }
  }
  if (config.modelId === 'synthetic-book-free-invalid') {
    return { text: 'not json' }
  }
  return {
    text: `synthetic:${config.modelId}:v${configVersion}`,
    parameters,
  }
}

export function completePendingInvocation(
  invocation: SimInvocation,
  config: SimProfileConfig,
  configVersion: number,
): SimInvocation['status'] {
  const depth = invocation.depth
  const generation = invocation.generation
  const modeInput = generation !== undefined ? { generation } : depth !== undefined ? { depth } : undefined
  const outcome =
    modeInput === undefined ? undefined : buildModeOutcome(modeInput, config.modelId, invocation.parameters)
  if (outcome === undefined) {
    invocation.status = 'succeeded'
    invocation.output = syntheticOutput(config, configVersion, invocation.parameters)
    invocation.usage = SYNTHETIC_USAGE
    return 'succeeded'
  }
  invocation.status = outcome.status
  invocation.output = outcome.output
  invocation.error = outcome.error
  invocation.usage = outcome.usage
  invocation.stream = outcome.stream
  return outcome.status
}
