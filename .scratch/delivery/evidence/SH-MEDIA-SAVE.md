# SH-MEDIA-SAVE · 媒体保存

版本　`928ccb78c` · [原票](../issues/SH-MEDIA-SAVE.md)

复跑　`pnpm --dir apps/web exec playwright test media-save.spec.mts --workers=1`

结果　交付回执丢失曾重复上传，补传失败曾误报。三台各保存两次，上传和持有各两次。切换项目和类型后旧回执未覆盖新选择。

采用隔离测试库和合成素材，浏览器拦截外联。未回放原版、使用真实供应商或产生付费任务。

![media-html-ic](SH-MEDIA-SAVE/media-html-ic.png)

![media-react-ic](SH-MEDIA-SAVE/media-react-ic.png)

![media-react-cy](SH-MEDIA-SAVE/media-react-cy.png)

![media-react-jm](SH-MEDIA-SAVE/media-react-jm.png)

![media-retry](SH-MEDIA-SAVE/media-retry.png)
