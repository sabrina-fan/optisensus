# IC-DIR-OBJECT 开发验收

版本　4e76ee1e、1433ffbd、3a5b2b3b，收口基线 bc3db0d1。

复跑　apps/web 下 `node --test test/ic-005-director-gaps.test.mts` 和 `pnpm exec playwright test ui-004-director`。

结果　[六体与焦点首败复测](IC-DIR-1228.md)。相对工作树根，`../qa-web-regression-1228/.cache/qa-ux-icdir-integrated/report.md` 在 4b5cc7f0 实测 06/07 通过，整组 7 过 1 败为 VIEW 遮罩。视口列表同步、分组、移动、锁定显隐、删除回退与重开有实页记录。`../director-audit-1228/.cache/director-audit-1228/report.md` 在 bf724a44 补验混合复制、跳锁、同名不转绑和末机位保护，逻辑组 28/28。混合复制依据逻辑测试，未声称全套实页重录。

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　7492cd80、d05ef51b、3a5b2b3b。

复跑　按上文重跑六体与焦点，核对混合选择测试。

结果　保留原 7 过 1 败记录，原失败为 VIEW 遮罩，后续见 [视口复验](IC-DIR-VIEW.md)。

原始记录　归档 director-audit-1228/director-audit-1228/report.md 和 ../qa-web-regression-1228/.cache/qa-ux-icdir-integrated/report.md。

归档根目录为 `/Users/tongchong/Desktop/optisensus/.cache/archived-worktrees/20261227-real/`。

相邻工作树路径以业务仓工作树根目录为起点。
