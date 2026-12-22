"""Local, read-only sources used by the book project editor.

A workspace stores links and generated thumbnails only. The public media IDs
are scoped to that workspace; the browser never supplies an arbitrary media path.
"""
from dataclasses import dataclass, field
from hashlib import sha256
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import sys
import threading

import book_footage
import engine
from project_editor import MEDIA

BUILTIN = '0000000000000000'
LIMIT = 300_000_000  # Match Store.upload.
MAX_ITEMS = 30000
MAX_FOLDERS = 48
SKIP = stat.FILE_ATTRIBUTE_HIDDEN | stat.FILE_ATTRIBUTE_SYSTEM | stat.FILE_ATTRIBUTE_REPARSE_POINT
MUTEX = threading.BoundedSemaphore(3)
WORDS = {'cover':'封面', 'flip':'翻页', 'page':'内页', 'pet':'宠物', 'camera':'拍摄',
         'catfood':'猫粮', 'dogfood':'狗粮','drink':'饮水','cool':'冰垫','play':'玩具',
         'bed':'窝','keys':'键盘','phone':'手机','life':'生活','hook':'开场'}


_PICKING = threading.Lock()
_PICKER = """
import tkinter as tk
from tkinter import filedialog
window = tk.Tk()
window.withdraw()
try:
    window.attributes('-topmost', True)
    result = filedialog.askdirectory(parent=window, title='选择本地素材文件夹', mustexist=True)
    print(result or '')
finally:
    window.destroy()
"""


def pick_directory():
    # The HTTP service is threaded. Give Tk its own main thread and event loop.
    if not _PICKING.acquire(blocking=False):
        raise ValueError('已打开选择窗口，请先完成选择。')
    try:
        result = subprocess.run([sys.executable, '-I', '-X', 'utf8', '-B', '-c', _PICKER],
                                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, encoding='utf-8', timeout=240,
                                check=True, creationflags=subprocess.CREATE_NO_WINDOW)
        value = result.stdout.strip()
        return str(Path(value)) if value else ''
    except (OSError, UnicodeError, subprocess.SubprocessError):
        raise ValueError('未能选择文件夹，可直接粘贴完整路径。') from None
    finally:
        _PICKING.release()


def _id(value):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9a-f]{16}', value):
        raise ValueError('素材库编号无效。')
    return value


def _safe(part):
    return bool(part and not part.startswith(('.', '~', '$')) and ':' not in part
                and part.casefold() not in ('system volume information', '__pycache__', 'node_modules'))


def _normal(info):
    return not (stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & SKIP)


def _root(value):
    if not isinstance(value, str) or len(value) > 2048 or '\0' in value:
        raise ValueError('需要本地文件夹的完整路径。')
    path = Path(value.strip().strip('"'))
    if not path.is_absolute() or path == Path(path.anchor) or path.drive.startswith('\\\\'):
        raise ValueError('请选择具体文件夹，可用本地路径或映射盘符。')
    here = Path(path.anchor)
    for part in path.parts[1:]:
        if not _safe(part):
            raise ValueError('请选择普通的素材文件夹。')
        here /= part
        info = here.lstat()
        if not stat.S_ISDIR(info.st_mode) or not _normal(info):
            raise ValueError('不能连接系统、隐藏或链接文件夹。')
    return path


def _source(root, rel):
    path = Path(rel)
    if path.anchor or not path.parts or path.suffix.casefold() not in MEDIA:
        raise ValueError('不支持的素材路径。')
    here = _root(str(root))
    for part in path.parts:
        if not _safe(part):
            raise ValueError('无效的素材路径。')
        here /= part
        info = here.lstat()
        if not _normal(info):
            raise ValueError('不支持链接或隐藏素材。')
    if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= LIMIT:
        raise ValueError('仅支持 300 MB 内的图片或视频。')
    return here, info


def _normalize(text):
    text = text.casefold().replace('翻书', '翻页')
    return re.sub(r'猫猫|猫咪|小猫|喵星人', '猫', re.sub(r'狗狗|小狗|犬类|汪星人', '狗', text))


@dataclass
class Folder:
    id: str
    name: str
    path: str
    files: dict = field(default_factory=dict)
    scanning: bool = False
    error: str = ''
    ready: bool = False
    removed: bool = False

    def info(self):
        return dict(id=self.id, name=self.name, path=self.path, count=len(self.files),
                    scanning=self.scanning, error=self.error, builtin=self.id == BUILTIN)


class Library:
    def __init__(self, jobs_root):
        self.home = Path(jobs_root).resolve() / '.editor-library'
        self.config = self.home / 'folders.json'
        self.lock = threading.RLock()
        self.folders = {BUILTIN: Folder(BUILTIN, '自动选镜素材', str(book_footage.LIBRARY))}
        # Keep network drives asleep until a user actually opens the library.
        try:
            saved = engine.read(self.config) if self.config.is_file() else []
        except (ValueError, OSError):
            saved = []
        if isinstance(saved, list):
            for row in saved[:MAX_FOLDERS]:
                if not isinstance(row, dict):
                    continue
                fid, path = row.get('id'), row.get('path')
                try:
                    if isinstance(path, str) and path and _id(fid) != BUILTIN:
                        self.folders[fid] = Folder(fid, Path(path).name, path)
                except ValueError:
                    continue

    def _write(self):
        self.home.mkdir(parents=True, exist_ok=True)
        engine.write(self.config, [dict(id=k, path=f.path) for k, f in self.folders.items() if k != BUILTIN])

    def _folder(self, fid):
        folder = self.folders.get(_id(fid))
        if folder is None:
            raise ValueError('该文件夹已解除关联，请刷新。')
        return folder

    def link(self, path):
        try:
            root = _root(path)
        except OSError:
            raise ValueError('找不到这个文件夹，请检查位置或磁盘连接。') from None
        with self.lock:
            for folder in self.folders.values():
                if folder.id != BUILTIN and Path(folder.path) == root:
                    return self.refresh(folder.id)
            if len(self.folders) > MAX_FOLDERS:
                raise ValueError('已关联 48 个文件夹，请先解除一个。')
            fid = secrets.token_hex(8)
            self.folders[fid] = Folder(fid, root.name, str(root))
            try:
                self._write()
            except Exception:
                self.folders.pop(fid)
                raise
            return self.refresh(fid)

    def unlink(self, folder):
        with self.lock:
            if folder == BUILTIN:
                raise ValueError('精选实拍为内置素材，不能解除关联。')
            entry = self._folder(folder)
            self.folders.pop(folder)
            try:
                self._write()
            except Exception:
                self.folders[folder] = entry
                raise
            entry.removed = True
            return {'ok': True, 'id': folder}

    def refresh(self, folder=''):
        with self.lock:
            if folder == '':
                for fid in self.folders:
                    self.refresh(fid)
                return {'ok': True, 'id': ''}
            entry = self._folder(folder)
            if not entry.scanning:
                entry.scanning = True
                entry.error = ''
                threading.Thread(target=self._scan, args=(entry,), daemon=True).start()
            return {'ok': True, 'id': folder}

    @staticmethod
    def _curated(folder):
        for path,info,label,tags in book_footage.local_files(cancel=lambda:folder.removed):
            yield book_footage.LIBRARY, path, info, label, [WORDS[t] for t in tags if t in WORDS]

    @staticmethod
    def _walk(folder):
        base = _root(folder.path)
        stack = [base]
        while stack and not folder.removed:
            here = stack.pop()
            try:
                if not _normal(here.lstat()):
                    continue
                with os.scandir(here) as content:
                    for file in content:
                        if folder.removed:
                            return
                        if not _safe(file.name):
                            continue
                        try:
                            info = file.stat(follow_symlinks=False)
                        except OSError:
                            continue
                        if not _normal(info):
                            continue
                        if stat.S_ISDIR(info.st_mode):
                            stack.append(Path(file.path))
                        elif (stat.S_ISREG(info.st_mode) and 0 < info.st_size <= LIMIT and
                              Path(file.name).suffix.casefold() in MEDIA):
                            yield base, Path(file.path), info, file.name, []
            except OSError:
                if here == base:
                    raise

    def _scan(self, folder):
        files, error = {}, ''
        try:
            records = self._curated(folder) if folder.id == BUILTIN else self._walk(folder)
            for root, path, info, label, tags in records:
                relative = path.relative_to(root).as_posix()
                kind = 'video' if path.suffix.lower() in ('.mp4','.webm','.m4v','.mov') else 'image'
                marker = (info.st_size, info.st_mtime_ns)
                content = f'{folder.id}|{path.as_posix().casefold()}|{marker}'.encode('utf8')
                mid = sha256(content).hexdigest()[:16]
                # For a curated item the hand-written description is more precise
                # than mixed folder names such as “猫粮狗粮”.
                words = label + ' ' + (path.stem if folder.id == BUILTIN else relative)
                if re.search('猫|喵|布偶|英短|美短|蓝猫|狸花|橘猫|cat|kitten', words, re.I): tags.append('猫')
                if re.search('狗|犬|汪|柯基|金毛|泰迪|哈士奇|萨摩耶|边牧|柴犬|dog|puppy', words, re.I): tags.append('狗')
                if re.search('书|翻页|封面', words): tags.append('书籍')
                if '猫' in tags or '狗' in tags or '宠物' in words: tags.append('宠物')
                tags = list(dict.fromkeys(tags))
                row = dict(id=mid, folder=folder.id, name=path.name, label=label,
                           relative=relative, size=info.st_size, kind=kind, tags=tags)
                search = _normalize(' '.join([relative,label,folder.name,*tags]))
                files[mid] = (row, search, root, marker)
                if len(files) >= MAX_ITEMS:
                    error = '仅索引前 30000 个素材，可改为连接子文件夹。'
                    break
            if folder.id != BUILTIN:
                files = dict(sorted(files.items(), key=lambda pair:pair[1][0]['relative'].casefold()))
            elif not files:
                error = ''
            else:
                # Show a mix of pet and book clips above the fold.
                groups = [[], [], [], []]
                for pair in files.items():
                    tags = pair[1][0]['tags']
                    groups[next((i for i, tag in enumerate(('猫', '狗', '书籍')) if tag in tags), 3)].append(pair)
                files = dict(group[i] for i in range(max(map(len, groups))) for group in groups if i < len(group))
        except (OSError, ValueError, KeyError, TypeError):
            error = '无法读取文件夹，请检查磁盘连接后刷新。'
        finally:
            with self.lock:
                folder.files = files
                folder.error = error
                folder.ready = True
                folder.scanning = False

    def list(self, folder='', q='', offset=0, limit=24, kind=''):
        if not isinstance(q, str) or len(q) > 160 or kind not in ('','video','image'):
            raise ValueError('搜索条件无效。')
        offset, limit = int(offset), int(limit)
        if offset < 0 or not 1 <= limit <= 100:
            raise ValueError('分页参数无效。')
        with self.lock:
            if folder:
                self._folder(folder)
            for source in self.folders.values():
                if not source.ready and not source.scanning:
                    self.refresh(source.id)
            folders = [f.info() for f in self.folders.values()]
            indices = [f.files for f in self.folders.values() if not folder or f.id == folder]
        items, total = [], 0
        words = _normalize(q).split()
        for index in indices:
            for row, search, _, _ in index.values():
                if kind and row['kind'] != kind:
                    continue
                if any((word not in row['tags'] if word in ('猫','狗') else word not in search) for word in words):
                    continue
                if offset <= total < offset+limit:
                    items.append(row)
                total += 1
        return dict(folders=folders, items=items, total=total, offset=offset, limit=limit,
                    scanning=any(f['scanning'] for f in folders))

    def file(self, folder, item):
        with self.lock:
            hit = self._folder(folder).files.get(_id(item))
        if not hit:
            raise ValueError('请刷新素材库后重新选择素材。')
        row, _, root, marker = hit
        try:
            path, info = _source(root, row['relative'])
        except (OSError, ValueError):
            raise ValueError('素材不可用，请确认原文件仍在关联目录中。') from None
        if marker != (info.st_size, info.st_mtime_ns):
            raise ValueError('素材已发生变化，请刷新文件夹。')
        return path

    def thumbnail(self, folder, item):
        source = self.file(folder, item)
        cache = self.home / 'thumbnails'
        dst = cache / (item + '.jpg')
        if dst.is_file():
            return dst
        cache.mkdir(parents=True, exist_ok=True)
        with MUTEX:
            if dst.is_file():
                return dst
            tmp = cache / (item + '-' + secrets.token_hex(4) + '.jpg')
            try:
                command = [engine.runtime()['ffmpeg'], '-nostdin','-hide_banner','-loglevel','error',
                           '-protocol_whitelist','file', '-threads','1','-i',str(source),'-map','0:v:0',
                           '-frames:v','1','-filter_threads','1','-vf',
                           'scale=368:368:force_original_aspect_ratio=decrease,setsar=1',
                           '-threads','1','-q:v','4','-an',str(tmp)]
                result = subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                        stderr=subprocess.DEVNULL, timeout=15,
                                        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
                if result.returncode or not tmp.exists() or not tmp.stat().st_size:
                    raise ValueError('无法生成缩略图。')
                tmp.replace(dst)
            except subprocess.TimeoutExpired:
                raise ValueError('素材读取超时。') from None
            finally:
                tmp.unlink(missing_ok=True)
        return dst
