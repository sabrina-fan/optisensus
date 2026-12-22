import re
import unicodedata

import engine
from planner import STYLES


FINAL_FILES = r'final(?:-[0-9a-f]{16})?[.]mp4'
PAGE_SIZE = 12
RETENTION_DAYS = 60
RETENTION_SECONDS = RETENTION_DAYS * 24 * 60 * 60
TEXT_LIMIT = 120_000
SRT_CUE = re.compile(r'^\d+ *\n\d{2,}:\d{2}:\d{2}[,.]\d{3} *-->.*$', re.MULTILINE)


def versions(job):
    return job.get('finalVersions') or [job.get('final')]


def expiry(deleted_at):
    if type(deleted_at) in (int, float) and 0 < deleted_at < 253_000_000_000:
        return deleted_at + RETENTION_SECONDS
    return None


def export_path(root, job_id, filename):
    if (not re.fullmatch('[0-9a-f]{12}', job_id) or not isinstance(filename, str) or
            not re.fullmatch(FINAL_FILES, filename)):
        raise FileNotFoundError
    path = root/job_id/filename
    if path.resolve() != root.resolve()/job_id/filename:
        raise ValueError('成片路径不在对应的工程目录内')
    return path


def movie(root, job_id, job, filename):
    if not job or job.get('status') == 'discarded' or filename not in versions(job):
        raise FileNotFoundError
    path = export_path(root, job_id, filename)
    if not path.is_file() or not path.stat().st_size:
        raise FileNotFoundError
    return path


def script(root, job_id, job):
    directory = root/job_id
    if directory.resolve() != root.resolve()/job_id:
        return '', ''
    name = (job.get('input') or {}).get('script')
    if name in ('script.txt', 'script.md') and job.get('copyMode') != 'mismatch':
        try:
            source = directory/'inputs'/name
            if source.resolve().is_relative_to(directory.resolve()) and source.stat().st_size <= 500_000:
                text = engine.script_text(source, limit=TEXT_LIMIT).strip()
                if text:
                    return text, '原文案'
        except (OSError, ValueError):
            pass
    try:
        srt = directory/'master.srt'
        if srt.resolve().is_relative_to(directory.resolve()) and srt.stat().st_size <= 2_000_000:
            text = SRT_CUE.sub('', srt.read_text(encoding='utf-8-sig')).strip()
            text = '\n'.join(line.strip() for line in text.splitlines() if line.strip())
            if text:
                return text[:TEXT_LIMIT], '成片字幕'
    except (OSError, ValueError):
        pass
    return '', ''


def compact(value):
    return ''.join(c for c in unicodedata.normalize('NFKC', value).casefold() if c.isalnum())


def matcher(word):
    # One short gap lets “宠物视频” match “宠物带货视频”.
    gap = re.compile('|'.join(word[:i] + '.{1,4}' + word[i:] for i in range(2, len(word)-1))) if re.fullmatch('[一-龯]{4,24}', word) else None
    return lambda fields: any(word in value or (gap and gap.search(value)) for value in fields)


def catalog(root, jobs, query, offset, *, deleted=False):
    terms = [matcher(term) for word in query[:150].split() if (term := compact(word))]
    rows, texts = [], {}
    for job_id, job in jobs.items():
        if job.get('status') == 'discarded':
            continue
        files = []
        removed = job.get('historyDeleted', {})
        for version, filename in enumerate(versions(job), 1):
            if (filename in removed) != deleted:
                continue
            try:
                stamp = movie(root, job_id, job, filename).stat().st_mtime
            except (OSError, ValueError, RuntimeError):
                continue
            files.append((version, filename, stamp))
        if not files:
            continue
        title = job.get('title') or '未命名成片'
        name = (job.get('names') or {}).get('video') or (job.get('names') or {}).get('audio') or ''
        style = job.get('style') or ''
        style_name = STYLES.get(style, {}).get('name', style or '未标注')
        category = style_name
        if style == 'minimal-ui':
            try:
                if engine.revision_project(root/job_id, job):
                    category = '大画布运镜'
            except (ValueError, OSError):
                pass
        fields = [compact(value) for value in (title, name, style, style_name, category, job.get('bookTitle') or '')]
        remaining = [term for term in terms if not term(fields)]
        if remaining:
            text_info = script(root, job_id, job)
            content = [compact(text_info[0])]
            if not all(term(content) for term in remaining):
                continue
            texts[job_id] = text_info
        rows.extend({'jobId':job_id, 'file':filename, 'version':version, 'time':stamp, 'title':title,
                     'style':category, 'current':filename == job.get('final'),
                     **({'expiresAt':expiry(removed.get(filename)) if isinstance(removed, dict) else None} if deleted else {})}
                    for version, filename, stamp in files)
    rows.sort(key=lambda row: (row['time'], row['jobId'], row['version']), reverse=True)
    page = rows[offset:offset + PAGE_SIZE]
    for row in page:
        job_id = row['jobId']
        if job_id not in texts:
            texts[job_id] = script(root, job_id, jobs[job_id])
        text, source = texts[job_id]
        row['excerpt'] = text[:180]
        row['textSource'] = source
        row['hasMoreText'] = len(text) > 180
    return {'entries':page, 'total':len(rows), 'nextOffset':offset + PAGE_SIZE if offset + PAGE_SIZE < len(rows) else None}
