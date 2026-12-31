import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
type ToolDefinition = {
  name: string
  description: string
  parameters: { properties?: Record<string, { description?: string }> }
}

type ToolMap = {
  tool: (name: string) => ToolDefinition
  field: (name: string, key: string) => string
}

async function loadToolMap(): Promise<ToolMap> {
  const [catalog, media, query, dialog] = await Promise.all([
    import(new URL('../dist/canvas-assistant/catalog.js', import.meta.url).href) as Promise<{
      grantedToolDefinitions: (names: string[], selection: boolean) => ToolDefinition[]
    }>,
    import(new URL('../dist/canvas-assistant/media.js', import.meta.url).href) as Promise<{
      mediaDefinitions: ToolDefinition[]
    }>,
    import(new URL('../dist/canvas-assistant/generation-query-tools.js', import.meta.url).href) as Promise<{
      generationQueries: (allowed: string[]) => ToolDefinition[]
    }>,
    import(new URL('../dist/canvas-assistant/dialog-tools.js', import.meta.url).href) as Promise<{
      dialogTools: (allowed: string[]) => ToolDefinition[]
    }>,
  ])
  const refs = (await import(new URL('../dist/canvas-assistant/system-refs.js', import.meta.url).href)) as {
    referenceTools: (
      skills: Parameters<typeof import('../src/canvas-assistant/system-refs.ts').referenceTools>[0],
      grant: { allowedTools: string[] },
    ) => ToolDefinition[]
  }
  const definitions = [
    ...refs.referenceTools(
      [{ id: 'sample', enabled: true, instruction: '参考 a.md', files: [{ path: 'a.md', content: '示例' }] }],
      { allowedTools: ['get_canvas_summary'] },
    ),
    ...catalog.grantedToolDefinitions(toolNames, true),
    ...media.mediaDefinitions,
    ...query.generationQueries(['get_generation_config', 'get_generation_task', 'get_media_task_status']),
    ...dialog.dialogTools(['present_choices', 'set_agent_state']),
  ]
  const byName = new Map(definitions.map((tool) => [tool.name, tool]))
  const tool = (name: string) => {
    const value = byName.get(name)
    assert.ok(value, name)
    return value
  }
  const field = (name: string, key: string) => tool(name).parameters.properties?.[key]?.description ?? ''
  return { tool, field }
}

function assertGraphAndDialogSemantics({ tool }: ToolMap) {
  for (const [name, keys] of Object.entries({
    update_node: ['nodeId', 'title'],
    create_text_node: ['title', 'content', 'sourceNodeIds'],
    create_connection: ['fromNodeId', 'toNodeId'],
    arrange_nodes: ['nodeIds'],
  }))
    assert.deepEqual(Object.keys(tool(name).parameters.properties ?? {}).sort(), keys.sort(), name)
  assert.match(tool('get_canvas_summary').description, /任务|模型/u)
  assert.match(tool('query_canvas_nodes').description, /默认上下文.*没有.*ID/u)
  assert.match(tool('query_canvas_nodes').description, /get_node/u)
  assert.match(tool('get_upstream_nodes').description, /来源|上一步|依赖/u)
  assert.match(tool('get_downstream_nodes').description, /结果|后续|影响/u)
  assert.match(tool('create_primary_script_node').description, /已有正式剧本.*不重建|已有正式剧本.*不得/u)
  assert.match(tool('create_text_node').description, /不得用于.*正式主剧本/u)
  assert.match(tool('create_text_node').description, /create_primary_script_node/u)
  assert.match(tool('create_connection').description, /来源连线/u)
  assert.match(tool('create_connection').description, /自连/u)
  assert.match(tool('present_choices').description, /下一步.*需要.*选择/u)
  assert.match(tool('present_choices').description, /不能批准/u)
  assert.match(tool('set_agent_state').description, /刷新.*恢复/u)
  assert.match(tool('set_agent_state').description, /不授予.*权限/u)
  assert.match(tool('get_generation_config').description, /imageCount.*默认.*上限/u)
  assert.match(tool('get_generation_config').description, /autoGenerateMedia.*false/u)
  for (const name of ['get_generation_task', 'get_media_task_status']) {
    assert.match(tool(name).description, /unknown.*不得.*重试/u)
    assert.match(tool(name).description, /进度|依赖/u)
  }
}

function assertMediaSemantics({ tool, field }: ToolMap) {
  assert.match(
    tool('analyze_video').description,
    /nodeId 和 question.*构图、表情、字幕或动作细节.*detailed: true/u,
  )
  assert.equal(
    createHash('sha256').update(field('generate_video', 'prompt')).digest('hex'),
    'b6f56c6fffa9fa8297042b42591bedbe2e93acc289651561549f4ad7508a9931',
  )
  assert.match(tool('analyze_video').description, /只把视频作为生成参考时无需调用。.*未授权时不要调用/u)
  const video = tool('analyze_video').description
  assert.match(video, /未指定区间.*长片.*四个窗口.*稀疏取帧/u)
  assert.match(video, /显式指定区间.*成对.*普通最多32秒.*精细最多16秒/u)
  assert.match(video, /不得推断未采样.*不得声称.*全片/u)
  assert.doesNotMatch(video, /长片请指定区间/u)
  assert.match(tool('generate_image').description, /总张数|总图数/u)
  assert.match(field('generate_image', 'count'), /总张数|总图数/u)
  assert.match(field('generate_image', 'count'), /1[–-]15/u)
  assert.match(field('generate_image', 'count'), /不得.*拆|不.*自动拆/u)
  assert.match(field('generate_image', 'sourceNodeIds'), /文本.*不占/u)
  assert.match(field('generate_image', 'sourceNodeIds'), /空数组/u)
  assert.match(field('edit_image', 'count'), /确认.*拆|确认.*逐张/u)

  assert.match(field('generate_video', 'prompt'), /内部镜头|各镜头/u)
  assert.match(field('generate_video', 'seconds'), /总时长/u)
  assert.match(field('generate_video', 'seconds'), /不是.*镜头/u)
  assert.match(field('generate_video', 'seconds'), /档案/u)
  assert.match(field('generate_video', 'generateAudio'), /明确要求/u)
  assert.match(field('generate_video', 'generateAudio'), /省略.*默认/u)
  assert.match(field('generate_video', 'model'), /不.*选择|不.*覆盖/u)
  assert.match(field('generate_video', 'sourceNodeIds'), /图片.*视频.*音频/u)

  assert.match(tool('generate_audio').description, /独立音频/u)
  assert.match(tool('generate_audio').description, /只接受.*文本/u)
  assert.match(tool('generate_audio').description, /不支持.*克隆|不支持.*音频参考/u)
  assert.match(field('generate_audio', 'sourceNodeIds'), /文本/u)
  assert.match(field('generate_audio', 'voice'), /档案.*枚举|档案.*默认/u)
  assert.match(field('generate_audio', 'instructions'), /档案.*instructions|档案.*支持/u)
}

// InfiniteCanvas upstream canvas-agent-tools.ts 的工具级说明，按 UTF-8 原文核对。
function assertOriginalDescriptions({ tool }: ToolMap) {
  const expected = {
    update_node: 'c910aa94a2f1ead77eeefbe9748578d4e3d5fb0f26280fbbab0216848bd978cc',
    get_selected_nodes: '21cc65bc256c66c7e88d4388a82eb3cc2152ddeac5c581f54a60dd7769ce744b',
    query_canvas_nodes: '8ae7ad4f9c0aa24cd740191c4e35c8da109a274b5b7bc6964047de11c7d92797',
    get_connected_nodes: 'fc713760ff082edb60376cd30d59eafb44953e7a520a0e11ed968f69fe32fc9f',
    update_text_node: '108eef41ed59ac722d85668d4419b82a466b54233757d04b468a496341d6acc4',
    create_group: 'c2c8ea5d7ad1843266200f49eaa78c712ee02d25aa6f55577e2e59c054bf34b8',
  }
  const actual = Object.fromEntries(
    Object.keys(expected).map((name) => [
      name,
      createHash('sha256').update(tool(name).description, 'utf8').digest('hex'),
    ]),
  )
  assert.deepEqual(actual, expected)
}

export async function assertToolSemantics() {
  const tools = await loadToolMap()
  assertOriginalDescriptions(tools)
  const starts = {
    present_choices: '只在下一步确实需要用户做选择时调用。一次提交一道或多道单选题。',
    set_agent_state: '保存当前创作阶段、已确认方案和正式参考，供刷新后继续。',
    get_generation_task: '读取指定媒体节点的真实生成任务状态。',
    get_media_task_status: '读取图片、视频或音频节点的生成状态。',
    create_primary_script_node: '仅用于新创作流程首次创建正式主剧本或总制作稿，固定使用主剧本节点尺寸。',
    create_text_node: '创建镜头、角色、产品、场景、声音说明和其他普通文本节点；不得用于首次正式主剧本。',
    create_connection: '在两个真实节点之间创建来源连线。',
    delete_connection: '删除指定真实连线。',
    delete_node: '使用画布现有删除链路删除节点及关联连线。',
  }
  for (const [name, original] of Object.entries(starts)) {
    assert.ok(tools.tool(name).description.startsWith(original), name)
  }
  await verifyLock(tools)
  assertGraphAndDialogSemantics(tools)
  assertMediaSemantics(tools)
}

export function invalidLayoutActions(title: { nodeId: string; title: string }) {
  return [
    ['update_node', { ...title, position: { x: 1, y: 2 } }, 'edit'],
    ['update_node', { ...title, width: 250 }, 'edit'],
    ['update_node', { ...title, height: 250 }, 'edit'],
    ['arrange_nodes', { columns: 2 }, 'all'],
  ] as const
}

// 598d2f2a 确认稿与原版核对后的兼容集合。固定附件样例，指纹覆盖说明、参数、必填和限制。
const toolNames = [
  'read_skill_file',
  'analyze_video',
  'present_choices',
  'get_canvas_summary',
  'get_selected_nodes',
  'query_canvas_nodes',
  'get_node',
  'get_upstream_nodes',
  'get_downstream_nodes',
  'get_connected_nodes',
  'get_generation_config',
  'get_generation_task',
  'set_agent_state',
  'create_primary_script_node',
  'create_text_node',
  'update_text_node',
  'update_node',
  'delete_node',
  'create_connection',
  'delete_connection',
  'create_group',
  'arrange_nodes',
  'generate_image',
  'edit_image',
  'generate_video',
  'generate_audio',
  'get_media_task_status',
]
const mediaFields = [
  ['generate_image', 'prompt'],
  ['generate_image', 'sourceNodeIds'],
  ['generate_image', 'count'],
  ['edit_image', 'prompt'],
  ['edit_image', 'sourceNodeIds'],
  ['edit_image', 'count'],
  ['generate_video', 'prompt'],
  ['generate_video', 'sourceNodeIds'],
  ['generate_video', 'seconds'],
  ['generate_video', 'generateAudio'],
  ['generate_video', 'model'],
  ['generate_audio', 'prompt'],
  ['generate_audio', 'sourceNodeIds'],
  ['generate_audio', 'voice'],
  ['generate_audio', 'instructions'],
] as const
function digest(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}
async function verifyLock({ tool }: ToolMap) {
  const fields = mediaFields.map(([name, key]) => [name, key, tool(name).parameters.properties?.[key]])
  const definitions = toolNames.map(tool)
  assert.equal(
    digest(JSON.stringify(definitions)),
    'a5524e2696691c4c488c15c9dca66ad5ab0282d11da3323a11e74c7b01df2e53',
  )
  // 仅回退本次视频说明，核对其他工具和视频参数仍与原确认稿逐字一致。
  const previous = definitions.map((item) =>
    item.name === 'analyze_video'
      ? {
          ...item,
          description: item.description.replace(
            '未指定区间时省略 startMs 和 endMs，长片自动分散到含首尾的四个窗口稀疏取帧，无需用户手拆。仅在用户显式指定区间时传成对的起止毫秒，普通最多32秒，精细最多16秒。按切点和关键帧描述可见动作，不得推断未采样时段，不得声称覆盖全片。动作补查须用户单独允许，最多一次。同版本已授权转写仅作参考，不主动发起转写',
            '起止毫秒须成对，普通最多32秒，精细最多16秒；长片请指定区间',
          ),
        }
      : item,
  )
  assert.equal(
    digest(JSON.stringify(previous)),
    'f7aa05abd2d4bf5eb28d1016e71aeedc0b3a47b071f03328732938144860490d',
  )
  assert.equal(
    digest(JSON.stringify(fields)),
    '73e8c5f31b00bf80d0b19f01eacbfe620a9b296512196244aaf5018639209334',
  )
  for (const [name, hash] of Object.entries({
    core: 'fe7841eedf3094e491480f9600a67630ff42a8449751acb5ee0febe505bb5346',
    workflow: '29eb05b17ca8cff79d949a032f21dd9961462dd731384134e4cd3f12b6427352',
    script: 'e858d398d1e02400869b38495ef58d9815eea90c2ab8f0f4432bfc52b333ff89',
  })) {
    const guide = (await import(
      new URL('../dist/canvas-assistant/guide-' + name + '.js', import.meta.url).href
    )) as Record<string, string>
    assert.equal(digest(guide[name + 'Guide']!), hash, name)
  }
}
