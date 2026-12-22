"""Persist one Jimeng workspace per signed-in account."""
from contextlib import closing
import hashlib
import re
import time
from urllib.parse import urlparse, parse_qs, urlencode

import sqlite3
from pathlib import Path


MAP_PATH = Path(__file__).resolve().parents[1] / 'data' / '即梦账号对话.sqlite3'
WORKSPACE_PATTERN = re.compile(r'^\d{8,24}$')


def _fingerprint(uid):
    return hashlib.sha256(uid.encode('utf-8')).hexdigest()


def _workspace_id(url):
    parsed = urlparse(url)
    values = parse_qs(parsed.query).get('workspace', [])
    value = values[0] if len(values) == 1 else ''
    return value if parsed.scheme == 'https' and parsed.hostname == 'jimeng.jianying.com' and parsed.path.rstrip('/') == '/ai-tool/generate' and WORKSPACE_PATTERN.fullmatch(value) else ''


_AVATAR = '[data-account-controls] [data-main-frame-2026-avatar-action]:visible'
# The optional personal-account-panel class is absent on some Jimeng accounts.
# Scope to the account avatar, never a UID in the feed or another user's profile.
_UID_BUTTON = (':is([data-personal-account-controls], '
               '[data-account-controls] [data-main-frame-2026-avatar-action]) '
               'button:is([aria-label*="UID" i],'
               '[class*="uid-copy-button"]):visible:not([disabled]):not([aria-disabled="true"])')
_EXPAND = ('button:is([data-main-frame-sidebar-toggle][aria-expanded="false"],'
           '[aria-label="展开侧边栏"]:not([aria-expanded="true"])):visible')


def _account_fingerprint(page, *, timeout=15):
    """Wait for the active account, including after a sidebar remount or login."""
    deadline = time.monotonic() + timeout
    previous = None
    expanded = False
    promo_closed = False
    while True:
        url = urlparse(page.url)
        if url.scheme != 'https' or url.hostname != 'jimeng.jianying.com':
            raise RuntimeError('请在工作台专用窗口完成即梦登录，再连接创作页')
        buttons = page.locator(_UID_BUTTON)
        count = 0
        current = None
        try:
            count = buttons.count()
            if count == 1:
                current = _read_uid_button(buttons)
                if current and previous == current and buttons.count() == 1:
                    # A panel left open by a previous interrupted check may cover the editor.
                    trigger = page.locator(_AVATAR + ' button[data-dialog-focus-trigger][aria-expanded="true"]:visible')
                    if trigger.count() == 1:
                        trigger.click(timeout=1500)
                        buttons.wait_for(state='hidden', timeout=1500)
                    return current
            elif not count:
                # Only dismiss the known upsell. Leave login and confirmation dialogs alone.
                dialog = page.locator('[role="dialog"]:visible')
                if not promo_closed and dialog.count() == 1 and dialog.get_by_text('立即抢购', exact=True).count() == 1:
                    close = dialog.locator('[aria-label="关闭"]:visible')
                    if close.count() == 1:
                        close.click(timeout=1500)
                        promo_closed = True
                avatar = page.locator(_AVATAR + ' button[data-dialog-focus-trigger][aria-expanded="false"]:visible')
                toggle = page.locator(_EXPAND)
                if avatar.count() == 1:
                    avatar.click(timeout=1500)
                elif not expanded and toggle.count() == 1:
                    toggle.click(timeout=1800)
                    expanded = True
        except Exception as exc:
            # A rerender can detach the old panel between count() and click().
            if not any(word in str(exc).lower() for word in (
                    'not attached', 'detached', 'strict mode violation', 'timeout',
                    'execution context was destroyed', 'cannot find context')):
                raise
            current = None
        previous = current
        if time.monotonic() >= deadline:
            if count > 1:
                raise RuntimeError('即梦页面显示多个账号入口，请只保留当前账号的创作页，再点第二步连接')
            if not count:
                if page.locator('[role="dialog"]:visible').count():
                    raise RuntimeError('即梦弹窗遮挡账号面板，请先在专用窗口处理弹窗，再连接。')
                if page.locator(_AVATAR).count():
                    raise RuntimeError('已找到即梦头像，但账号面板未显示 UID。请核对专用窗口的账号面板，再点第二步连接。')
                raise RuntimeError('没有找到可见的即梦 UID。请确认专用窗口已登录，展开左侧栏后再连接')
            raise RuntimeError('即梦 UID 尚未稳定或格式异常，请等账号切换完成再连接。未更改对话绑定')
        page.wait_for_timeout(350)


def _read_uid_button(button):
    # Some layouts show the identifier directly. Accept only a complete,
    # labelled UID in this control, never a nickname, balance or other number.
    label = button.evaluate("e => [e.innerText, e.getAttribute('aria-label'), e.title]", timeout=1500)
    candidates = set()
    for value in label:
        match = re.fullmatch(r'\s*(?:复制\s*)?UID\s*[:：]?\s*([0-9]{4,32})\s*', value or '', re.I)
        if match:
            candidates.add(match[1])
    if candidates:
        return _fingerprint(candidates.pop()) if len(candidates) == 1 else None
    uid = button.evaluate(r"""async button => {
      if (!button.isConnected || !button.getClientRects().length) return '';
      let copied = '';
      const clipboard = navigator.clipboard;
      const descriptor = Object.getOwnPropertyDescriptor(clipboard, 'writeText');
      const capture = text => { copied = String(text); return Promise.resolve(); };
      const onCopy = event => {
        const active = document.activeElement;
        const selected = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')
          ? active.value.slice(active.selectionStart, active.selectionEnd) : String(getSelection());
        if (selected) { copied = selected; event.preventDefault(); }
      };
      try {
        Object.defineProperty(clipboard, 'writeText', { configurable: true, value: capture });
        document.addEventListener('copy', onCopy, true);
        button.click();
        for (let attempt = 0; !copied && attempt < 30; ++attempt)
          await new Promise(resolve => setTimeout(resolve, 50));
        const match = /^(?:UID\s*[:：]?\s*)?([0-9]{4,32})$/i.exec(copied.trim());
        return button.isConnected && match ? match[1] : '';
      } finally {
        document.removeEventListener('copy', onCopy, true);
        if (descriptor) Object.defineProperty(clipboard, 'writeText', descriptor);
        else delete clipboard.writeText;
      }
    }""", timeout=2500)
    return _fingerprint(uid) if uid else None


def connection_status(page):
    # Connection checks never navigate to a bound workspace or create one.
    account = _account_fingerprint(page)
    if MAP_PATH.is_file() and _bound_workspace(account):
        return '即梦账号已核对，生成时将复用该账号原有的专用对话。'
    return '即梦账号已核对，首次生成将使用空白创作页，确认结果后绑定专用对话。'


def _editor_ready(page):
    return (
        page.get_by_role('combobox', name='创作类型', exact=True).count() == 1
        and page.get_by_role('combobox', name='创作类型', exact=True).is_visible()
        and page.get_by_role('textbox', name='提示词', exact=True).count() == 1
        and page.get_by_role('textbox', name='提示词', exact=True).is_visible()
    )


def _blank_editor(page):
    parsed = urlparse(page.url)
    params = parse_qs(parsed.query, keep_blank_values=True)
    return (
        parsed.scheme == 'https'
        and parsed.hostname == 'jimeng.jianying.com'
        and parsed.path.rstrip('/') == '/ai-tool/generate'
        and params in ({}, {'type': ['video']})
        and _editor_ready(page)
        and not page.locator('[data-generated-record-key]').count()
    )


def _goto_workspace(page, workspace=''):
    query = {'type': 'video'}
    if workspace:
        query['workspace'] = workspace
    url = 'https://jimeng.jianying.com/ai-tool/generate?' + urlencode(query)
    page.goto(url, wait_until='domcontentloaded', timeout=60000)
    page.get_by_role('combobox', name='创作类型', exact=True).wait_for(state='visible', timeout=60000)
    page.get_by_role('textbox', name='提示词', exact=True).wait_for(state='visible', timeout=60000)


def _connect():
    MAP_PATH.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(MAP_PATH, timeout=10)
    db.execute('CREATE TABLE IF NOT EXISTS bindings (account TEXT PRIMARY KEY, workspace TEXT UNIQUE)')
    return db


def _bound_workspace(account):
    with closing(_connect()) as db:
        row = db.execute('SELECT workspace FROM bindings WHERE account=?', (account,)).fetchone()
        return (row[0] or '') if row else ''


def bind_result(page, account):
    """Only call after the caller has matched the submitted result in this page."""
    if _account_fingerprint(page) != account:
        raise RuntimeError('生成期间即梦账号已变化，请切回提交时使用的账号')
    workspace = _workspace_id(page.url)
    if not workspace:
        raise RuntimeError('已找到首段生成记录，但当前页没有对话编号。请在即梦侧栏打开含这条记录的对话，再点“继续等待并下载”')
    with closing(_connect()) as db, db:
        updated = db.execute(
            'UPDATE bindings SET workspace=? WHERE account=? AND (workspace IS NULL OR workspace=? OR workspace=?)',
            (workspace, account, '', workspace),
        )
        if updated.rowcount != 1:
            raise RuntimeError('即梦账号的对话绑定已变化，请回到本次任务的专用对话')
    return workspace


def verify(page, account, workspace):
    if _account_fingerprint(page) != account:
        raise RuntimeError('即梦账号已变化，请切回原账号后继续')
    if workspace:
        if _workspace_id(page.url) != workspace:
            raise RuntimeError('当前即梦对话与任务绑定的对话不一致，请切回原对话后继续')
    elif not _blank_editor(page):
        raise RuntimeError('首段需要在空白视频创作页提交，请返回工作台重新准备')


def route(page, expected=None, expected_workspace=''):
    account = _account_fingerprint(page)
    if expected and account != expected:
        raise RuntimeError('制作期间即梦账号已切换，请切回原账号后继续')

    workspace = _bound_workspace(account)
    if expected_workspace and workspace != expected_workspace:
        raise RuntimeError('制作期间即梦专用对话绑定已变化，请核对后继续')
    if workspace:
        if not WORKSPACE_PATTERN.fullmatch(workspace):
            raise RuntimeError('该账号已绑定的即梦对话编号异常，请核对原对话')
        if _workspace_id(page.url) != workspace:
            _goto_workspace(page, workspace)
    else:
        # Selecting New Conversation can open a blank editor with no persistent ID.
        # Open its video route directly and bind only after matching our own result.
        if not _blank_editor(page):
            _goto_workspace(page)
        verify(page, account, workspace)
        with closing(_connect()) as db, db:
            db.execute('INSERT OR IGNORE INTO bindings(account) VALUES (?)', (account,))
        return account, workspace
    verify(page, account, workspace)
    return account, workspace


def restore_submission(page, segment):
    account, workspace = segment.get('jimeng_account'), segment.get('jimeng_workspace')
    if not account and not workspace:
        return  # Older submissions retain exact record/prompt matching on their current page.
    if not account or _account_fingerprint(page) != account:
        raise RuntimeError('请切回提交本段时使用的即梦账号，再继续等待和下载')
    workspace = workspace or _bound_workspace(account)
    if workspace:
        if not WORKSPACE_PATTERN.fullmatch(str(workspace)):
            raise RuntimeError('本段的即梦对话编号记录无效，请核对任务状态')
        if _workspace_id(page.url) != workspace:
            _goto_workspace(page, workspace)
        verify(page, account, workspace)
