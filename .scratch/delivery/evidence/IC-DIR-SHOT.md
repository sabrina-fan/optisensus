# IC-DIR-SHOT 验收证据

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　6602baf8、a14a8071、e02961cb、00f84daf。

复跑　在 apps/web 运行 `node --test test/ic-005-{shots,canvas-browser}.test.mts`，复核归档 browser.mts 和 reopen.mts 输出。

结果　首轮缺入口，后续四向再选十二向两张合计 1170742 字节曾报 413。修后同输入 200，重开六张方向 0/90/180/270/0/30 度，来源与快照保留。超限 5378711 字节仍拒绝且保留选择，缩小重试只增一版。撤权首窗 403、次窗 0 PUT，原文档不变。没有保证任意体积都能保存。

原始记录　归档 ic-dir-shot-1228/ic-dir-shot-1228/report.md 和 evidence/six-reopened.png，../ic-dir-motion-1228/.cache/ic-dir-motion-1228/revoke/report.md。

归档根目录为 `/Users/tongchong/Desktop/optisensus/.cache/archived-worktrees/20261227-real/`。

相邻工作树路径以业务仓工作树根目录为起点。

分窗回归来源 0cc3701b 对应主线 00f84daf，涉及文件内容相同。
