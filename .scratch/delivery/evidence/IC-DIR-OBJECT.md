# IC-DIR-OBJECT 开发验收

版本　4e76ee1e、1433ffbd、3a5b2b3b，收口基线 bc3db0d1。

复跑　apps/web 下 `node --test test/ic-005-director-gaps.test.mts` 和 `pnpm exec playwright test ui-004-director`。

结果　[六体与焦点首败复测](IC-DIR-1228.md)。相对工作树根，`../qa-web-regression-1228/.cache/qa-ux-icdir-integrated/report.md` 在 4b5cc7f0 实测 06/07 通过，整组 7 过 1 败为 VIEW 遮罩。视口列表同步、分组、移动、锁定显隐、删除回退与重开有实页记录。`../director-audit-1228/.cache/director-audit-1228/report.md` 在 bf724a44 补验混合复制、跳锁、同名不转绑和末机位保护，逻辑组 28/28。混合复制依据逻辑测试，未声称全套实页重录。
