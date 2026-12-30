# IC-NODE-WORKFLOW · 节点工作流

版本　`673d9fc38` · [原票](../issues/IC-NODE-WORKFLOW.md)

复跑　`pnpm --dir apps/web exec playwright test ic-node-workflow.spec.mts --workers=1`

结果　未发布版本曾通过预检并占用预算。修复后核对工作流版本、输入、撤权及原单重放，新拒绝零预留。正式画布与独立页联跑 11 项通过，API 专测及相邻 23 项通过。

采用隔离测试库和合成素材，浏览器拦截外联。未回放原版、使用真实供应商或产生付费任务。

![html](IC-NODE-WORKFLOW/html.png)

![react](IC-NODE-WORKFLOW/react.png)
