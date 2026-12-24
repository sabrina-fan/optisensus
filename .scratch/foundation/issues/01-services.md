# 01 · BASE-001 · 从网页检查两仓服务

**What to build:** 从 Next.js 页面经 NestJS + Fastify 访问独立中台，能辨认服务中断。

**Blocked by:** 无

**Status:** ready-for-agent

**执行状态**　未开工，待授权。对应 PL-001、MP-001 的取帧前置范围。见[依赖和验收记录](../ticket-plan.md)。

## 两仓交付

- Optisensus 建立页面与业务 API，服务端走 HTTP。浏览器只访问业务入口，业务 API 不加载依赖 Express 的适配器。
- tc-agent-runtime 在 platform/ 下独立启动 HTTP 服务和执行进程，隔离 SCRM 的配置、端口、队列和生命周期。

## 验收标准

- [ ] 两仓分别用锁定版本安装、TS7 严格检查、生产构建并启动。记录版本、命令及就绪响应。
- [ ] 用合成探针关联两端 traceId。停止中台后网页明确提示不可用，恢复后重试成功。
- [ ] 单独停止执行进程能识别未就绪。验证无跨仓源码依赖、无 SCRM 路由或配置变更。

## 基线准备提示词

```text
/tdd 只读核对 .scratch/foundation/issues/01-services.md，对照两仓现状，列出本票公开入口、合成输入、预期、副作用、依赖和缺口。只回复，不改文件、不运行服务、不派发。
```
