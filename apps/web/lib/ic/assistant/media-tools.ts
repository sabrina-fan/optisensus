export const mediaTools = [
  {
    name: 'generate_image',
    label: '生成图片',
    effect: '按原文和来源顺序创建图片节点。',
    purpose: 'media.generate',
    generation: 'image',
  },
  {
    name: 'edit_image',
    label: '编辑图片',
    effect: '按来源顺序编辑图片，保留原图。',
    purpose: 'media.generate',
    generation: 'image',
  },
  {
    name: 'generate_video',
    label: '生成视频',
    effect: '整段提示词生成一份视频。',
    purpose: 'video.generate',
    generation: 'video',
  },
  {
    name: 'generate_audio',
    label: '合成配音',
    effect: '按指定音色朗读正文，演绎说明单独传递。',
    purpose: 'speech.synthesize',
    generation: 'audio',
  },
  {
    name: 'analyze_video',
    label: '视频画面问答',
    effect: '按时间码抽帧，仅把去重后的画面提交到所选视觉模型，不修改画布。',
    purpose: 'text.generate',
  },
  {
    name: 'hypit_transcribe_video',
    label: '视频逐词转写',
    effect: '将授权视频交给所选语音模型，返回文字和时间戳。',
    purpose: 'speech.transcribe',
  },
  {
    name: 'popost_capture_depth',
    label: '捕获视频深度',
    effect: '生成深度视频和运动轨迹，并直接写回当前画布。',
    purpose: 'vision.depth',
  },
  {
    name: 'hypit_media_inspect',
    label: '查看视频信息与切点',
    effect: '在沙箱读取视频参数或检测画面切换，不修改画布。',
  },
  {
    name: 'hypit_media_cut',
    label: '剪取视频片段',
    effect: '按音视频最早起点剪取 MP4，结束时刻不包含在片段内。',
  },
  {
    name: 'hypit_media_tiles',
    label: '生成视频宫格',
    effect: '从首个视频画面起计时，按顺序取帧并分页生成 JPEG。',
  },
  {
    name: 'hypit_build_svml',
    label: '校验 SVML 工程',
    effect: '只检查声明式文件和绑定的图片，不运行脚本或渲染。',
  },
  {
    name: 'popost_analyze_reference',
    label: '分析参考片',
    effect: '导入项目素材并建立分析计划，保留镜头、运镜和音轨信息。',
  },
  {
    name: 'popost_remake',
    label: '逐镜复刻草案',
    effect: '更新所选分析计划的分镜草案。仍需逐镜复核，不自动导出。',
  },
  {
    name: 'popost_render',
    label: '渲染视频或图文',
    effect: '创建项目工程并渲染，不合成新配音。工程节点另行确认后加入画布。',
  },
  { name: 'popost_get_project', label: '回读工程', effect: '读取已绑定的工程节点和分镜、声音及素材状态。' },
]
export const mediaTool = (name: string) => mediaTools.find((t) => t.name === name)
export const mediaGrant = (names: readonly string[]) => names.some((name) => !!mediaTool(name))

export const hypitPermission = (name: string) => name === 'hypit_media_cut' || name === 'hypit_media_tiles'
