"""Frame-by-frame composition with Pillow and FFmpeg inside a task workspace."""
from contextlib import ExitStack
from fractions import Fraction
import json
import math
import os
from pathlib import Path
import re
import subprocess
from uuid import uuid4

from PIL import Image, ImageOps


def fit(image, width, height, *, focal=(.5, .5)):
    return ImageOps.fit(image, (width, height), Image.Resampling.LANCZOS, centering=focal)


def render(paint, output, *, source, width, height, start=0, duration=None, fps=30,
           frame=None, decode_width=None, decode_height=None):
    """paint(image, timeline_seconds, frame_index) returns the completed RGB/RGBA frame.

    Seconds and frame index are relative to the source, including when exporting a range.
    Source audio stays continuous; replacement media used to paint frames is silent.
    """
    project = Path(__file__).resolve().parent
    runtime = json.loads((project/'context.json').read_text(encoding='utf-8'))['runtime']
    src = project/source
    decode_width, decode_height = decode_width or width, decode_height or height
    sizes = (width, height, decode_width, decode_height)
    if not src.is_relative_to(project) or '..' in src.relative_to(project).parts or not src.is_file() or src.suffix.lower() not in ('.mp4','.mov','.mkv','.m4v','.webm'):
        raise ValueError('Choose a local video from this task.')
    if any(type(v) is not int or not 64 <= v <= 3840 or v % 2 for v in sizes):
        raise ValueError('Video dimensions must be even integers from 64 through 3840.')
    fps = Fraction(str(fps)).limit_denominator(1001)
    if not 1 <= fps <= 60 or not math.isfinite(start) or not 0 <= start <= 10800:
        raise ValueError('Invalid FPS or start time.')
    if frame is not None and (type(frame) is not int or not 0 <= frame <= 648000):
        raise ValueError('Invalid still frame.')
    ext = 'mp4' if frame is None else 'png'
    if not re.fullmatch(r'[^/\\<>:"|?*\x00-\x1f]{1,106}[.]'+ext,output,re.I):
        raise ValueError('Choose a simple, new output name ending with .'+ext)
    outdir = project/'out'
    dest = outdir/output
    if dest.resolve()!=dest or dest.exists():
        raise FileExistsError(dest)
    if frame is None:
        if duration is None or not math.isfinite(duration) or not .1 <= duration <= 1800:
            raise ValueError('Set a duration of 0.1 to 1800 seconds.')
        first, total = round(start*fps), round(duration*fps)
    else:
        first, total = frame, 1
    src_time, seconds = f'{float(first/fps):.9f}', f'{float(total/fps):.9f}'
    ffmpeg = runtime['ffmpeg']
    decode = [ffmpeg,'-v','error','-nostdin','-ss',src_time,'-i',str(src),'-an','-sn','-dn',
              '-vf',f'fps={fps},scale={decode_width}:{decode_height}:force_original_aspect_ratio=increase:flags=lanczos,crop={decode_width}:{decode_height},setsar=1',
              '-frames:v',str(total),'-threads','1','-pix_fmt','rgb24','-f','rawvideo','pipe:1']
    # A sandboxed Windows process can lose access to ACL-protected temp folders
    # it creates. Stage beside the output; .part files are not playable in Hub.
    staged = outdir/('.frames-'+uuid4().hex+'.part')
    with ExitStack() as processes:
        decoder = processes.enter_context(subprocess.Popen(decode,stdout=subprocess.PIPE,stdin=subprocess.DEVNULL))
        encoder = None
        try:
            if frame is None:
                encode = [ffmpeg,'-v','error','-nostdin','-n','-f','rawvideo','-pix_fmt','rgb24','-video_size',f'{width}x{height}',
                          '-framerate',str(fps),'-i','pipe:0','-ss',src_time,'-i',str(src),'-map','0:v:0','-map','1:a:0',
                          '-c:v','libx264','-pix_fmt','yuv420p','-preset','fast','-crf','18','-c:a','aac','-b:a','192k',
                          '-t',seconds,'-movflags','+faststart','-f','mp4',str(staged)]
                encoder = processes.enter_context(subprocess.Popen(encode,stdin=subprocess.PIPE,stdout=subprocess.DEVNULL))
            nbytes = decode_width*decode_height*3
            for idx in range(first,first+total):
                raw = decoder.stdout.read(nbytes)
                if len(raw) != nbytes:
                    raise ValueError('The source ended before the requested range. Use its real frame count.')
                layer = Image.frombytes('RGB',(decode_width,decode_height),raw)
                result = paint(layer,float(idx/fps),idx).convert('RGB')
                if result.size != (width,height):
                    raise ValueError('paint() returned inconsistent frame dimensions.')
                if encoder:
                    encoder.stdin.write(result.tobytes())
                    if (idx-first+1) % 30 == 0 or idx == first+total-1:
                        print(f'Rendered {idx-first+1}/{total}',flush=True)
                else:
                    with staged.open('xb') as stream:
                        result.save(stream,format='PNG')
            if encoder:
                encoder.stdin.close()
                if encoder.wait(timeout=120):
                    raise RuntimeError('FFmpeg encoding failed; no output delivered.')
            if decoder.wait(timeout=30):
                raise RuntimeError('FFmpeg decoding failed; no output delivered.')
            os.rename(staged,dest)
        finally:
            for process in (decoder,encoder):
                if process and process.poll() is None:
                    process.kill()
                    process.wait()
            staged.unlink(missing_ok=True)
    print(dest,flush=True)
