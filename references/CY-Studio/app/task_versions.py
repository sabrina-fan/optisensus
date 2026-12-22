"""Record a render and its editable source together; never execute saved source."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import stat
from uuid import uuid4


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def checkpoint(root, movie, source, *, engine, entry, props=None):
    root, movie, source = map(Path, (root, movie, source))
    if movie.parent != root/'out' or movie.resolve() != movie or movie.suffix.lower() != '.mp4':
        raise ValueError('Expected a rendered MP4 in out/.')
    if source == root or not source.is_relative_to(root) or source.resolve() != source:
        raise ValueError('Use a dedicated editable project folder within this task.')
    if engine not in ('remotion','frames','hub-remotion') or Path(entry).name != entry or not (source/entry).is_file():
        raise ValueError('Invalid editable project entry.')
    dest = root/'versions'/uuid4().hex
    if dest.resolve()!=dest:
        raise ValueError('Invalid snapshot folder.')
    files = []
    total = 0
    for path in source.rglob('*'):
        rel = path.relative_to(source)
        if any(part.startswith('.') or part in ('node_modules','__pycache__','out','versions') for part in rel.parts):
            continue
        info = path.lstat()
        if path.is_symlink() or getattr(info,'st_file_attributes',0)&0x400:
            raise ValueError('Version source must not contain junctions or symbolic links.')
        if not stat.S_ISREG(info.st_mode):
            continue
        total += info.st_size
        files.append((path,rel))
        if total > 8_000_000_000 or len(files)>10000:
            raise ValueError('Editable project exceeds the version snapshot limit.')
    dest.mkdir(parents=True)
    for path,rel in files:
        target = dest/'project'/rel
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(path,target)
    if props is not None:
        shutil.copyfile(props,dest/'hub-export-props.json')
    record = {'movie':movie.name,'sha256':digest(movie),'engine':engine,'entry':entry,'version':dest.name}
    tmp = dest/'render.part'
    tmp.write_text(json.dumps(record,ensure_ascii=False),encoding='utf-8')
    tmp.rename(dest/'render.json')
    return record


def lookup(root, movie, *, version=None):
    """Accept only a completed snapshot linked to these exact video bytes."""
    folder = root/'versions'
    if folder.resolve()!=folder or not folder.is_dir():
        return None
    if version is not None:
        if not isinstance(version,str) or not re.fullmatch('[0-9a-f]{32}',version):
            return None
        paths = [folder/version/'render.json']
    else:
        paths = list(folder.glob('*/render.json'))[:500]
    sha = None
    for path in paths:
        if path.resolve()!=path or not re.fullmatch('[0-9a-f]{32}',path.parent.name) or not path.is_file():
            continue
        if path.stat().st_size > 4096:
            continue
        try:
            record=json.loads(path.read_text(encoding='utf-8'))
            if not isinstance(record,dict):
                continue
            entry=record.get('entry')
            if (record.get('version')!=path.parent.name or record.get('engine') not in ('remotion','frames','hub-remotion')
                or not isinstance(entry,str) or Path(entry).name!=entry or not entry.lower().endswith(('.tsx','.py'))
                or version is None and record.get('movie')!=movie.name):
                continue
            file=path.parent/'project'/entry
            if not file.is_file() or file.resolve()!=file:
                continue
            if sha is None:
                sha = digest(movie)
            if record.get('sha256')==sha:
                return record
        except (ValueError,OSError,RecursionError):
            continue
    return None
