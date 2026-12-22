"""Local book narration mix, with a frozen action-sound selection and music.

prepare(conf, folder, data, scenes, progress, cancel=None, profile='natural') -> Path
folder: job root (remotion/public/soundtrack.m4a is the original narration).
scenes: a sequence of {from,to,kind,effect,...} in frames, with optional
`actions: [{frame,kind,duration}]` (absolute frame, duration in frames).
Also accepts flat action entries. Output remotion/auto-mix.m4a.
"""
import json
from pathlib import Path
import sys
import tempfile

ASSETS = Path(__file__).resolve().parent / 'book_sound_assets'
RATE = 48000
if __name__=='__main__':sys.path.insert(0,str(Path(__file__).resolve().parent))
import book_sound_library as library


def prepare(conf, folder, data, scenes, progress, cancel=None, profile='natural', *, muted=(), original=None, selection=None):
    """Run NumPy in Studio's local ASR environment, independently of the server."""
    import engine
    folder = Path(folder).resolve()
    voice = folder/'remotion'/'public'/'soundtrack.m4a'
    master = folder/'remotion'/'auto-mix.m4a'
    if cancel and cancel():raise ValueError('已停止混音。')
    if profile not in ('natural','soft','off'):raise ValueError('无效的动作音效设置。')
    if (not data.get('musicSpec') and not (ASSETS/'cat-walk.mp3').is_file()) or (profile!='off' and not library.INDEX.is_file()):return voice
    if selection is None:selection=library.plan(scenes,data['fps'],data['frames'],profile)
    progress('混合口播和配乐' if profile=='off' else '根据口播和画面混音 · '+str(len(selection['cues']))+' 个动作落点')
    with tempfile.TemporaryDirectory(dir=folder,prefix='book-audio-') as tmp:
        temp = Path(tmp)
        request = dict(asrDeps=str(conf['asrDeps']),ffmpeg=str(conf['ffmpeg']),voice=str(voice),
                       fps=int(data['fps']), frames=int(data['frames']), scenes=scenes, soundProfile=profile,
                       selection=selection,musicSpec=data.get('musicSpec'),muted=list(muted), original=str(original) if original else None)
        engine.write(temp/'mix.json',request)
        engine.run([conf['python'], '-I', '-X', 'utf8', '-B', __file__,temp/'mix.json'],
                   folder/'mix.log',timeout=900,cancel=cancel)
        if cancel and cancel():raise ValueError('已停止混音。')
        (temp/'mix.m4a').replace(master)
        (temp/'cues.json').replace(folder/'book-sound.json')
    return master

def cues_for(scenes, fps, frames, profile='natural', search=None):
    return library.plan(scenes,fps,frames,profile,search=search)['cues']


def run_job(req, root):
    import functools, math, re, subprocess
    sys.path.insert(0,req['asrDeps'])
    import numpy as np
    fps=req['fps'];length=req['frames'];n=round(length*RATE/fps)
    profile=req.get('soundProfile','natural')
    selection=req['selection'];cues=selection['cues'] if profile!='off' else []
    muted=set(req.get('muted',()))
    cuts=[(sc['from'],sc['to']) for sc in req['scenes'] if sc.get('from') in muted]
    if cuts:cues=[c for c in cues if not any(a<=c['frame']<b for a,b in cuts)]
    command=[req['ffmpeg'],'-nostdin','-v','error','-y']
    def ff(*args):
        proc=subprocess.run(command+list(map(str,args)),stdin=subprocess.DEVNULL,
                            capture_output=True,timeout=480)
        if proc.returncode:raise ValueError(proc.stderr.decode('utf8','replace')[-500:])
        return proc.stdout
    def amp(d):return 10**(d/20)
    def rms(x):return math.sqrt(float(np.mean(x*x,dtype=np.float64)))
    def samples(t):return round(t*RATE)
    def decode(path,fx,channels=1):
        return np.frombuffer(ff('-i',path,'-vn','-af',fx,'-ar',RATE,'-ac',channels,'-f','f32le','-'),'<f4')
    @functools.lru_cache(None)
    def sample(name,hp,lp):
        return decode(library.LIBRARY/name,f'highpass=f={hp},lowpass=f={lp}')
    # Decode once, retaining the precise original audio clock. Use disk-backed
    # voice and a bounded working set for long books; avoid allocating a full
    # duration stereo mix for each layer and each processing stage.
    voice_file=root/'voice.f32'
    ff('-i',req['voice'],'-vn','-af','highpass=f=53:p=2','-ar',RATE,'-ac',2,'-f','f32le',voice_file)
    voice=np.memmap(voice_file,dtype='<f4',mode='r').reshape(-1,2)
    if abs(len(voice)-n)>samples(.12):raise ValueError('原始配音与分镜时长不一致。')
    block=samples(8)
    energy=sum(np.sum(voice[i:i+block]**2,dtype=np.float64) for i in range(0,len(voice),block))
    if energy<1.e-10:raise ValueError('配音音轨为空。')
    level=math.sqrt(energy/voice.size)
    gain=min(amp(20),amp(-17.8)/level)
    spec=req.get('musicSpec')
    if spec:
        import book_music
        music=book_music.render(spec,RATE,n)
        if music.shape!=(n,2) or not np.isfinite(music).all():raise ValueError('配乐未完整生成。')
        loop=n
    else:
        # Legacy projects must keep their own background, including during shot mutes.
        # Keep a little room for action foley. Music wraps on complete bars, with
        # a short overlap; its middle, speech-heavy frequencies have been recessed.
        music=decode(ASSETS/'cat-walk.mp3','highpass=f=63:p=2,lowpass=f=11700,equalizer=f=2400:t=o:w=2.1:g=-5,equalizer=f=365:t=o:w=1.3:g=-1.9',2).reshape(-1,2).copy()
        bar=240/129;loop=samples(math.floor((len(music)/RATE-.3)/bar)*bar)
        if loop<=0:raise ValueError('伴奏文件异常。')
        size=samples(bar*4)
        marks=[]
        for i in range(0,len(music),size):
            seg=music[i:i+size]
            vol=min(.55,amp(-32.45)/max(.00001,rms(seg)))
            marks.extend([(i+min(samples(.19),len(seg)//4),vol),(i+len(seg)-min(samples(.19),len(seg)//4),vol)])
        for i in range(0,len(music),size):
            seg=music[i:i+size];seg*=np.interp(np.arange(i,i+len(seg)),*zip(*marks))[:,None]
        overlap=samples(.18)
        mixfade=np.linspace(0,1,overlap,dtype='f4')[:,None]
        music[:overlap]=music[loop:loop+overlap]*(1-mixfade)+music[:overlap]*mixfade
        music=music[:loop]
    # Align each recording by its measured transient, not by the WAV/MP3 start.
    def sound(cue):
        key=cue['kind'];name,l,r,peak,db,pan,hp,lp=library.sample(cue)
        wav=sample(name,hp,lp)[samples(l):samples(r)]
        # Shorten long pen recordings without pitching up.
        x=wav[cue['trimSamples']:cue['trimSamples']+cue['end']-cue['start']].copy()
        if len(x)<6:return np.zeros((0,2),dtype='f4')
        attack=min(len(x)//5,samples(.012 if key in ('swipe','paper','flip') else .0015))
        release=min(len(x)//3,samples(.055 if key in ('swipe','paper','flip') else .017))
        x[:attack]*=np.linspace(0,1,attack);x[-release:]*=np.linspace(1,0,release)
        width=min(len(x),samples(.045));sumsq=np.cumsum(np.r_[0,x*x],dtype=np.float64)
        v=math.sqrt(float(np.max(sumsq[width:]-sumsq[:-width]))/width)
        # Round attacks on the foley bus only. One loud click must not take
        # the narration into the master limiter with it.
        ceiling=max(3.6*v,1e-7)
        x=ceiling*np.tanh(x/ceiling)
        x*=min(amp(cue['targetDb'])/max(v,1e-7),amp(-12 if spec and profile=='natural' else -15)/max(np.max(abs(x)),1e-7))
        p=np.linspace(-.16,.16,len(x),dtype='f4') if key in ('paper','flip','swipe','circle','underline') else pan
        return np.column_stack((x*np.sqrt(1-p),x*np.sqrt(1+p)))
    for cue in cues:
        key=cue['kind'];name,l,r,peak,db,*_=library.sample(cue)
        anchor=round(cue['frame']*RATE/fps)
        # Keep the original pitch. Align the acoustic attack, not file start.
        cue['rate']=1.0
        cue['start']=anchor-samples((peak-l)/cue['rate'])
        size=samples((r-l)/cue['rate'])
        if key in library.PEN|{'type'} and cue['duration']>0:
            size=min(size,round(cue['duration']*RATE/fps))
        cue['end']=min(cue['start']+size,round(cue['shotEnd']*RATE/fps))
        first=round(cue['shotStart']*RATE/fps)
        cue['trimSamples']=max(0,first-cue['start'])
        cue['start']=max(first,cue['start'])
        # Keep a soft syllable clear too. A gap in speech never boosts a cue.
        region=voice[max(0,anchor-samples(.10)):anchor+samples(.18)]
        local=20*math.log10(max(1e-7,rms(region)*gain)) if len(region) else -80
        trim=min(4.5,max(0.,(-18-local)*.48))
        # Bring up quiet textures without making short, sharp buttons jump out.
        # Soft is an explicit user choice; leave its previous level intact.
        boost = 3.0 if key in {'tap','select','focus','publish','toggle','send','key','snap'} else 5.0
        accent=max(-3.,min(3.,float(cue.get('accentDb',0))))
        cue['targetDb']=round(db-trim+(-5.5 if profile=='soft' else boost+accent),2)
    # Original mode can come from an older mixer. Keep its actual signal
    # outside the muted shots, crossfading into the voice + music bed inside.
    original=None
    if req.get('original'):
        if profile!='off' or not cuts:raise ValueError('原版混音设置无效。')
        ff('-i',req['original'],'-vn','-ar',RATE,'-ac',2,'-f','f32le',root/'original.f32')
        original=np.memmap(root/'original.f32',dtype='<f4',mode='r').reshape(-1,2)
        if abs(len(original)-n)>samples(.12):raise ValueError('原版音轨时长不符。')
    out=root/'bus.f32'
    fx_peak=0.;music_energy=0.;fx_energy=0.
    with out.open('wb') as stream:
        for i in range(0,n,block):
            end=min(i+block,n);ind=np.arange(i,end);bg=music[ind%loop].copy()
            fade=np.minimum(1.,np.minimum(ind/samples(.18),(n-ind)/min(samples(.8),n//2)))
            bg*=fade[:,None].astype('f4')
            fx=np.zeros_like(bg);duck=np.ones(len(bg),dtype='f4')
            for cue in cues:
                s,e=cue['start'],cue['end']
                if s-samples(.06)>=end or e+samples(.11)<=i:continue
                a=max(s-samples(.06),i);b=min(e+samples(.11),end)
                d1=duck[a-i:b-i]
                dip=.97 if profile=='soft' else ((.61 if cue['kind'] in ('swipe','focus','select') else .79) if spec else .93)
                np.minimum(d1,np.interp(ind[a-i:b-i],[s-samples(.06),s,e,e+samples(.11)],[1,dip,dip,1]),out=d1)
                if s>=end or e<=i:continue
                x=sound(cue);a=max(s,i);b=min(s+len(x),end)
                if b>a:fx[a-i:b-i]+=x[a-s:b-s]
            bed=bg*duck[:,None]
            music_energy+=float(np.sum(bed*bed,dtype='f8'))
            fx_energy+=float(np.sum(fx*fx,dtype='f8'))
            fx_peak=max(fx_peak,float(np.abs(fx).max()))
            mix=bed+fx
            take=voice[i:end];mix[:len(take)]+=take*gain
            if original is not None:
                dry=original[i:end];weight=np.ones(len(dry),dtype='f4')
                ramp=samples(.014)
                for left,right in cuts:
                    x,y=round(left*RATE/fps),round(right*RATE/fps)
                    a=max(x-ramp,i);b=min(y+ramp,i+len(dry))
                    if b<=a:continue
                    w=weight[a-i:b-i]
                    np.minimum(w,np.interp(ind[a-i:b-i],[x-ramp,x,y,y+ramp],[1,0,0,1]),out=w)
                mix[:len(dry)]+=(dry-mix[:len(dry)])*weight[:,None]
            stream.write(mix.astype('<f4',copy=False).tobytes())
    del voice, original
    # Lossy encoding can overshoot a sample limiter. Check the delivered AAC,
    # not just its input. If needed, master from the original bus a second time;
    # never encode an already encoded stream or lower the foley track alone.
    master = root/'mix.m4a'
    correction = 0.
    for attempt in range(3):
        fx = 'aresample=192000,alimiter=limit=0.68:attack=4:release=65:level=false:latency=true,aresample=48000'
        if correction:
            fx += f',volume={correction:.3f}dB'
        ff('-f','f32le','-ar',RATE,'-ac',2,'-i',out,'-af',fx,
           '-c:a','aac','-b:a','320k','-movflags','+faststart',master)
        check = subprocess.run([str(req['ffmpeg']),'-nostdin','-nostats','-hide_banner','-v','info','-xerror',
                                '-i',str(master),'-af','ebur128=peak=true:framelog=verbose','-f','null','-'],
                               stdin=subprocess.DEVNULL,capture_output=True,timeout=480)
        stats = check.stderr.decode('utf8','replace')
        measure = re.search(r'Peak:\s+(-?[0-9.]+) dBFS', stats)
        if check.returncode or not measure:
            raise ValueError('无法核验已编码混音的实际峰值。'+stats[-180:])
        peak_db = float(measure[1])
        if peak_db <= -1.1:
            break
        correction -= peak_db + 2.
    else:
        raise ValueError('混音编码后峰值过高，请检查原音频。')
    result={'soundProfile':profile,'sampleRate':RATE,'fps':fps,'frames':length,'music':spec['title'] if spec else 'Cat Walk / Arulo','musicSpec':spec,
            'selectionVersion':selection['version'],'catalog':selection['catalog'],'search':selection['search'],
            'voiceGainDb':round(20*math.log10(gain),2),'cues':cues,'distinctClips':len({c['clip'] for c in cues}),'onlineHits':sum(int(c['online']) for c in cues)}
    def db(value):return round(20*math.log10(max(value,1e-8)),2)
    result['levels']={'musicRmsDb':db(math.sqrt(music_energy/(2*n))), 'foleyRmsDb':db(math.sqrt(fx_energy/(2*n))),
                      'foleyPeakDb':db(fx_peak), 'voiceRmsDb':db(level*gain),
                      'encodedTruePeakDb':peak_db, 'masterTrimDb':round(correction,2)}
    (root/'cues.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')


if __name__=='__main__':
    file=Path(sys.argv[1])
    run_job(json.loads(file.read_text(encoding='utf-8')),file.parent)
