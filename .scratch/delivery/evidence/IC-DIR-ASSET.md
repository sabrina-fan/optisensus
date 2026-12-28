# IC-DIR-ASSET 验收证据

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　46b0b323、7fb0c5b0、2a37500e、b2bbab1f、c80d5e44。

复跑　在已配置授权原件的测试环境从 apps/web 运行 `node --test --test-name-pattern="IC-DIR-ASSET" test/ic-005-canvas-browser.test.mts`，按报告 commands 复跑 assets2 和 retry，禁用 trace。

结果　坏 OBJ、缺 MTL、无几何 FBX 原均 201，修后 400 且无条目。并发 201/409 修为同 ID，跨账号 404、只读写入 403。主动保存前零上传，改名删除不破坏项目副本。混合工程重试曾重复取人偶，修后两种格式、贴图和单次加载复验 3/3，新上下文回读姿势与截图。物理设备另验。

原始记录　../ic-dir-asset-crowd-1228/.cache/ 下 ic-dir-asset-crowd-1228/report.md、ic-dir-asset-glb-1228/report.md 和后者 assets2.log。

相邻工作树路径以业务仓工作树根目录为起点。

来源提交 f96b64d3 对应主线 c80d5e44，涉及文件内容相同。
