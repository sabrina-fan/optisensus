# CY-REVISION-CHAT-AUDIT 连续改片

t192 交原 CY 审计负责人 t1fn（父线程 t1cy）只读复核。接单 2a9ce232e，初查 9bb6fab5d，主线程组合复跑 63c8fd45b。待产品确认，未改产品。

## 版本、上下文与审批

原版 CY-R0082、CY-R0179 对照 references/CY-Studio/app 下 web/task-codex.js 第 375–382 行、server.py 第 1000–1082 行和 task_codex.py。原版能查看对话记录和提交修改要求。本次仅读取原版源码，未验证原模型实际使用了多少历史消息。

正式改片页的 RevisionPatchPanel 和 RevisionPatchSections 展示本轮说明与差异。apps/web/lib/business-api/cy.ts 导出的 cy.editRevision 负责 generateRevisionPatch、applyRevisionPatch、rejectRevisionPatch、undoRevision。后端 edit-revision-http.service.ts 使用最新修订，edit-revision-model.service.ts 构建输入，edit-revision-patch-helpers.ts 校验基础版本和审批阶段。

| 场景 | 实际结果 |
|---|---|
| 字幕放大后再改配色 | 合成领域探针第一轮 captions=larger，第二轮仅变更 palette=cream，字幕保留。当前配方状态可连续使用 |
| 在实际审批阶段继续改色 | 应用修订后返回 screenshots。此时直接改色被 EDIT_REVISION_PATCH_INVALID 拒绝。进入 sample 后可改色并保留字幕。final 阶段不接受这项改色 |
| 回读上下文 | 请求带当前配方、修订、模板及所选附件，未见携带前几轮自然语言原文。仅靠“照上次说的”无法保证找回未写进配方的要求 |
| 取消和冲突 | 未应用方案可填写原因驳回。旧请求和版本冲突被拒，不能覆盖新稿。没有新增停止生成操作 |
| 版本恢复 | 正式页验证附图草稿重开、差异预览、确认 R2、冲突选版、替换 R3、撤销后生成 R4 并重开。旧版本保留。撤权不应继续应用，未单独补跑改片生成中撤权的全过程 |

[预览差异](cy-review/04-patch-preview-diff.png)与[撤销重开](cy-review/08-undo-r4-reopened.png)来自合成正式页。字幕和配色组合为领域探针，不宣称真实模型或正式页逐字完成同一对话。[复跑方式与边界](QA-TRACKING-1230.md)。

## 提请决定

是否让后续修改引用历史文字要求，以及是否允许在重新审批前继续积累多轮修改。现有版本确认和审批约束有独立用途，不据此认定为越权或丢稿。不恢复本地 Codex，不启动实施。
