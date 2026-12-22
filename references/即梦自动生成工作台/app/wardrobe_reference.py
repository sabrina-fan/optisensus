"""Crop a clothing-only image from the first completed scene-tour segment."""
import os
import uuid

from portrait_reference import read_frame, sha


NAME = '首段服装参考'


def source_segment(task, segment):
    from tour_itinerary import outfit

    if segment['index'] == 1 or not task['segments']:
        return None
    first = task['segments'][0]
    if (first.get('file') and first.get('tour') and segment.get('tour')
            and outfit(task, first['tour']).strip() == outfit(task, segment['tour']).strip()):
        return first
    return None


def prepare(source):
    import cv2
    from core import ffmpeg, media_duration

    signature = sha(source)
    folder = source.parent / 'reference-cache' / ('wardrobe-v1-' + signature)
    image = folder / (NAME + '.png')
    if image.is_file():
        return image

    duration = media_duration(source)
    for fraction in (.22, .38, .56, .72, .10):
        frame, faces = read_frame(source, ffmpeg(), duration * fraction)
        if frame is None or len(faces) != 1:
            continue
        x, y, width, height = faces[0]
        frame_height, frame_width = frame.shape[:2]
        left = max(0, round(x - .95 * width))
        right = min(frame_width, round(x + 1.95 * width))
        top = max(0, round(y + .94 * height))
        bottom = min(frame_height, round(y + 2.65 * height))
        if right - left < 96 or bottom - top < max(96, height):
            continue
        crop = frame[top:bottom, left:right]
        scale = max(1, 320 / min(crop.shape[:2]))
        if scale > 1:
            crop = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
        success, encoded = cv2.imencode('.png', crop)
        if not success:
            raise ValueError('无法编码首段服装图')
        folder.mkdir(parents=True, exist_ok=True)
        pending = folder / (uuid.uuid4().hex + '.png')
        pending.write_bytes(encoded.tobytes())
        os.replace(pending, image)
        return image
    raise ValueError('首段没有检测到足够清楚的单人上衣画面')
