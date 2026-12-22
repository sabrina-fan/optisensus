"""Render an editable Remotion composition using the Hub's local runtime."""
import argparse
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import uuid

from task_versions import checkpoint


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=('still','render'))
    parser.add_argument('output', help='Filename under out/')
    parser.add_argument('--composition', default='TalkingHead')
    parser.add_argument('--range', help='Start-end frame range, inclusive')
    parser.add_argument('--frame', type=int, default=0)
    parser.add_argument('--scale', type=float, default=1)
    parser.add_argument('--props', type=Path)
    parser.add_argument('--project', type=Path, help='Editable project folder inside the current task')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    context = json.loads((root/'context.json').read_text(encoding='utf-8'))
    conf = context['runtime']
    editable = context.get('editable') or {}
    project = (root/(args.project or editable.get('directory') or 'remotion')).resolve()
    if not project.is_relative_to(root) or not (project/'index.tsx').is_file():
        parser.error('Choose an editable project inside the current task.')
    if not math.isfinite(args.scale) or not .1 <= args.scale <= 2:
        parser.error('Use a render scale between 0.1 and 2.')
    modules = Path(conf['projectRuntime'])/'node_modules'
    ext = 'mp4' if args.mode=='render' else 'png'
    if not re.fullmatch(r'[^/\<>:"|?*\x00-\x1f]{1,106}[.]'+ext,args.output,re.I):
        parser.error('Use a simple output name with extension .'+ext)
    output = root/'out'/args.output
    if output.resolve()!=output or output.exists():
        parser.error('Choose a new output version under out/.')
    flags = [f'--scale={args.scale}','--log=warn','--is-production=false']
    default_props = project/'hub-baseline-props.json'
    bound_props = editable.get('props') if args.project is None else None
    props = (root/args.props) if args.props else root/bound_props if bound_props else default_props if default_props.is_file() else None
    if props:
        # MXC can read workspace files even when Windows denies canonical-name
        # queries through the workspace's parent directories.
        if not props.is_relative_to(root) or '..' in props.relative_to(root).parts or not props.is_file():
            parser.error('Props must stay inside the current project.')
        flags.append(f'--props={props}')
    if args.mode=='render':
        flags.extend(('--codec=h264','--pixel-format=yuv420p','--concurrency=2'))
        if args.range:
            if not re.fullmatch(r'[0-9]+-[0-9]+',args.range):
                parser.error('Use an inclusive start-end frame range.')
            flags.append('--frames='+args.range)
    else:
        flags.append(f'--frame={args.frame}')
    temp = root/'.render-tmp'
    temp.mkdir(exist_ok=True)
    env = {**os.environ,'NODE_PATH':str(modules),'REMOTION_DISABLE_TELEMETRY':'1',
           'TEMP':str(temp),'TMP':str(temp),'TMPDIR':str(temp),'FORCE_COLOR':'0','HUB_COPY_PUBLIC':'1','HUB_TASK_RENDER':'1'}
    build = temp/('bundle-'+uuid.uuid4().hex[:10])
    build.mkdir()
    def run(argv,cwd=root):
        with (build/'worker.log').open('w+b') as log:
            result=subprocess.run(argv,cwd=cwd,env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,timeout=600)
            log.seek(0)
            print(log.read().decode('utf-8',errors='replace'),end='')
            result.check_returncode()
    try:
        run([conf['node'],context['bundleScript'],modules/'@remotion/bundler',
                        project/'index.tsx',project/'public',build])
        staged = Path(build)/args.output
        try:
            run([conf['node'],modules/'@remotion/cli/remotion-cli.js',args.mode,build,
                            args.composition,staged,*flags],cwd=Path(conf['projectRuntime']))
        except subprocess.CalledProcessError:
            print('Render failed; no output was delivered. Do not report this version as exported.')
            raise
        with staged.open('rb') as src, output.open('xb') as dst:
            try:
                shutil.copyfileobj(src,dst)
            except OSError:
                dst.close()
                output.unlink(missing_ok=True)
                raise
    finally:
        shutil.rmtree(build,ignore_errors=True)
    print(output)
    if args.mode=='render':
        try:
            checkpoint(root,output,project,engine='remotion',entry='index.tsx',props=props)
        except (OSError,ValueError) as exc:
            print('Video rendered, but no editable snapshot was recorded:',exc)


if __name__=='__main__':
    main()
