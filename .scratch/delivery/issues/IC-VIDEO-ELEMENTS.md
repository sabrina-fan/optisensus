# IC-VIDEO-ELEMENTS · 视频元素引用与角色绑定

**What to build:** 按模型能力引用人物、商品、服装、场景等元素，绑定角色并允许解绑。

**Blocked by:** IC-008、IC-NODE-CONFIG

**Status:** done

**验收证据**　evidence/IC-VIDEO-ELEMENTS.md

**原任务归属**　IC-VIDEO-ELEMENTS

**增量覆盖**　IC-003、IC-008、MP-005

**产品追溯**　画布第二批 D2 · [产品决定与原版依据](../canvas-generation-decision.md)

**复用核对**　复用素材授权、节点引用及版本快照。由适配器映射元素身份和角色，限制在当前授权范围内。

**改动边界**　只补本票场景，保留既有操作入口。遵守[共同验收](../canvas-generation-decision.md#共同验收)的分层与授权约束。

## 验收标准

- [x] 添加、改绑、解绑并重开，核对任务输入中的元素、角色和素材版本，历史任务不随改绑变化。
- [x] 数量超限、引用断开、越权、撤权或类别不支持时提示具体元素并阻止提交，不降级为普通参考图。
- [x] 附原版依据、当前实测、差异及复跑证据，分列模拟和真实联调结果。

原版依据为 canvas-video-settings-popover.tsx:140–179、184、210。仅显式授权的 video-test 合成档案参与测试。
同源 HTML 绑定商品，React 改为场景并换素材，保存重开再解绑。两笔调用的角色、摘要、媒体类型与版本独立，原任务不随改绑变化。
越权、撤权、类别不符、断开、超限和角色不符均未新增中台报价或发单。只传授权样片，未发送业务素材 ID。
截图见 .cache/config/elements-{html,react}.png。未联调真实供应商。
