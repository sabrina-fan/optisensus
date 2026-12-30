# SH-LIB-PUBLISH · 公开与撤回

版本　`f14a48ebe` · [原票与首败记录](../issues/SH-LIB-PUBLISH.md)

复跑　`pnpm --dir apps/web exec playwright test asset-catalog --workers=1`

结果　API 7 项、双端 4 项通过。撤回后拒绝新授权，已签链接剩余 1531 毫秒后返回 403。已独立复制到项目的版本仍可用。

合成账号与隔离服务，拦截外联。未运行原版或真实供应商。

![public-html](sh-lib-publish/public-html.png)

![public-react](sh-lib-publish/public-react.png)
