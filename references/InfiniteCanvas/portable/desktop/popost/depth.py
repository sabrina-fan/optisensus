"""在 Popost 的 30 fps 时间线上提取相对深度及去除相机运动后的近景轨迹。"""
import hashlib
import json
import os
from pathlib import Path
import subprocess as sp
import sys

import cv2
import numpy as np

PACK = Path(__file__).resolve().parents[2] / 'data' / 'popost-depth'
CHECKPOINT = PACK / 'video_depth_anything_vits.pth'
EXPECTED = '13379300b739e659f076a59d52e9801bd8d38c541a7e71f73bbca4dcfb013609'
HIDDEN = sp.CREATE_NO_WINDOW if os.name == 'nt' else 0
FFMPEG = ['ffmpeg', '-hide_banner', '-v', 'error', '-nostdin', '-y', '-threads', '2']
ENCODE = ['-an', '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '15',
          '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
FPS, BLOCK, OVERLAP = 30, 264, 12


def load_cuda():
    # 本机可选的独立 PyTorch 环境。缺失、不兼容或显存紧张时由启动器用原 CPU 环境重试。
    try:
        folder = Path((PACK / 'cuda-packages.txt').read_text('utf8').strip())
        if not folder.is_absolute() or not (folder / 'torch').is_dir():
            raise ValueError('missing CUDA runtime')
        sys.path.insert(0, str(folder))
        import torch
        import torchvision  # 与 torch 匹配的版本，优先于随模型安装的 CPU 版
        if not torch.cuda.is_available() or torch.cuda.mem_get_info()[0] < 2600 * 1024**2:
            raise RuntimeError('insufficient GPU capacity')
    except Exception:
        raise SystemExit(75)


def model():
    with CHECKPOINT.open('rb') as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != EXPECTED:
            raise ValueError('checkpoint mismatch')
    sys.path[:0] = [str(PACK / 'lib'), str(PACK)]
    import torch
    from video_depth_anything.video_depth import VideoDepthAnything
    from video_depth_anything.dinov2_layers.attention import Attention

    def attention(self, x):
        b, n, c = x.shape
        q, k, v = self.qkv(x).reshape(b, n, 3, self.num_heads, c // self.num_heads).permute(2, 0, 3, 1, 4).unbind(0)
        out = torch.nn.functional.scaled_dot_product_attention(q, k, v)
        return self.proj_drop(self.proj(out.transpose(1, 2).reshape(b, n, c)))

    cv2.setNumThreads(2)
    torch.set_num_threads(min(8, max(1, (os.cpu_count() or 2) // 2)))
    torch.set_grad_enabled(False)
    Attention.forward = attention
    net = VideoDepthAnything(encoder='vits', features=64, out_channels=[48, 96, 192, 384])
    net.load_state_dict(torch.load(CHECKPOINT, map_location='cpu', weights_only=True))
    return net.eval()


def infer(net, cap, start, end, shape):
    # 只在可信切点重置深度。长镜头分块，用重叠区平滑衔接，内存不随片长增长。
    rgb, tail = [], None
    pos = start
    while pos < end:
        overlap = len(rgb)
        n = min(BLOCK, end - pos)
        for _ in range(n):
            ok, image = cap.read()
            if not ok:
                raise ValueError('short source')
            small = cv2.resize(image, shape, interpolation=cv2.INTER_AREA)
            rgb.append(cv2.cvtColor(small, cv2.COLOR_BGR2RGB))
        done = pos

        def progress(*_):
            nonlocal done
            done = min(pos + n - 1, done + 22)
            Path('frames.txt').write_text(str(done), 'ascii')
            if '--canvas' in sys.argv:
                print(done, flush=True)

        with net.head.register_forward_hook(progress):
            frames = np.stack(rgb)
            device = getattr(net, 'depth_device', 'cpu')
            try:
                depth, _ = net.infer_video_depth(frames, FPS, input_size=280, device=device, fp32=True)
            except RuntimeError:
                if device != 'cuda':
                    raise
                # 显存被其他应用占用时只重算当前块，已写入的视频不丢失。
                net.cpu()
                net.depth_device = 'cpu'
                Path('device.txt').write_text('cpu', 'ascii')
                done = pos
                depth, _ = net.infer_video_depth(frames, FPS, input_size=280, device='cpu', fp32=True)
            del frames
        lo, hi = np.percentile(depth[:, ::4, ::4], (.2, 99.8))
        if not np.isfinite([lo, hi]).all():
            raise ValueError('invalid depth')
        depth -= lo
        depth /= max(float(hi - lo), 1e-6)
        np.clip(depth, 0., 1., out=depth)
        if tail is not None:
            t = np.linspace(0., 1., overlap, dtype=np.float32)[:, None, None]
            depth[:overlap] = (1 - t) * tail + t * depth[:overlap]
        pos += n
        keep = OVERLAP if pos < end else 0
        for i in range(len(rgb) - keep):
            yield rgb[i], depth[i]
        if keep:
            rgb = rgb[-keep:]
            tail = depth[-keep:].copy()
        del depth


def foreground(prev, gray, mask, camera):
    # 只跟踪上一帧近景内的稳定角点，剔除背景平移、缩放和旋转。
    pts = cv2.goodFeaturesToTrack(prev, 100, .012, 6, mask=mask)
    if pts is None or len(pts) < 5:
        return None
    nxt, ok, err = cv2.calcOpticalFlowPyrLK(prev, gray, pts, None, winSize=(19, 19), maxLevel=3)
    valid = (ok[:, 0] != 0) & (err[:, 0] < 20)
    if valid.sum() < 5:
        return None
    p, q = pts[valid, 0], nxt[valid, 0]
    h, w = gray.shape
    a, b = camera
    m = cv2.getRotationMatrix2D((w / 2, h / 2), a[3] - b[3], b[2] / a[2])
    m[:, 2] += b[:2] * [w, h] - m[:, :2] @ (a[:2] * [w, h])
    shifts = (q - (p @ m[:, :2].T + m[:, 2])) / [w, h]
    delta = np.median(shifts, axis=0)
    if np.linalg.norm(delta) > .08 or np.mean(np.linalg.norm(shifts - delta, axis=1) < .018) < .4:
        return None
    return delta


def write_plane(writer, d, size):
    # 保留近白远黑的层次，提亮中景。灰度图只用于运动参考，不混入复刻画面。
    tone = d / (.12 + .88 * d)
    plane = cv2.resize(tone, size, interpolation=cv2.INTER_CUBIC)
    writer.write(np.rint(plane.clip(0, 1) * 255).astype('uint8').tobytes())


def trace(stream, shot, writer, size):
    count = shot['end'] - shot['start']
    keys = np.asarray(shot['cameraKeys'])
    camera = np.stack([np.interp(np.arange(count), keys[:, 0], k) for k in keys.T[1:]], axis=1)
    prev = mask = None
    path = np.zeros((count, 2))
    tracked = 0
    for frame in range(count):
        rgb, d = next(stream)
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        if prev is not None:
            step = foreground(prev, gray, mask, camera[frame-1:frame+1])
            path[frame] = path[frame-1]
            if step is not None:
                tracked += 1
                if np.linalg.norm(step) > .0008:
                    path[frame] += step
        prev = gray
        threshold = max(.18, float(np.percentile(d[::4, ::4], 68)))
        mask = (d > threshold).astype('uint8') * 255
        write_plane(writer, d, size)
    path = cv2.GaussianBlur(path, (1, 7), 1.3, borderType=cv2.BORDER_REPLICATE)
    path = np.clip(path - path[0], -.35, .35)
    indices = list(range(0, count-1, max(2, count // 100))) + [count-1]
    return dict(start=shot['start'], end=shot['end'], tracked=tracked,
                keys=[[i, *path[i].round(5).tolist(), 1, 0] for i in indices])


def clip_ranges(frames, cuts):
    # 与画布现有视频参考输入对齐。优先在切点拆分，避免最后一段过短。
    start = 0
    while frames - start > 15 * FPS:
        limit = min(start + 15 * FPS, frames - 2 * FPS)
        end = max((n for n in cuts if start + 2 * FPS <= n <= limit), default=limit)
        yield start, end
        start = end
    yield start, frames


def verify(file, count):
    info = json.loads(sp.check_output(['ffprobe', '-v', 'error', '-show_entries',
        'stream=codec_type,nb_frames,avg_frame_rate', '-of', 'json', file], creationflags=HIDDEN))['streams']
    if len(info) != 1 or info[0]['codec_type'] != 'video' or int(info[0]['nb_frames']) != count or info[0]['avg_frame_rate'] != '30/1':
        raise ValueError('invalid depth timeline')
    return Path(file).stat().st_size


def capture(ref, canvas=False, cuda=False):
    w, h, frames = ref['width'], ref['height'], ref['frames']
    if not 1 <= frames <= 5400 or max(w, h) > 2.5 * min(w, h):
        raise ValueError('unsupported video')
    shape = tuple(round(n * 350 / min(w, h) / 2) * 2 for n in (w, h))
    size = tuple(round(n * 720 / min(w, h) / 2) * 2 for n in (w, h))
    source = 'source.mp4' if canvas else '../source.mp4'
    if canvas:
        # 切点仅用于重置连续推理，不创建逐镜复刻工程，不限制镜头数量。
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from analyze import additional_cuts
        transitions, _, _ = additional_cuts(source, frames, [])
        cuts = [0] + [s['frame'] for s in transitions]
        Path('device.txt').write_text('cuda' if cuda else 'cpu', 'ascii')
    else:
        cuts = [s['start'] for s in ref['shots'] if s['confidence'] >= .7 or s['transition'] == 'cut']
    net = model()
    if cuda:
        try:
            net.to('cuda')
            net.depth_device = 'cuda'
        except RuntimeError:
            net.cpu()
            Path('device.txt').write_text('cpu', 'ascii')
    cap = cv2.VideoCapture(source)
    stream = (frame for a, b in zip(cuts, cuts[1:] + [frames]) for frame in infer(net, cap, a, b, shape))
    writer = sp.Popen(FFMPEG + ['-f', 'rawvideo', '-pix_fmt', 'gray', '-s', f'{size[0]}x{size[1]}', '-r', '30',
        '-i', '-'] + ENCODE + ['depth.mp4'], stdin=sp.PIPE, creationflags=HIDDEN)
    try:
        if canvas:
            shots = []
            for _, plane in stream:
                write_plane(writer.stdin, plane, size)
        else:
            shots = [trace(stream, s, writer.stdin, size) for s in ref['shots']]
    finally:
        cap.release()
        writer.stdin.close()
        writer.wait()
    if writer.returncode:
        raise RuntimeError('encoding failed')
    Path('frames.txt').write_text(str(frames), 'ascii')
    total = verify('depth.mp4', frames)
    clips = []
    for i, (a, b) in enumerate([] if canvas else clip_ranges(frames, cuts)):
        file = 'depth.mp4'
        if b - a != frames:
            file = f'depth-{i}.mp4'
            sp.run(FFMPEG + ['-ss', str(a / FPS), '-i', 'depth.mp4', '-frames:v', str(b - a)] + ENCODE + [file],
                   check=True, creationflags=HIDDEN)
        clips.append(dict(file=file, start=a, end=b, bytes=total if file == 'depth.mp4' else verify(file, b - a)))
    result = dict(sourceId=ref['id'], width=size[0], height=size[1], file='depth.mp4', frames=frames,
                  bytes=total, shots=shots, clips=clips)
    Path('depth.json').write_text(json.dumps(result, allow_nan=False), 'utf8')


if __name__ == '__main__':
    if '--canvas' in sys.argv:
        cuda = '--cuda' in sys.argv
        if cuda:
            load_cuda()
        capture(json.loads(Path('input.json').read_text('utf8')), canvas=True, cuda=cuda)
    else:
        capture(json.loads(Path('../state.json').read_text('utf8'))['analysis'])
