# CY-REVISION-LOOK · CY 改片配色、字幕、动效和插画调整

**What to build:** 沿用 CY-007 版本化改片，在适用的样片或成片上通过受控配方调整配色、字幕大小、已有动效速度，或单独隐藏指定插画。用户确认前能检查改片范围，确认后可恢复旧版。

**Blocked by:** CY-007

**Status:** done

**验收证据**　evidence/CY-REVISION-LOOK.md

**原任务归属**　CY-REVISION-LOOK

**增量覆盖**　CY-007

**反查依据**　CY-R0179。只读对照 references/CY-Studio/app/revision.py 第 35–44、59、89–119 行及 engine.py 第 951–990 行。前者限定阶段和目标，后者将改动应用到画面。禁止运行或复制原版。

**首败**　业务 e7cec629f 的 apps/api/src/edit-revision/patches.ts 只接受 set_title、set_timeline 和 replace_asset。以合法摘要和单操作调用 parseRecipePatchOutput，set_title 成功。分别以 set_palette、set_captions、set_motion、hide_illustration 表示四类意图，均返回 EDIT_REVISION_SHELL_FORBIDDEN。操作名仅是探针。另有布局选择与工程分层替换，均未覆盖在既有改片版本上应用这些指令。

**复用与边界**　复用批注、授权、改片补丁、预览、审批、渲染和版本历史。优先用现有受控能力，先从正式入口复现实证。不能把任意命令、脚本或外部路径加入白名单。保留原三类操作和旧稿。不重做 CY-LAYER-REPLACE、CY-PREVIEW-NAV、CY-REMOTION。若需中台或共享契约变更，先由主线程协调。独立于 32 张增量票跟踪。

## 验收标准

- [x] 用有字幕、动效与独立插画的合成项目从改片入口核验样片全段暖白、冷白、深色以及字幕放大和缩小。成片阶段不执行配色，缺字幕时明确提示，保留原稿。
- [x] 全部或标记时刻的唯一已有动效可加速或减速，原声、总时长与视频播放速度不变。多目标或缺目标请求澄清，不猜测。
- [x] 隐藏插画只作用于经授权的指定目标，保留底图与其他图层，不删除素材。混入其他操作、伪造槽位、错版本、撤权和跨项目均安全拒绝。
- [x] 核对改片前后解码帧、时间码与音轨、预览和导出、刷新重开、撤销及旧版追溯。双击、丢回执和并发重放不重复生成、写修订或计费。
- [x] 按[增量签收清单](../increment-acceptance.md)提交接口和实页证据、首败与复跑、权限负例、兼容回归、架构及适用门禁。只用隔离合成数据和模拟模型，不发付费请求。

## 交付记录

**版本与范围**　t1gc 在 work/parity-revision 从 5e82310dc9343870f90b830384bbd608cab4f864 实现，提交 649fb5ce69949538cc3d8b77195e826c15f2bed0。沿用 CY-007 审批和历史，新增受控外观补丁、工程快照授权与固定卡片渲染。未改中台、数据库或 Remotion。

**首败与复跑**　四种操作被拒，配色在快照派生时丢失。独立 HTML 初次提交误读返回值，正式页找不到暖白按钮。修后同账号先验 [HTML](../evidence/cy-revision-look/html.png)，再验 [React](../evidence/cy-revision-look/react.png)。缺字幕提示后仍为 R1，暖白方案确认后刷新为 R2，撤销产生 R3。

**入口与接口**　/cy-revision-look.html 与 /workbench/cy/projects/{projectId}/revisions 共用 business-api/cy 的 editRevision 和 editRevisionRetry。沿用 /edits/{editId} 下 GET /revisions、POST /patches/generate、POST /patches/{patchId}/apply 和 POST /revisions/undo。POST /animations/snapshots 只接受可选 look.editorRevision 作为工程选择，服务端重建素材绑定。

**权限与副作用**　成片配色 422，旧工程版本 404。授权隐藏后导出摘要变化，重复应用 409 且仍为 R2。另一流程撤权后应用 409，仍为 R1，重新渲染和建快照均为 404。双击并丢回执后复用原键，并发字幕请求返回同一补丁，旧版 HTTP 回放未增加模拟模型提交次数。

**媒体与回归**　320×180、10 fps 合成片在 0.4 秒解码对比，三种配色、两档字号、加减速和隐藏插画均改变画面。各输出保持 10 帧、1 秒，解码音频逐字节一致。另验 20 帧工程预览与导出摘要一致。定向 42/42、HTTP 12/12、新旧浏览器各 1/1 通过。见[实测日志](../evidence/cy-revision-look/results.txt)。

**门禁与边界**　doctor、build:business、pnpm test、typecheck、architecture、migration:gate CY-007 与提交钩子通过。架构新增提醒从 18 降至 0。仅用合成素材和模拟模型，浏览器拦截外联。原版只读，未回放、未发付费请求、未核真实账单。affected --plan 指向全量，组合 verify 由 t1fx 验收。
