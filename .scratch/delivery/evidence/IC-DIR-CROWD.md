# IC-DIR-CROWD 验收证据

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　bb655028、80484b0e、51eb9193、c80d5e44。

复跑　按授权 GLB 报告 commands 运行 crowd、page.mts 5 repeat、rig.mts 和 `python3 measure.py repeat`，复核 repeat.jsonl。

结果　四种布局、取消与容量、随机值保持、单人调整和重开通过。早期无原件的 503 不算加载验证。授权实测 6/120 人各加默认一人，469/8107 个不同骨对象，十次打开各取一次原件。M5 Pro 64 GiB、无头 Chromium 161 各五轮，打开中位 402/1064.6 ms，JS 堆采样峰值中位 33.3/96.4 MiB。120 人拖动单步中位 586.7 ms，12 步中位 6596.3 ms，重复卡顿仍待定位和复测。含驱动及采样开销，不能折算桌面帧率。

原始记录　../ic-dir-asset-crowd-1228/.cache/ 下 ic-dir-asset-crowd-1228/report.md、ic-dir-asset-glb-1228/report.md 和后者 repeat.jsonl、rigFinal.log、crowd.log。

相邻工作树路径以业务仓工作树根目录为起点。

来源提交 f96b64d3 对应主线 c80d5e44，涉及文件内容相同。
