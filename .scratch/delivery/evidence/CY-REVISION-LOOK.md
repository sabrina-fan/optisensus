# CY-REVISION-LOOK 改片离线验收

版本　649fb5ce69949538cc3d8b77195e826c15f2bed0

复跑　按[实测日志](cy-revision-look/results.txt)中的命令分别运行定向、HTTP 和新旧浏览器测试。

结果　定向 42/42、HTTP 12/12、新旧浏览器各 1/1 通过。合成片画面按指令变化，时长及解码音频不变。撤权后应用失败，仍为 R1。

同源[独立 HTML](cy-revision-look/html.png)与[正式 React](cy-revision-look/react.png)均使用模拟模型，浏览器拦截外联。权限、重开、撤销及未验证范围见[原票](../issues/CY-REVISION-LOOK.md)。
