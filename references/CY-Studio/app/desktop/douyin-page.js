(function (action, id) {
    const shown = el => {
        if (!el || !el.getClientRects().length) return false;
        const style = getComputedStyle(el);
        return style.visibility === 'visible' && style.display !== 'none';
    };
    const text = el => (el?.innerText || '').trim();
    const lines = el => text(el).split(/\n+/).map(s => s.trim()).filter(Boolean);
    const count = s => /^[\d,.]+(?:万|亿)?\+?$/.test(s || '') ? s : '';
    const reason = () => {
        const boxes = document.querySelectorAll('[role="dialog"],[aria-modal="true"],[id*="captcha"],[class*="captcha"]');
        for (const box of boxes) {
            if (!shown(box)) continue;
            const value = text(box);
            if (/安全验证|滑动.{0,10}验证|验证码|完成验证/.test(value) && !/登录|手机号/.test(value)) return 'verification';
            if (/扫码登录|登录后.{0,14}(?:搜索|观看)|手机号登录|验证码登录/.test(value)) return 'login';
        }
        const body = text(document.body).slice(0, 6000);
        if (/访问过于频繁|请完成安全验证|请完成验证后继续/.test(body)) return 'verification';
        if (/登录后.{0,10}(?:继续搜索|查看更多|搜索精彩|即刻观看)|登录抖音.{0,10}(?:查看更多|看精彩)/.test(body)) return 'login';
        return '';
    };
    const active = () => document.querySelector('[data-e2e="feed-active-video"][data-e2e-vid]');
    if (location.origin !== 'https://www.douyin.com' || !location.pathname.startsWith('/search/')) {
        return {block: /(?:passport|login)/i.test(location.href) ? 'login' : '', pageState:'outside'};
    }
    const block = reason();
    if (block) return {block};
    if (action === 'close') {
        if (active()) {
            document.dispatchEvent(new KeyboardEvent('keydown', {
                key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true
            }));
        }
        return {};
    }
    if (action === 'detail') {
        const player = active();
        if (!player || player.getAttribute('data-e2e-vid') !== id) return {};
        const get = key => player.querySelector('[data-e2e="' + key + '"]');
        const author = get('feed-video-nickname');
        const account = lines(author)[0]?.replace(/^@\s*/, '') || '';
        const caption = text(get('video-desc'));
        if (!account || !caption) return {};
        let product = '';
        for (const node of player.querySelectorAll('div,span,a')) {
            if (!shown(node) || /^(VIDEO|SVG)$/.test(node.tagName)) continue;
            const value = text(node);
            if (value.length > 100 || !/^购物\s*[|｜]/.test(value)) continue;
            const name = value.split(/[|｜]/, 2)[1]?.split('\n')[0]?.trim();
            if (name && (!product || name.length < product.length)) product = name;
        }
        const date = lines(author.parentElement).find(line => /^·\s*[\d]/.test(line)) || '';
        return {detail: {id, account, caption, product, published: date.replace(/^·\s*/, ''),
            likes: count(text(get('video-player-digg'))), comments: count(text(get('feed-comment-icon'))),
            favorites: count(text(get('video-player-collect'))), shares: count(text(get('video-player-share')))}};
    }
    const root = document.getElementById('waterFallScrollContainer');
    const query = decodeURIComponent(location.pathname.slice('/search/'.length)).replace(/\/$/, '');
    if (active()) return {query, modal:true};
    if (!root) {
        const body = text(document.body);
        if (/暂无相关(?:视频|结果|内容)|没有找到相关|未找到相关/.test(body)) return {query, cards:[], empty:true};
        return {query, cards:[], pageState:body ? 'layout' : 'loading'};
    }
    if (action === 'open') {
        const card = document.getElementById('waterfall_item_' + id);
        if (!/^\d{15,22}$/.test(id) || !shown(card) || card.parentElement !== root || !card.firstElementChild) return {};
        card.scrollIntoView({block:'center'});
        card.firstElementChild.click();
        return {clicked:true};
    }
    const cards = [];
    for (const el of root.children) {
        const match = el.id.match(/^waterfall_item_(\d{15,22})$/);
        if (!match || !shown(el)) continue;
        const values = lines(el);
        if (!/^\d{1,2}:\d{2}(?::\d{2})?$/.test(values[0] || '')) continue;
        const author = values.findIndex((line,i) => i > 1 && /^@.+/.test(line));
        if (author < 3) continue;
        cards.push({id:match[1], duration:values[0], likes:count(values[1]),
            caption:values.slice(2, author).join(' ').slice(0,1000),
            account:values[author].replace(/^@\s*/, '')});
        if (cards.length >= 30) break;
    }
    return {cards, query, pageState:root.childElementCount ? 'rendered' : 'loading'};
})
