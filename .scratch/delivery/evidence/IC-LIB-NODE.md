# IC-LIB-NODE · 节点入库

版本　`00db7b58d` · [原票与首败记录](../issues/IC-LIB-NODE.md)

复跑　`pnpm --dir apps/web exec playwright test ic-lib-node --workers=1`

结果　API 5 项、浏览器 5 项、迁移及角色专测 1 项通过。跨画布复用固定版本，验证来源删除、上传失败回收与错版拒绝。仅有未知旧来源时拒绝新增授权。派生任务本人回执未做专项端到端复验。

合成账号与隔离服务，拦截外联。未运行原版或真实供应商。

![standalone](ic-lib-node/standalone.png)

![library](ic-lib-node/library.png)

![reopen](ic-lib-node/reopen.png)

![retry](ic-lib-node/retry.png)
