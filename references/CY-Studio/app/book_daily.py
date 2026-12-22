"""Optional local CLI for Studio's built-in research. Scheduling lives inside Studio."""
import argparse
import json
from pathlib import Path
from urllib.request import Request,urlopen

parser=argparse.ArgumentParser()
parser.add_argument('action',choices=['books','detail','reference','run','ideas','research','stop'])
parser.add_argument('--book')
parser.add_argument('--file',type=Path)
manifest = Path(__file__).resolve().parent.parent/'hub-package.json'
port = int(json.loads(manifest.read_text(encoding='utf-8-sig')).get('port',8800)) if manifest.is_file() else 8800
parser.add_argument('--origin',default=f'http://127.0.0.1:{port}')
args=parser.parse_args()
if args.origin.split(':')[:2]!=['http','//127.0.0.1']:parser.error('Use the local Studio origin.')
def get(path):
    with urlopen(args.origin+path,timeout=25) as response:return json.load(response)
def post(path,body):
    token=get('/api/state')['token']
    request=Request(args.origin+path,json.dumps(body,ensure_ascii=False).encode(),{'Content-Type':'application/json','X-Workspace-Token':token})
    with urlopen(request,timeout=30) as response:return json.load(response)
if args.action=='books':
    result=get('/api/books');result['books']=[b for b in result['books'] if b['dailyEnabled']]
elif args.action=='detail':result=get('/api/books/'+args.book)
elif args.action=='ideas':result=post('/api/books/'+args.book+'/ideas',{'mode':'ai'})
elif args.action in ('research','stop'):result=post('/api/books/'+args.book+('/research' if args.action=='research' else '/research-stop'),{})
else:
    if not args.book or not args.file:parser.error('Provide --book and --file with a UTF-8 JSON object.')
    body=json.loads(args.file.read_text(encoding='utf-8-sig'))
    result=post('/api/books/'+args.book+('/references' if args.action=='reference' else '/runs'),body)
print(json.dumps(result,ensure_ascii=False,indent=2))
