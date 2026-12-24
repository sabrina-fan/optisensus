# 04 · BASE-004 · 验证工作空间和工作台权限

**What to build:** 四类用户只能看到和操作已开通的工作台及所属项目。

**Blocked by:** BASE-003

**Status:** ready-for-agent

**执行状态**　未开工，待授权。对应 PL-001、MP-001 的取帧前置范围。见[依赖和验收记录](../ticket-plan.md)。

## 两仓交付

- Optisensus 校验空间成员、角色、开通范围和项目归属。用服务端记录构造调用身份，拒绝客户端篡改。
- tc-agent-runtime 核对 app、environment、tenant、namespace、project、actor 及操作授权。命名空间不透明，不解释业务角色。

## 验收标准

- [ ] 分别以 IC、CY、JM 和多工作台身份访问网页及 API。直达未授权地址和伪造项目均失败。
- [ ] 第二测试应用复用相同业务键，跨应用、环境、租户、空间与工作台分别验证不可串读或写入。
- [ ] 撤销权限后新请求拒绝，审计可定位拒绝原因且响应不泄露对象存在性。

## 基线准备提示词

```text
/tdd 只读核对 .scratch/foundation/issues/04-permissions.md，对照两仓现状，列出本票公开入口、合成输入、预期、副作用、依赖和缺口。只回复，不改文件、不运行服务、不派发。
```
