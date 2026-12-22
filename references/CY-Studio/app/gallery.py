import json
import re
import shutil
from threading import RLock
from urllib.parse import quote


ID = r'[A-Za-z0-9_.-]{1,180}'
FORMATS = {'poster': {'.jpg', '.jpeg', '.png', '.webp'}, 'preview': {'.mp4'}}
FORMATS['appliedPoster'] = FORMATS['poster']
FORMATS.update(casePreview=FORMATS['preview'],casePoster=FORMATS['poster'])
HUB_DEMO_IDS = {'BATCH-CONSOLE', 'STUDIO-02'}
PRIORITY_LIBRARIES = ('local','opus','hat9','showreel','studio','shotcraft')


class Gallery:
    def __init__(self, catalog, styles, additions=None, effects=None, previews=None, *, selectable=None, cases=None):
        self.catalog = catalog
        self.styles = styles
        self.selectable = selectable if selectable is not None else {}
        self.additions = additions
        self.effects = effects or {}
        self.previews = previews
        self.cases = cases
        self.signature = None
        self.entries = {}
        self.groups = {}
        self.raw = {}
        self.lock = RLock()

    def load(self):
        files = tuple(p for p in (self.catalog, self.additions, self.cases) if p and p.is_file())
        stamps = tuple((p, p.stat().st_mtime_ns, p.stat().st_size) for p in files)
        for entry_file in (self.additions, self.cases):
            if entry_file in files:
                assets = entry_file.parent / 'media'
                if assets.is_dir():
                    stamps += ((assets, assets.stat().st_mtime_ns),)
        if self.previews and self.previews.is_dir():
            stamps += ((self.previews, self.previews.stat().st_mtime_ns),)
        if self.signature == stamps:
            return
        with self.catalog.open(encoding='utf-8-sig') as f:
            data = json.load(f)
        entries = {}
        for raw in data['entries']:
            style_id = raw.get('id', '')
            if not re.fullmatch(ID, style_id) or style_id in entries:
                continue
            entry = {k: raw[k] for k in ('id','library','kind','name','family','note','aliases') if k in raw}
            for key in ('poster','preview'):
                path = self.local_media(self.catalog.parent, raw.get(key), key)
                if path:
                    entry[key] = path
            if 'poster' in entry:
                entry['coverSource'] = ('illustration' if raw.get('coverSource') == 'illustration' else
                                        'source' if entry.get('library') in ('opus','hat9','studio','shotcraft') else 'catalog')
            if 'preview' in entry:
                label = raw.get('previewSource')
                if style_id in HUB_DEMO_IDS:
                    label = 'hub-example'
                    if 'note' in entry:
                        entry['note'] = entry['note'].removesuffix(' 动态样片：源库动态样片转码。')
                entry['previewSource'] = (label if label in ('adapted','native','official','hub-example') else
                                          'hub-example' if str(raw['preview']).startswith('workbench-samples/') else
                                          'source' if entry.get('library') in ('opus','hat9','shotcraft') else 'catalog')
            entries[style_id] = entry
        if self.additions in files:
            with self.additions.open(encoding='utf-8-sig') as f:
                additions = json.load(f)
            for style_id, raw in additions.items():
                entry = entries.get(style_id)
                if not entry or entry.get('library') != 'local' or 'preview' in entry:
                    continue
                preview = self.local_media(self.additions.parent, raw.get('preview'), 'preview')
                if preview:
                    entry['preview'] = preview
                    entry['previewSource'] = 'hub-example'
                    poster = self.local_media(self.additions.parent, raw.get('poster'), 'poster')
                    if poster and 'poster' not in entry:
                        entry['poster'] = poster
                        entry['coverSource'] = 'hub-example'
        for style, details in self.styles.items():
            style_id = details['id']
            if style_id in entries:
                entries[style_id]['hasLegacyImplementation'] = True
        for style, details in self.selectable.items():
            style_id = details['id']
            entries[style_id] = {'id':style_id, 'library':'hub', 'kind':'style', 'name':details['name'],
                                 'family':'Hub 自有排版', 'note':details['desc'], 'template':style}
        for effect, details in self.effects.items():
            effect_id = details['id']
            entries.setdefault(effect_id, {'id':effect_id, 'library':'local', 'kind':'effect', 'name':details['name']})
            entries[effect_id]['effect'] = effect
        if self.previews:
            for entry in entries.values():
                key = entry.get('template') or entry.get('effect')
                if key and (still := self.local_media(self.previews, key+'.jpg', 'appliedPoster')):
                    entry['appliedPoster'] = still
        for entry in entries.values():
            entry['referenceAllowed'] = bool('preview' in entry and entry.get('previewSource') not in ('adapted','hub-example'))
        if self.cases in files:
            with self.cases.open(encoding='utf-8-sig') as f:
                cases = json.load(f)
            for style_id, item in cases.items():
                entry = entries.get(style_id)
                if not entry or entry.get('library') not in PRIORITY_LIBRARIES:
                    continue
                root = self.cases.parent.resolve()
                media = {k:self.local_media(root,item.get(k),k) for k in ('casePreview','casePoster')}
                if not all(p and p.is_relative_to(root) for p in media.values()):
                    continue
                entry.update(media,caseNote=item.get('note',''))
        self.entries = entries
        self.raw = {e['id']:e for e in data['entries'] if e.get('id') in entries}
        for style_id, entry in entries.items():
            raw = self.raw.get(style_id, {})
            entry['codexStyle'] = entry.get('library') in PRIORITY_LIBRARIES and bool(self.source_path(raw.get('source')) or self.source_path(raw.get('guide')) or entry['referenceAllowed'])
        self.groups = {**data['groups'], 'hub':'Hub 自有模板'}
        self.signature = stamps

    @staticmethod
    def local_media(root, value, key):
        if not isinstance(value, str) or not value or value.startswith(('\\','//')):
            return None
        try:
            path = root / value
            if path.suffix.lower() not in FORMATS[key] or (path.drive and not path.is_absolute()):
                return None
            resolved = path.resolve(strict=True)
            if str(resolved).startswith(('\\','//')) or not resolved.is_file():
                return None
            return resolved
        except (OSError, RuntimeError, ValueError):
            return None

    def metadata(self):
        with self.lock:
            self.load()
            entries = []
            for style_id, entry in self.entries.items():
                safe = {key: value for key, value in entry.items() if key not in FORMATS}
                for key in FORMATS:
                    if key in entry and entry[key].is_file():
                        safe[key] = '/gallery-media/' + quote(style_id, safe='') + '/' + key
                entries.append(safe)
            case_progress = {group:{'total':sum(e['library']==group for e in entries),
                                    'rendered':sum(e['library']==group and 'casePreview' in e for e in entries)}
                             for group in PRIORITY_LIBRARIES}
            return {'entries':entries, 'groups':self.groups, 'caseProgress':case_progress}

    def task_index(self):
        with self.lock:
            self.load()
            return {'groups': {k:self.groups.get(k,k) for k in PRIORITY_LIBRARIES},
                    'entries': [{**{k:e[k] for k in ('id','library','kind','name','family','aliases','note') if k in e},
                                 'casePreviewAvailable': 'casePreview' in e}
                                for e in self.entries.values() if e.get('codexStyle')]}

    def media(self, style_id, field):
        with self.lock:
            self.load()
            path = self.entries.get(style_id, {}).get(field) if field in FORMATS else None
            if not path or not path.is_file():
                raise FileNotFoundError('找不到已登记的图鉴素材')
            return path

    def reference(self, style_id):
        with self.lock:
            self.load()
            if not self.entries.get(style_id, {}).get('referenceAllowed'):
                raise ValueError('此条目没有可用的原库参考片，本地演示不能代替原库风格。')
            return self.media(style_id, 'preview')

    def source_path(self, value):
        if not isinstance(value,str) or not value or value.startswith(('\\','//','https:','http:')):
            return None
        try:
            path = (self.catalog.parent / value.split('#',1)[0]).resolve(strict=True)
            if not str(path).startswith(('\\','//')) and path.is_file() and path.stat().st_size < 64_000_000:
                if path.suffix.lower() in ('.md','.txt','.py','.tsx','.jsx','.js','.json','.html'):
                    return path
        except (OSError,RuntimeError,ValueError):
            return None

    def bind_sources(self, style_id, destination):
        with self.lock:
            self.load()
            entry = self.entries.get(style_id, {})
            raw = self.raw.get(style_id, {})
            if not entry.get('codexStyle'):
                raise ValueError('此条目没有可供 Codex 使用的原库资料。')
            target = destination/style_id
            if target.resolve()!=target:
                raise ValueError('无效的风格资料目录。')
            target.mkdir(exist_ok=True)
            info = {key:entry[key] for key in ('id','library','name','kind','family','note','previewSource') if key in entry}
            for kind in ('source','guide','poster','preview','casePreview','casePoster'):
                if kind=='preview' and not entry['referenceAllowed']:
                    continue
                path = entry.get(kind) if kind in FORMATS else self.source_path(raw.get(kind))
                if not path or str(path).startswith(('\\','//')):
                    continue
                path = (self.catalog.parent/path).resolve()
                if str(path).startswith(('\\','//')) or not path.is_file() or path.suffix.lower() not in ('.md','.txt','.py','.tsx','.jsx','.js','.json','.html','.jpg','.jpeg','.webp','.png','.mp4'):
                    continue
                output=target/(kind+path.suffix.lower())
                if output.resolve()!=output:
                    continue
                if not output.exists():
                    shutil.copyfile(path,output)
                info[kind] = output.relative_to(destination.parent).as_posix()
            return info

    def can_bind(self, style_id):
        with self.lock:
            self.load()
            return bool(self.entries.get(style_id,{}).get('codexStyle'))
