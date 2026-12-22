"""Offline Chinese punctuation prediction; returns positions, never rewrites words.

Model: FunASR CT-Transformer, ONNX export distributed by k2-fsa/sherpa-onnx.
The archive and its GitHub release SHA-256 are retained in data/models/punctuation.
"""
import functools,re,threading
from pathlib import Path

_LOCK=threading.Lock()

def model_path():
    root=Path(__file__).resolve().parents[1]
    return next((root/'data/models/punctuation').glob('**/model.int8.onnx'),None)

@functools.lru_cache(maxsize=1)
def _load(path):
    import onnxruntime as ort
    options=ort.SessionOptions();options.intra_op_num_threads=2;options.inter_op_num_threads=1
    session=ort.InferenceSession(path,sess_options=options,providers=['CPUExecutionProvider'])
    meta=session.get_modelmeta().custom_metadata_map
    vocab={token:i for i,token in enumerate(meta['tokens'].split('|'))}
    return session,vocab,vocab[meta['unk_symbol']],meta['punctuations'].split('|')

def insertions(text):
    path=model_path()
    if path is None or not path.is_file():return None
    # Keep a complete number/Latin word as one model token. Offsets always
    # refer to the untouched original, including spaces and decimal points.
    units=list(re.finditer(r"[A-Za-z0-9]+(?:[.'_-][A-Za-z0-9]+)*|[\u4e00-\u9fff]|[^\s]",text))
    if not units:return {}
    import numpy as np
    with _LOCK:
        session,vocab,unknown,marks=_load(str(path))
        ids=[vocab.get(m.group().lower(),unknown) for m in units]
        labels=[0]*len(ids)
        # Overlapping context avoids turning inference window boundaries
        # into sentence boundaries. Never promote a comma to fit 30 seconds.
        step=400;context=80
        names=[x.name for x in session.get_inputs()]
        types=[np.int64 if 'int64' in x.type else np.int32 for x in session.get_inputs()]
        for start in range(0,len(ids),step):
            lo=max(0,start-context);hi=min(len(ids),start+step+context)
            x=np.asarray([ids[lo:hi]],dtype=types[0]);length=np.asarray([hi-lo],dtype=types[1])
            result=session.run(None,{names[0]:x,names[1]:length})[0].argmax(axis=-1)[0]
            stop=min(start+step,len(ids))
            labels[start:stop]=[int(v) for v in result[start-lo:stop-lo]]
    edits={}
    for unit,label in zip(units,labels):
        mark=marks[label]
        if mark in ('，','。','？','、'):edits[unit.end()]=mark
    tail=units[-1].end()
    if edits.get(tail) not in ('。','？'):edits[tail]='。'
    return edits
