"""OpenGameArt CC0 sound search. Only fixed action words leave the machine.

Return only canonical IDs, not downloaded media. The caller intersects search
results with its own independently verified catalog of recordings.
"""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time

KEYWORDS = frozenset('book keyboard mouse interface pencil paper swish camera water'.split())
ORIGIN = 'https://opengameart.org'
TTL = 7 * 24 * 60 * 60
_PATH = r'/content/[a-z0-9][a-z0-9_-]{0,179}'
_LINK = re.compile(r'<span class="art-preview-title">\s*<a href="(' + _PATH + ')">')
_URL = re.compile(re.escape(ORIGIN) + _PATH)

def _fetch(word):
    # No cookies, credentials, ambient curl command options or redirects.
    url = (ORIGIN + '/art-search-advanced?keys=' + word +
           '&field_art_type_tid%5B%5D=13&field_art_licenses_tid%5B%5D=4')
    curl = (Path(os.environ.get('SystemRoot',r'C:\Windows'))/'System32'/'curl.exe'
            if os.name == 'nt' else 'curl')
    proc = subprocess.run([str(curl), '-q', '-fsS', '--connect-timeout', '3', '--max-time', '6',
                           '--max-filesize', '524288', '--proto', '=https', url],
                          stdin=subprocess.DEVNULL, capture_output=True, timeout=7,
                          creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if proc.returncode or len(proc.stdout) > 524288:
        return []
    html = proc.stdout.decode('utf-8', 'replace')
    # If the site drops a filter or changes its result markup, use local audio.
    if not all(s in html for s in ('name="keys" value="'+word+'"',
            '<option value="13" selected="selected">Sound Effect</option>',
            '<option value="4" selected="selected">CC0</option>')):
        return []
    return list(dict.fromkeys(ORIGIN + p for p in _LINK.findall(html)))[:24]

def _lookup(word, cache):
    file = cache / ('oga-cc0-' + word + '.json')
    try:
        if file.stat().st_size <= 16384:
            item = json.loads(file.read_text(encoding='utf8'))
            hits = item['urls']
            if (item['keyword']==word and 0 <= time.time()-item['ts'] < TTL
                    and isinstance(hits,list) and 0 < len(hits) <= 24
                    and all(isinstance(h,str) and _URL.fullmatch(h) for h in hits)):
                return hits
    except (OSError,ValueError,TypeError,KeyError):
        pass
    try:
        urls = _fetch(word)
    except (OSError,ValueError,subprocess.SubprocessError):
        return []
    if urls:
        tmp = None
        try:
            cache.mkdir(exist_ok=True,parents=True)
            with tempfile.NamedTemporaryFile('w',encoding='utf8',dir=cache,delete=False) as f:
                tmp = Path(f.name)
                json.dump(dict(keyword=word,ts=time.time(),urls=urls), f)
            tmp.replace(file)
        except OSError:
            if tmp is not None:
                try:tmp.unlink(missing_ok=True)
                except OSError:pass
    return urls

def search(queries, cache:Path) -> dict:
    """Return {keyword: [canonical CC0 sound-page URLs]} or [] per failed query."""
    if isinstance(queries,str): queries=[queries]
    words = list(dict.fromkeys(q for q in queries if isinstance(q,str) and q in KEYWORDS))
    if not words:return {}
    cache = Path(cache)
    with ThreadPoolExecutor(max_workers=min(5,len(words))) as pool:
        return dict(zip(words,pool.map(lambda w:_lookup(w,cache),words)))
