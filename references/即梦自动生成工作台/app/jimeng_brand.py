"""Verify the fixed lower-right Jimeng brand on portrait exports before delivery."""
import os
import re
import shutil
import subprocess
import uuid
from pathlib import Path

import numpy as np


def run(exe, *args):
    result = subprocess.run([str(exe), '-nostdin', '-hide_banner', *map(str, args)],
                            stdin=subprocess.DEVNULL, capture_output=True, timeout=1800,
                            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    if result.returncode:
        raise RuntimeError('本地视频检查失败：' + result.stderr.decode('utf8', 'replace')[-500:])
    return result


def region_scores(exe, source):
    # Project the portrait frame onto the coordinate system of the measured brand.
    data = run(exe, '-v', 'error', '-i', source, '-an', '-vf',
               'fps=3,scale=360:640,crop=90:36:270:604,format=gray',
               '-f', 'rawvideo', '-').stdout
    frames = np.frombuffer(data, np.uint8).reshape(-1, 36, 90).astype(np.float32)
    if len(frames) < 3:
        raise ValueError('可检查的画面太少，无法核对右下角品牌标志')
    edges = frames - sum(np.roll(frames, i, axis=a) for a in (-2, -1)
                         for i in (-3, 3, -2, 2)) / 8
    template = np.load(Path(__file__).with_name('jimeng_brand_edges.npy'), allow_pickle=False).astype(np.float32)
    template -= template.mean()
    template /= np.linalg.norm(template)
    scores = []
    for y in (8, 9, 10):
        for x in (19, 20, 21):
            crop = edges[:, y:y+19, x:x+61]
            crop = crop - crop.mean(axis=(1, 2), keepdims=True)
            score = (crop * template).sum(axis=(1, 2)) / np.maximum(1, np.sqrt((crop**2).sum(axis=(1, 2))))
            scores.append(score)
    return np.max(scores, axis=0)


def geometry(exe, source):
    result = run(exe, '-i', source, '-map', '0:v:0', '-frames:v', '1', '-f', 'null', '-')
    match = re.search(rb'Video:[^\r\n]*?\b(\d{2,5})x(\d{2,5})\b', result.stderr)
    if not match:
        raise ValueError('无法核对源视频尺寸')
    return tuple(map(int, match.groups()))


def prepare_download(exe, source, target):
    width, height = geometry(exe, source)
    if abs(width / height - 9 / 16) > .012:
        raise ValueError('画幅超出已验证的竖屏范围，已保留下载原片，等待检查')
    original = region_scores(exe, source)
    # Use the same clean threshold as assembly and final export. Keep the
    # original bytes, including the generated speaker track and its timing.
    if np.isfinite(original).all() and float(original.max()) <= .27:
        pending = target.with_name('.' + uuid.uuid4().hex + '.mp4')
        try:
            run(exe, '-v', 'error', '-xerror', '-i', source, '-f', 'null', '-')
            shutil.copyfile(source, pending)
            os.replace(pending, target)
        finally:
            pending.unlink(missing_ok=True)
        return {'method': 'no-known-brand-detected', 'samples': len(original),
                'source_peak': round(float(original.max()), 3),
                'clean_peak': round(float(original.max()), 3)}
    if not np.isfinite(original).all() or np.quantile(original, .8) < .38:
        raise ValueError('未能定位已知的右下角即梦标志，无法区分干净原片和新版标志，请核对原片')
    # Bounds include the thin antialiased edges and spare neighbouring pixels.
    left, top = int(width * 288 / 360), int(height * 611 / 640)
    right, bottom = int(width * 352 / 360), int(height * 633 / 640)
    pending = target.with_name('.' + uuid.uuid4().hex + '.mp4')
    try:
        run(exe, '-v', 'error', '-i', source, '-map', '0:v:0', '-map', '0:a:0',
            '-vf', f'delogo=x={left}:y={top}:w={right-left}:h={bottom-top}',
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p',
            '-fps_mode', 'passthrough', '-c:a', 'copy', '-movflags', '+faststart', pending)
        cleaned = region_scores(exe, pending)
        if len(cleaned) != len(original) or np.max(cleaned) > .27 or geometry(exe, pending) != (width, height):
            raise ValueError('处理后画面复核未通过，请检查下载原片')
        run(exe, '-v', 'error', '-xerror', '-i', pending, '-f', 'null', '-')
        os.replace(pending, target)
        return {'method': 'jimeng-bottom-right-v1', 'samples': len(cleaned),
                'source_peak': round(float(original.max()), 3), 'clean_peak': round(float(cleaned.max()), 3)}
    finally:
        pending.unlink(missing_ok=True)

