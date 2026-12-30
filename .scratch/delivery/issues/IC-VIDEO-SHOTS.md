# IC-VIDEO-SHOTS · 多镜头分镜编排

**What to build:** 在视频节点编排多个镜头，编辑各镜头提示词与时长，按编排顺序生成。

**Blocked by:** IC-008、IC-NODE-CONFIG

**Status:** done

**验收证据**　evidence/IC-VIDEO-SHOTS.md

**原任务归属**　IC-VIDEO-SHOTS

**增量覆盖**　IC-008、MP-005

**产品追溯**　画布第二批 D1 · [产品决定与原版依据](../canvas-generation-decision.md)

**复用核对**　复用节点参数与视频预检。按渠道映射多镜头字段，不直接透传旧元数据。

**改动边界**　只补本票场景，保留既有操作入口。遵守[共同验收](../canvas-generation-decision.md#共同验收)的分层与授权约束。

## 验收标准

- [x] 增删、拖动排序、保存重开后，逐镜核对顺序、提示词和时长与实际请求一致。
- [x] 超出镜头数量、单镜或总时长限制以及模式互斥时定位错误，保留编辑。服务端拒绝越界请求。
- [x] 附原版依据、当前实测、差异及复跑证据，分列模拟和真实联调结果。

原版依据为 canvas-video-settings-popover.tsx:140–179、184、210。
同源 HTML 增删拖动后保存重开，合成中台实收特写 3 秒、远景 2 秒。React 改排后重开，实收船尾 4 秒、远景 2 秒。
数量、单镜、总时长和时长和不符均在报价前拒绝，超限编辑仍可修正。截图见 .cache/config/shots-{html,react}.png。
仅在显式发布分镜的 video-test 模拟档案验收，未实测供应商。
