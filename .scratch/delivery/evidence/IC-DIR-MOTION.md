# IC-DIR-MOTION 验收证据

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　51e3c17c、2c66ed32。补验树基于 c3b6d94e，8edff57e 是该树测试提交。

复跑　在 apps/web 运行 `node --test test/ic-005-shots.test.mts`，照报告用 probe.mts 执行 matrix、play、roundtrip 和 compare.py。

结果　人物、道具、机位三轨分别修改，未改轨回读一致。四种曲线各五点重开一致，拒绝重叠和不合法缩时，旧静态画布不自生关键帧。1 秒 30 FPS 的 0 至 30 定位点与实际播放采样一致，循环、暂停及定位不额外写入。首轮 Web 58/59 的撤权等待超时由 00f84daf 分窗复核，拆组 59/59。未做长时压力。

原始记录　../ic-dir-motion-1228/.cache/ic-dir-motion-1228/ 下 report.md、curves.json、roundtrip.json、play.json、revoke/report.md。

相邻工作树路径以业务仓工作树根目录为起点。

分窗回归来源 0cc3701b 对应主线 00f84daf，涉及文件内容相同。
