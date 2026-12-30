# CY-LAYER-REPLACE · 工程剪辑分层替换与还原

版本　Optisensus 候选 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64`；实现提交 `536a995ef`、`a0cbb6706`，无新增迁移编号，沿用 CY-001/CY-003 的工程修订模型与渲染契约。未推送、未部署、未操作生产或付费服务。

复跑　`pnpm verify full`（483 项、迁移 22 项、浏览器 4 项）、`pnpm test:behavior`（74 项、816 条）、`pnpm formal`、`pnpm migration:gate CY-001`、`pnpm migration:gate CY-003`、`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/web/test/cy-001-editor-browser.test.mts`（2/2）；另保留 `cy-001-b`、`business-fields-cy-source-media` 回归结果。

结果　受控图层目录、三层同帧替换、焦点层级、非零入点/循环/末帧停留、单层还原、旧快照回读和原音轨保留均通过；HTTP、ZIP 工程包与 FFmpeg 解码实证一致。两项既有迁移门禁 CY-001/CY-003 均通过，全局 71/78 一致并保留 3 项未授权回放、4 项待定。

## 范围与实现

- `apps/api/src/editor/layers.ts` 与相关 HTTP/预览/渲染计划为当前工程生成稳定 `nodeId`、`instance`、元素时段和受控布局；不接受任意 DOM/CSS/脚本。
- 替换按节点和实例定位，多个图层可同帧叠加，单层还原不抹掉其他层；旧 `video-main/main` 和省略身份字段请求继续按默认层处理。
- 视频替换保留非零入点、源帧数、循环/末帧停留、焦点和原音轨；未知层、错项目、错版本、撤权、过期修订和乱序回执拒绝且不产生部分保存或错误派单。
- 工程包与历史快照保留全部层信息，旧快照只改插画时保留整条底片；无法授权的层明确报错，不静默丢弃。

## 首次失败与修复

- [首次状态接口失败](CY-LAYER-REPLACE/verification.txt)：公开状态未返回受控图层目录，`editor-layer-http.test.mts` 断言 `undefined === true`；补齐响应后三层同帧与历史旧稿均通过。
- 后续解码验证同帧蓝/红/绿三层、删除插画后恢复底片、非零入点和 440 Hz 音轨保持；仅能把未知层回读为 200 的旧行为被阻断。
- 正式页覆盖只读成员、键盘焦点、图层面板、390/820/1440 双主题；[保存页 1440 浅色](CY-LAYER-REPLACE/saved-1440-light.png)、[保存页 1440 深色](CY-LAYER-REPLACE/saved-1440-dark.png)、[390 浅色](CY-LAYER-REPLACE/saved-390-light.png)、[820 浅色](CY-LAYER-REPLACE/saved-820-light.png)、[还原后](CY-LAYER-REPLACE/restored.png)、[只读](CY-LAYER-REPLACE/viewer.png)。

## 证据与边界

- [验证日志与命令](CY-LAYER-REPLACE/verification.txt)、[独占文件清单](CY-LAYER-REPLACE/files.txt)；本轮严格迁移门禁见 `.cache/final-integrate/gates.log`，完整验证见 `.cache/verify/bf59ff22ef694d58af6a281d0c1a15d0/run.log`。
- 仅用离线合成视频/FFmpeg/ZIP、临时 PostgreSQL 与 Chromium 验证；未验证真实生产渲染、跨浏览器或付费任务。
- Remotion 自动渲染与许可登记仍是未完成事项，不随本票签收；`CY-LAYER-REPLACE` 没有单独迁移编号，签收依据是既有 CY-001/CY-003 模型、两项严格门禁和完整回归。
