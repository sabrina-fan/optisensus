# JM-EXEC-CAPABILITY · 离线验收

[验收范围、首败与实测记录](../issues/JM-EXEC-CAPABILITY.md)

复跑　`pnpm --dir apps/api exec node --test test/jm-exec-capability.test.mts`

版本　04435de54

结果　离线设备契约及登记 8 项，受管回归串行 49 项通过。查回原单、撤权、取消、单次结算已核。设备执行仅验证内存替身，无页面入口或真实设备实测。

组合验收　`31f49e006` 的 `pnpm affected` 触发全量验证，通过记录 `c679290737d745dd95e7956d08b83132`。使用隔离环境和合成数据，未回放原版或联调生产渠道。
