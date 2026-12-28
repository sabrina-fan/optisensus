# MP-SCHEMA 验收证据

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　业务 1cea08e0、d74066b2、d6058ef0，中台 74e7d120、3736d1c8、94b76532。

复跑　业务根运行 `pnpm contract:compare ~/Desktop/tc-agent-runtime/platform`，构建后运行 `node --test apps/api/test/{models-admin-boundary,models-shared-catalog-c,models-modes}.test.mts apps/web/test/model-settings-model.test.mts`。中台复查 SDK chat.test.mjs 和 API 对话、流式测试。

结果　早期声明、协商和断流失败见 t17w-{bred,compat-red,stream-red}.log。闭合目录经 Accept 协商，未声明不探测。管理员编辑、版本和旧响应回归通过。严格结构在本机模拟出口保留 note 和完整 Schema，普通、提示及工具走各自协议。无声明或不兼容先拒绝，换版和同键异参冲突不补发。截断、非法响应及断流不能交付。业务 64、契约 55、平台 API 150、SDK 32 通过，组间不累加。MP-005 0.8.0 对照摘要 e8e4a3a1ae5b135c9a185dcbae724b865c3214ab8b192ec233838e7a4c76a14e。报价专项后续版本另核，未验证真实百炼档案。

原始记录　归档 mp-schema-evidence/ 下 t17w-chat.md、t17w-receipts.jsonl、t17w-lasttest.log、t17w-specfinal.log、t17w-server5.log、t17w-sdkfinal.log、t17w-lastcompare.log。

归档根目录为 `/Users/tongchong/Desktop/optisensus/.cache/archived-worktrees/20261227-real/`。
