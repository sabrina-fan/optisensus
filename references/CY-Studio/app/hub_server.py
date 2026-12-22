import argparse
import contextlib
import json
from datetime import datetime
from pathlib import Path
import sys
import traceback


APP = Path(__file__).resolve().parent
ROOT = APP.parent


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--test-workspace', type=Path)
    args = parser.parse_args()
    manifest = ROOT / 'hub-package.json'
    package = json.loads(manifest.read_text(encoding='utf-8-sig')) if manifest.is_file() and not args.test_workspace else {}
    name = package.get('workspace', 'jobs')
    if name not in ('jobs', 'jobs-v5', 'jobs-v6'):
        raise ValueError('Invalid packaged Studio workspace')
    workspace = args.test_workspace.resolve() if args.test_workspace else ROOT / name
    if not args.test_workspace and name != 'jobs' and not workspace.is_dir():
        raise FileNotFoundError('Missing Studio workspace: ' + name)
    port = 0 if args.test_workspace else int(package.get('port', 8800))
    log = (workspace.parent / 'server-test.log' if args.test_workspace else ROOT / 'logs' / 'server.log')
    log.parent.mkdir(parents=True, exist_ok=True)
    if not args.test_workspace and log.exists() and log.stat().st_size > 2_000_000:
        log.replace(log.with_suffix('.previous.log'))
    with log.open('a', encoding='utf-8', buffering=1) as handle:
        streams = contextlib.nullcontext() if args.test_workspace else contextlib.redirect_stdout(handle)
        with streams, contextlib.redirect_stderr(handle):
            try:
                print(f'[{datetime.now().isoformat(timespec="seconds")}] {workspace}', file=handle)
                sys.path.insert(0, str(APP))
                import engine
                import server

                engine.runtime()
                sys.argv = [str(APP / 'server.py'), '--no-browser', '--workspace', str(workspace),
                            '--port', str(port)]
                server.main()
            except Exception:
                traceback.print_exc(file=handle)
                return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
