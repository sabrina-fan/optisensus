# FRAME-03 · 【CY·Studio】版本探测、精确取帧与附图

**What to build:** 先完成 03 素材就绪，再按 06 做 JPEG 附图和验图。调用 BASE-005 和 MP-003，不另写上传服务、签名和解码器。FRAME-02 的像素条码与全量帧表仅作合成夹具；本票须在真实无条码视频上验证浏览器定位、服务端 FFmpeg 精确取帧、结果回显、COS 上传与用量对账。预置执行单与账本回执。

**Blocked by:** MP-003@取帧

MP-003 取帧检查点已满足，按 `evidence/MP-003.md` 接入。

**Status:** done

**负责人**　Claude Code 主线程（Optisensus 工作树 `work/frame-03`）

**验收证据**　evidence/FRAME-03.md

**复用核对**　复用 BASE-005/SH-002 素材上传与版本绑定（命名空间、项目、上传票据、分片续签、完成登记、引用与持有）、MP-003 探测与精确取帧契约及媒体网关（真实时基、显示旋转、按真实 PTS 选帧、输出对象写回）、FRAME-04 取帧任务单/恢复/事件/用量预留结算链路，以及既有工作台权限、会话鉴权、项目数据库与临时 PostgreSQL/模拟中台测试基座；浏览器复用 FRAME-02 的定位与播放器观察约定。本次差异为新增 Studio 源就绪核对（版本直接核对象、上传恢复、重开续传、重复完成只登记一次、同名异内容建新版本）、服务端按真实 PTS 精确取帧与 JPEG 输出验图登记、附图上限/重排/标记校验、COS 输出上传与用量对账、预览链接 Range/过期刷新/撤销及历史原单重新鉴权读取，以及工作台 Studio 页面与 API/Web/Browser 定向测试和合成样片模拟夹具；未新增通用上传、签名、解码器或模型调用实现。

**写入文件**　Optisensus/apps/api/package.json、Optisensus/apps/api/src/app.module.ts、Optisensus/apps/api/src/main.ts、Optisensus/apps/api/src/frame-*.ts、Optisensus/apps/api/src/task-execution.ts、Optisensus/apps/api/src/task-media.gateway.ts、Optisensus/apps/api/src/task-policy.ts、Optisensus/apps/api/src/task-request-types.ts、Optisensus/apps/api/src/task-service-shared.ts、Optisensus/apps/api/test/frame-studio-*.mts、Optisensus/apps/api/test/support/frame-studio-*.mts、Optisensus/apps/web/package.json、Optisensus/apps/web/lib/frame-jobs-proxy.ts、Optisensus/apps/web/lib/frame-jobs-route.ts、Optisensus/apps/web/lib/frame-studio-*.ts、Optisensus/apps/web/app/workbench/[workbench]/projects/[projectId]/frame-jobs/、Optisensus/apps/web/test/frame-jobs-route.test.mts、Optisensus/apps/web/test/frame-studio-*.mts、Optisensus/apps/web/test/support/frame-jobs-route-*.mts、Optisensus/apps/web/test/support/frame-studio-*.mts、Optisensus/apps/web/test/support/route-upstream.mts、Optisensus/.scratch/delivery/issues/FRAME-03.md、Optisensus/.scratch/delivery/evidence/FRAME-03.md、Optisensus/.scratch/delivery/evidence/frame-03/

**原任务归属**　CY-007/03、CY-007/06

**执行范围**　业务仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [x] [CY-007/03](../../cy-007-frame/issues/03-source-readiness.md)　CY 用户能看见当前样片、预览、成片或输出视频是否就绪。Optisensus 的 SH-002 绑定版本，tc-agent-runtime 的 MP-001～003 确认授权、持有与探测。逐条核对链接内原验收标准。
- [x] [CY-007/06](../../cy-007-frame/issues/06-frame-attachment.md)　CY 用户获得可移除的定位截图，历史结果可重新鉴权查看。Optisensus 的 SH-002/003 验图登记，tc-agent-runtime 的 MP-002～004 从该播放器版本对应的授权源解码。逐条核对链接内原验收标准。
- [x] 用不含像素条码的真实合成视频逐帧核对所选时间与输出帧；浏览器定位无法确定、服务端无法证明实际 PTS 或映射存在空隙时提示用户，不吸附、不取整猜帧。
