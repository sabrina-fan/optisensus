# BASE-005 · 对象授权、素材版本与引用保护

**What to build:** 业务仓维护素材映射与重关联。中台独占对象、授权和持有记录。先验模拟，真实存储由 ENG-ENV 核对。代理归 SH-002-P，工作台只管选择和用途。

**Blocked by:** BASE-004

**Status:** done

**负责人**　Claude Code DeepSeek V4.1 Flash（主线程 `t4r` 派发）

**验收证据**　evidence/BASE-005.md

**复用核对**　已核对 BASE-004 的成员、工作台开通、不透明 `ownerNamespace`、SH-001 的项目身份隔离，以及 tc-agent-runtime 现有平台 API、数据库迁移和测试结构；本票只补对象授权、不可变素材版本、引用持有与模拟 COS 链路。

**写入文件**　Optisensus/apps/api、Optisensus/infrastructure/database、tc-agent-runtime/platform/api、tc-agent-runtime/platform/database、tc-agent-runtime/platform/contracts

**原任务归属**　BASE-005、MP-002、SH-002

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**MP-002 总要求**　中台范围为「腾讯云 COS 直传、版本管理、`asset_ref_holds` 引用登记、短时 `ReadGrant`/`WriteGrant` 签发」。业务仓范围为「素材分类、展示、用途和业务删除规则」。必验。

**SH-002 原验收范围**　沿用 COS 直传、签名授权、转码、预览与 `asset_ref_holds` 引用保护。原版分台管理的验收证据保留。后续按[两库决定](../asset-library-decision.md)和[目录兼容迁移](SH-LIB-FOUNDATION.md)统一目录。文件去重不扩大可见范围，本票不替代增量验收。

## 验收标准

- [x] [BASE-005](../../foundation/issues/05-assets.md)　在本机文件系统模拟 COS，验证同名换片、授权和引用保护。逐条核对链接内原验收标准。
- [x] **MP-002**　同一契约支持模拟和限定测试桶，本票先用模拟桶，完成分片续传、Range 和版本读回。
- [x] 并发清理遇到复制未登记、替换失败或离线补登均不能误删，核对宽限期。
- [x] **SH-002**　选择文件上传、按摘要和版本重新关联，重复内容可复用存储但条目独立。
- [x] 同名异内容、离线文件和未授权候选不能自动替换旧引用。
