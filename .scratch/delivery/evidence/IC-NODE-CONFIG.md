# IC-NODE-CONFIG · 离线验收

[验收范围、首败与实测记录](../issues/IC-NODE-CONFIG.md)

复跑　`pnpm --dir apps/web exec playwright test ic-node-config.spec.mts business-fields-ic-node.spec.mts ic-node-video-edit.spec.mts`

![html](IC-NODE-CONFIG/html.png)

![react](IC-NODE-CONFIG/react.png)

![edit-html](IC-NODE-CONFIG/edit-html.png)

![edit-react](IC-NODE-CONFIG/edit-react.png)

版本　67e99b2e9、7439c7c0e

结果　节点切换与语音参数 6 项、另开编辑 2 项、后端 15 项通过。编辑节点保留原片版本与连线，普通生成零提交。多片段模型及可用参考音频渠道待定。

组合验收　`31f49e006` 的 `pnpm affected` 触发全量验证，通过记录 `c679290737d745dd95e7956d08b83132`。使用隔离环境和合成数据，未回放原版或联调生产渠道。
