import base64
from io import BytesIO


MAX_COUNT = 3
MAX_BYTES = 5_000_000
MAX_ENCODED = (MAX_BYTES + 2) // 3 * 4
BODY_LIMIT = 24_000 + MAX_COUNT * MAX_ENCODED
MAX_PIXELS = 24_000_000


def normalize(values):
    from PIL import Image, ImageOps

    if not isinstance(values, list) or len(values) > MAX_COUNT:
        raise ValueError(f'一次最多附上 {MAX_COUNT} 张截图。')
    images = []
    for encoded in values:
        if not isinstance(encoded, str) or not 0 < len(encoded) <= MAX_ENCODED:
            raise ValueError('单张截图不能为空或超过 5 MB。')
        try:
            raw = base64.b64decode(encoded, validate=True)
            if not 0 < len(raw) <= MAX_BYTES:
                raise ValueError
            with Image.open(BytesIO(raw), formats=('PNG', 'JPEG', 'WEBP')) as source:
                if source.width * source.height > MAX_PIXELS or source.is_animated:
                    raise ValueError
                image = ImageOps.exif_transpose(source).convert('RGBA')
                image.thumbnail((1920, 1920), Image.Resampling.LANCZOS)
                clean = Image.new('RGB', image.size, 'white')
                clean.paste(image, mask=image.getchannel('A'))
                out = BytesIO()
                clean.save(out, format='JPEG', quality=91, subsampling=0)
                images.append(out.getvalue())
        except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
            raise ValueError('截图无法读取。请使用 5 MB、2400 万像素以内的 PNG、JPG 或 WebP 静态图片。') from None
    return images


def path(job, note_id, index):
    return job/'revisions'/'note-images'/f'{note_id}-{index}.jpg'


def save(job, note_id, images):
    if not images:
        return []
    written = []
    try:
        for i, data in enumerate(images, 1):
            dest = path(job, note_id, i)
            dest.parent.mkdir(parents=True, exist_ok=True)
            with dest.open('xb') as stream:
                written.append(dest)
                stream.write(data)
    except OSError:
        for dest in written:
            dest.unlink(missing_ok=True)
        raise
    return written


def jpeg_bytes(job, note):
    indices = note.get('images', [])
    if not isinstance(indices, list) or len(indices) > MAX_COUNT or indices != list(range(1, len(indices)+1)):
        raise ValueError('无法读取这条意见的截图。')
    try:
        return tuple(path(job, note['id'], i).read_bytes() for i in indices)
    except OSError:
        raise ValueError('找不到这条意见的截图，未按无图意见继续处理。') from None


def data_urls(job, note):
    return ['data:image/jpeg;base64,'+base64.b64encode(frame).decode('ascii') for frame in jpeg_bytes(job,note)]
