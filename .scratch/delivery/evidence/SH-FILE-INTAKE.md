# SH-FILE-INTAKE · 目录上传

版本　`d6388552e` · [原票](../issues/SH-FILE-INTAKE.md)

复跑　`pnpm --dir apps/web exec playwright test file-intake-linked.spec.mts --workers=1`

结果　补齐上传入口，混选、断流续片、回执丢失与账号切换通过。独立页与正式页核对同一版本，只读 403 无存储副作用。浏览器 11 项、API 9 项通过。

采用隔离测试库和合成素材，浏览器拦截外联。未回放原版、使用真实供应商或产生付费任务。

![linked-html](SH-FILE-INTAKE/linked-html.png)

![linked-react](SH-FILE-INTAKE/linked-react.png)
