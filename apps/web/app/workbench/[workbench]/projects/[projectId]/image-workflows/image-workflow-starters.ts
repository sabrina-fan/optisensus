import type { WorkflowDesign } from '../../../../../../lib/image-workflow-client.ts'

// InfiniteCanvas 创作工作流的两份产品文案。保存时只生成工作台模板快照。
const schema = 'optisensus.image-workflow/v1'
const variable = (key: string, label: string, type = 'text') => ({ key, label, type, required: true })
export const starters: WorkflowDesign[] = [
  {
    name: '电商海报生成',
    snapshot: {
      schema,
      category: '电商海报',
      description: '固定海报构图、商业摄影质感和营销文案结构，只替换产品与卖点。',
      variables: [
        variable('product_name', '产品名称'),
        variable('selling_points', '核心卖点', 'textarea'),
        variable('campaign', '活动信息'),
      ],
      promptTemplate:
        '为 {{product_name}} 生成一张高端电商海报。\n核心卖点：{{selling_points}}\n活动信息：{{campaign}}\n要求：主体清晰、构图高级、商品有强烈质感，画面适合社交媒体和电商首图。',
    },
  },
  {
    name: '小红书文章配图组',
    snapshot: {
      schema,
      category: '多图创作',
      description: '根据文章主题和内容生成多张风格统一的封面、步骤、要点和总结配图。',
      variables: [
        variable('article_topic', '文章主题'),
        variable('article_content', '文章内容', 'textarea'),
        variable('visual_style', '视觉风格'),
      ],
      targetCount: 6,
      seriesInstruction:
        '拆成封面图、问题/痛点图、核心步骤图、细节说明图、对比/案例图和总结图；每张图都需要独立完整的图片提示词。',
      promptTemplate:
        '为小红书/公众号文章《{{article_topic}}》生成系列配图。\n文章内容：{{article_content}}\n视觉风格：{{visual_style}}\n要求：画面适合移动端阅读，主题连贯，每张图表达一个清晰信息点。',
    },
  },
]
