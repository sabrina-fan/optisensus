# CY-FOLDER-PICK · 离线验收

[验收范围、首败与实测记录](../issues/CY-FOLDER-PICK.md)

复跑　`pnpm --dir apps/web exec playwright test cy-folder-pick.spec.mts`

![HTML](CY-FOLDER-PICK/HTML.png)

![React](CY-FOLDER-PICK/React.png)

版本　e88f13230

结果　浏览器 3 项、API 21 项、状态 11 项通过。空项目筛选预览零请求，使用两项只上传两项，撤权零上传。原生目录弹窗未实测。

组合验收　`31f49e006` 的 `pnpm affected` 触发全量验证，通过记录 `c679290737d745dd95e7956d08b83132`。使用隔离环境和合成数据，未回放原版或联调生产渠道。
