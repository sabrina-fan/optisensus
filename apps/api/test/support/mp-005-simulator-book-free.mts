import { isRecord } from './mp-005-simulator-shared.mts'
import { parseJsonText } from './mp-005-simulator-schema.mts'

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

function artwork(modelId: string, brief: string) {
  switch (modelId) {
    case 'synthetic-book-free':
      return { name: '合成自由创作', concept: '按创作要求生成：' + brief, code: freeBody(brief) }
    case 'synthetic-book-free-alt':
      return { name: '合成自由创作替代', concept: '按创作要求生成：' + brief, code: freeAltBody(brief) }
    case 'synthetic-book-free-evil':
      return { name: '恶意自由创作', concept: '尝试读取宿主文件与任意导入', code: EVIL_FREE_BODY }
    case 'synthetic-book-free-invalid':
      // A syntactically valid reply can still fail the workbench preflight.
      return { name: '缺少作品', concept: '无可用代码', code: '' }
    default:
      return undefined
  }
}

function directions(input?: Record<string, unknown>) {
  const user: unknown = Array.isArray(input?.messages) ? input.messages[1] : undefined
  const content = isRecord(user) && typeof user.content === 'string' ? user.content : ''
  const payload = content.split('以下 JSON 为数据：\n')[1]?.split('\n上次创作未通过本机检查')[0]
  return parseJsonText(payload ?? '')
}

function safeSceneCount(count: unknown): count is number {
  return typeof count === 'number' && Number.isSafeInteger(count) && count > 0 && count <= 10000
}

// The HTTP provider and the MP-005 simulator both receive the unmodified request.
export function bookFreeText(modelId: string, input?: Record<string, unknown>): string | undefined {
  if (!modelId.startsWith('synthetic-book-free')) return undefined
  const data = directions(input)
  if (!isRecord(data) || !isRecord(data.排版指导)) return 'not json'
  const { 辅助版式候选 } = data.排版指导
  const count = data.总镜头
  if (!isRecord(辅助版式候选) || !safeSceneCount(count)) return 'not json'
  const base = artwork(modelId, typeof data.创作要求 === 'string' ? data.创作要求 : '合成自由创作')
  if (base === undefined) return undefined
  return JSON.stringify({
    ...base,
    partner: Object.keys(辅助版式候选)[0],
    heroBreak: 0,
    shots: Array.from({ length: count }, (_, scene) => ({
      scene,
      role: 'page',
      style: 'home',
      caption: 'plain',
      at: 0,
      hold: 0,
    })),
    beats: [{ scene: 0, frame: 6, sound: 'flip', action: '翻书' }],
  })
}
