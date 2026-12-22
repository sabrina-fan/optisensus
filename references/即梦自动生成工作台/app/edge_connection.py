"""Manual login uses ordinary Edge; automation starts only after user closes it."""
import json
import os
import re
import socket
import subprocess
import time
import urllib.request
from urllib.parse import urlparse
from pathlib import Path

def edge_path():
    for base in (os.environ.get('PROGRAMFILES(X86)', 'C:/Program Files (x86)'),
                 os.environ.get('PROGRAMFILES', 'C:/Program Files')):
        path = Path(base) / 'Microsoft/Edge/Application/msedge.exe'
        if path.is_file():
            return path
    raise RuntimeError('找不到系统Edge')

def live(endpoint):
    if not isinstance(endpoint, str) or not re.fullmatch(r'http://127[.]0[.]0[.]1:[0-9]{1,5}', endpoint):
        return False
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(endpoint + '/json/version', timeout=1) as response:
            return bool(json.load(response).get('webSocketDebuggerUrl'))
    except (OSError, ValueError):
        return False

def read_record(data):
    try:
        return json.loads((Path(data) / 'edge-endpoint.json').read_text('utf8'))
    except (OSError, ValueError):
        return {}

def open_login(data):
    data = Path(data)
    if live(read_record(data).get('endpoint')):
        raise RuntimeError('请先关闭旧的工作台专用即梦窗口，再点第一步。平时使用的Edge不用关闭。')
    subprocess.Popen([
        str(edge_path()), '--user-data-dir=' + str(data / 'browser'),
            '--disk-cache-dir=' + str(data.parent / 'cache' / 'browser'),
        '--no-first-run', '--disable-background-mode', '--new-window', 'https://jimeng.jianying.com/'
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    (data / 'edge-endpoint.json').write_text(json.dumps({'mode': 'manual', 'endpoint': None}), encoding='utf8')

def _crash_reports(data):
    try:
        return {f.name for f in (Path(data) / 'browser/Crashpad/reports').glob('*.dmp')}
    except OSError:
        return set()


def _attach(pw, endpoint, progress, crashed=lambda: False):
    from playwright.sync_api import TimeoutError as BrowserTimeout
    for attempt in range(2):
        progress('正在连接专用 Edge，等待窗口就绪' if not attempt else '专用 Edge 响应慢，正在重连同一窗口（1/1）')
        try:
            browser = pw.chromium.connect_over_cdp(endpoint, timeout=25000)
        except BrowserTimeout as exc:
            if crashed():
                raise
            if attempt or not live(endpoint):
                raise RuntimeError('专用 Edge 已启动，但工作台连接超时。请再点第二步重连，尚未核对账号。') from exc
            continue
        if not browser.contexts:
            raise RuntimeError('专用 Edge 没有可连接的窗口，请再点第二步。')
        context = browser.contexts[0]
        if not context.pages:
            progress('已连接专用 Edge，正在等待第一个标签页')
            try:
                context.wait_for_event('page', timeout=4000)
            except BrowserTimeout:
                if crashed():
                    raise
                if not context.pages:
                    progress('专用 Edge 没有可用标签页，正在打开空白页')
                    context.set_default_timeout(15000)
                    try:
                        context.new_page()
                    except BrowserTimeout as exc:
                        raise RuntimeError('专用 Edge 未打开可用标签页，请关闭专用窗口，再点第二步。') from exc
        return browser, context


def launch(pw, data, progress=lambda message: None):
    before = _crash_reports(data)
    def crashed():
        return bool(_crash_reports(data) - before)
    try:
        return _launch(pw, data, progress, crashed)
    except Exception as exc:
        if crashed() or 'target crashed' in str(exc).lower():
            raise RuntimeError('专用 Edge 启动时发生崩溃，尚未核对账号。请从 E 盘快捷方式重新打开工作台，再点第二步。') from exc
        raise


def _launch(pw, data, progress, crashed):
    data = Path(data)
    record = read_record(data)
    endpoint = record.get('endpoint')
    fresh = not live(endpoint)
    if fresh:
        if record.get('mode') not in ('manual', 'automation'):
            raise RuntimeError('请先点第一步，在普通登录窗口里手动登录。')
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        endpoint = 'http://127.0.0.1:' + str(port)
        progress('正在启动即梦专用 Edge')
        process = subprocess.Popen([
            str(edge_path()), '--user-data-dir=' + str(data / 'browser'),
            '--disk-cache-dir=' + str(data.parent / 'cache' / 'browser'),
            '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + str(port),
            '--no-first-run', '--no-default-browser-check', '--disable-background-mode', 'about:blank'
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        deadline = time.monotonic() + 22
        while time.monotonic() < deadline:
            if live(endpoint):
                break
            if process.poll() is not None:
                raise RuntimeError('专用 Edge 启动进程已退出，可能仍有登录窗口。请只关闭工作台专用窗口后再点第二步。')
            time.sleep(.25)
        else:
            raise RuntimeError('专用 Edge 启动超时，尚未连接。请关闭专用窗口后再点第二步，普通 Edge 不用关闭。')
        (data / 'edge-endpoint.json').write_text(json.dumps({'mode': 'automation', 'endpoint': endpoint}), encoding='utf8')
    browser, context = _attach(pw, endpoint, progress, crashed)
    progress('专用 Edge 已连接，正在等待即梦页面加载')
    def on_site(p):
        url = urlparse(p.url)
        return url.scheme == 'https' and url.hostname == 'jimeng.jianying.com'
    pages = [p for p in context.pages if not p.is_closed()]
    page = next((p for p in reversed(pages) if on_site(p)), None)
    if page is None:
        from playwright.sync_api import TimeoutError as BrowserTimeout
        page = next((p for p in reversed(pages) if p.url in ('about:blank', '')), None)
        if page and not fresh:
            try:
                page.wait_for_url('https://jimeng.jianying.com/**', wait_until='commit', timeout=4000)
            except BrowserTimeout:
                pass
        if page is None or not on_site(page):
            if page is None or page.url not in ('about:blank', ''):
                page = context.new_page()
            try:
                page.goto('https://jimeng.jianying.com/', wait_until='domcontentloaded', timeout=45000)
            except BrowserTimeout as exc:
                raise RuntimeError('专用 Edge 已连接，但即梦网页加载超时，请确认网络后再点第二步。') from exc
    page.set_default_timeout(12000)
    return browser, context, page
