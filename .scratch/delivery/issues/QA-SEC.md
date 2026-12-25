# QA-SEC · 【平台新增】安全与审计

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** ENG-EVAL、QA-APP、QA-RUNTIME@核心

**Status:** done

**负责人**　Claude Code DeepSeek V4.1 Flash（qa-sec 工作树）

**验收证据**　evidence/QA-SEC.md

**复用核对**　已核对 `AGENTS.md`、`docs/Optisensus.md` 第 13、16～18 章、`ENG-EVAL`、`QA-APP`、`QA-RUNTIME@核心`、`ENG-ENV` 本地 COS 边界与 `BASE-003`/`BASE-004` 身份与重置证据；复用同版评测导出、跨应用与工作台隔离、离线 Chromium、跨仓本地模拟联调与平台服务鉴权/存储授权测试。仅在未覆盖处补 3 个最小测试（日志脱敏直接单测、浏览器源码边界扫描、素材库与深度视频 BFF 跨源/路径/响应头边界）；未修改 `references/`、共享 `docs/`、其他 QA 票、`tc-agent-runtime` 或生产配置。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-SEC.md、Optisensus/.scratch/delivery/evidence/QA-SEC.md、Optisensus/apps/api/test/qa-sec-log-redaction.test.mts、Optisensus/apps/web/test/qa-sec-browser-boundary.test.mts、Optisensus/apps/web/test/qa-sec-proxy-boundary.test.mts

**原任务归属**　QA-SEC

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [x] **QA-SEC**　检查服务身份、权限、密钥、归档、脱敏日志、队列和扩展边界，核对受限操作的拒绝记录。
- [x] 浏览器无服务密钥，评测出口仅获准批次，跨仓导入、沙箱越界和越权副作用均阻断。
- [x] 验证账号首次改密、审核重置、链接一次性与过期。逐项检查短时 JWT、COS 签名、CORS、对象归属、保留期和导出包。

## 验收收口

- **身份与账号**　EdDSA 短时 JWT（1～300 秒、默认 30 秒）声明与 scope/密钥分离、平台服务身份与资源鉴权通过；首次改密、管理员审核重置、一次性与过期链接、旧密码/旧会话失效及 HTTPS `__Secure-` Cookie 实测通过。
- **边界与阻断**　浏览器源码与构建产物无服务密钥/平台直连标记；素材库与深度视频 BFF 跨源、错误方法、非法路径均拒绝且零上游调用、不泄露 CORS/Set-Cookie；评测默认关闭零出站且仅获准批次脱敏导出；跨仓导入、沙箱越界、归档/导出包恶意输入与越权副作用均阻断且无写入。
- **存储、日志与保留**　COS 授权签名与清理在平台单元测试及本地 COS 模拟器通过（非真实 COS）；日志脱敏、队列容器隔离、扩展命名空间/版本/权限边界、`access.decision` 拒绝记录、对象归属与 60 天保留期/持有释放均有实跑证据。
- **边界与缺口**　未执行真实 COS、真实 Langfuse/OTLP、真实模型或付费任务；仅本地模拟、离线与临时容器证据，不将模拟写成真实联调。既有测试期望漂移（`delivery-route.test.mts` 的 `Allow` 未同步 `PATCH`，非安全绕过）已在本票合入主分支时同步并复跑通过；完整命令、结果与复现见 [验收证据](../evidence/QA-SEC.md)。
