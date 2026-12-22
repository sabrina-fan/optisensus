"""Budget estimates with explicit provenance; only page quotes permit spending."""
import math
import hashlib
import json
from functools import lru_cache
from pathlib import Path
from generation_profile import generation_profile
from shooting import REFERENCE_VERSION


def quote_signature(task,index):
    segment=task['segments'][index]
    fields={key:task.get(key) for key in ('wardrobe','scene','shooting_mode','asset_revision','assets','production_mode','tour_settings','tour_plan_version')}
    fields['segment']={key:segment.get(key) for key in ('text','duration','prompt','tour')}
    fields['generation']=generation_profile(index,task)
    fields['reference_version']=REFERENCE_VERSION
    fields['prompt_rules']='20261207-short-rules-protected-content-v12'
    if task.get('production_mode')=='tour':fields['person_transform']=__import__('portrait_reference').VERSION
    if index and task.get('production_mode')!='tour':fields['first_file']=task['segments'][0].get('file')
    return hashlib.sha256(json.dumps(fields,sort_keys=True,ensure_ascii=False).encode('utf8')).hexdigest()

VERIFIED_PRICING = {
    'model':'即梦 Seedance 2.5 (样片模式)', 'resolution':'480P',
    'mode':'全能参考', 'quantity':1, 'observed_at':'2026-12-02',
    'source':'即梦已登录页面，音频＋图片参考：24秒216/288积分，30秒270/360积分',
    'samples':{'24':[216,288],'30':[270,360]},
}

FIRST_PRICING = {
    'model':'即梦 Seedance 2.5', 'resolution':'720P',
    'mode':'全能参考', 'quantity':1, 'observed_at':'2026-12-03',
    'source':'即梦已登录页面，720P音频＋图片参考：24秒当前480积分、划线原价624积分；首段人物视频参考可能有不同优惠，提交前再次核价',
    'samples':{'24':[480,624]},
}

def positive(value):
    return isinstance(value,(int,float)) and not isinstance(value,bool) and math.isfinite(value) and value>0

@lru_cache(maxsize=256)
def asset_digest(path,size,mtime):
    with open(path,'rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()

def pricing_context(task,folder):
    """Match the actual reference bytes, never just a filename or library label."""
    assets=task.get('assets',{});folder=Path(folder).resolve();refs={}
    for role in ('person','voice','product_reference','location_reference'):
        if role.endswith('_reference') and task.get('production_mode')!='tour':continue
        name=assets.get(role)
        if not name:
            if role in ('person','voice'):return None
            continue
        path=(folder/name).resolve()
        if not path.is_relative_to(folder):return None
        try:
            stat=path.stat();refs[role]=asset_digest(str(path),stat.st_size,stat.st_mtime_ns)
        except OSError:return None
    result={'mode':task.get('production_mode') or 'continuous','references':refs,'reference_version':REFERENCE_VERSION}
    if task.get('production_mode')=='tour':result['person_transform']=__import__('portrait_reference').VERSION
    return result

def pricing_observations(task,data):
    """Most recent matching task's effective quotes; list prices are never used."""
    data=Path(data);context=pricing_context(task,data/'tasks'/task['id'])
    if context is None:return []
    candidates=[(task,data/'tasks'/task['id'])]
    others=[]
    paths=list((data/'tasks').glob('*/task.json'))+list((data/'tasks').glob('*/history/*/task.json'))
    for path in paths:
        if path==data/'tasks'/task['id']/'task.json':continue
        try:others.append((json.loads(path.read_text('utf8')),path.parent))
        except (OSError,ValueError):continue
    candidates+=sorted(others,key=lambda item:item[0].get('updated',''),reverse=True)
    observations=[];seen=set()
    for candidate,folder in candidates:
        if (candidate.get('production_mode') or 'continuous')!=context['mode']:continue
        # Legacy continuous tasks may have used a different reference scheme.
        if candidate is not task and context['mode']!='tour' and not any(s.get('pricing_context') for s in candidate.get('segments',[])):continue
        if pricing_context(candidate,folder)!=context:continue
        batch=[]
        for index,segment in enumerate(candidate.get('segments',[])):
            if not positive(segment.get('cost')) or not segment.get('generation'):continue
            if not segment.get('file') and segment.get('status') not in ('submitted','submitting','uncertain'):continue
            if segment.get('pricing_context',context)!=context:continue
            batch.append({'duration':segment['duration'],'cost':segment['cost'],'generation':segment['generation'],
                          'source':'同素材任务有效报价记录 '+candidate.get('updated','')[:10]})
        checked=candidate.get('preflight') or {};idx=checked.get('index')
        if isinstance(idx,int) and 0<=idx<len(candidate.get('segments',[])) and positive(checked.get('cost')) and checked.get('signature')==quote_signature(candidate,idx):
            batch.append({'duration':candidate['segments'][idx]['duration'],'cost':checked['cost'],'generation':generation_profile(idx,candidate),'source':'最近检查的页面有效报价 '+checked.get('checked_at','')})
        profiles={json.dumps(o['generation'],sort_keys=True) for o in batch}
        observations += [o for o in batch if json.dumps(o['generation'],sort_keys=True) not in seen]
        seen.update(profiles)
    return observations

def observed_estimate(seconds,profile,observations):
    samples=[o for o in observations if o['generation']==profile and positive(o.get('cost')) and positive(o.get('duration'))]
    if not samples:return None
    exact=next((s for s in reversed(samples) if s['duration']==seconds),None)
    if exact:return math.ceil(exact['cost']),exact['source']+'；同秒数估算，提交前重新核价'
    # A fixed reference charge is learned only when multiple real quotes agree.
    ordered=sorted(samples,key=lambda s:s['duration']);a,b=ordered[0],ordered[-1]
    if b['duration']!=a['duration']:
        rate=(b['cost']-a['cost'])/(b['duration']-a['duration']);fixed=a['cost']-rate*a['duration']
        if rate>0 and fixed>=0 and all(abs(s['cost']-(rate*s['duration']+fixed))<.01 for s in samples):
            return math.ceil(rate*seconds+fixed),b['source']+f'；按{len(samples)}条有效报价推算（含同素材固定费用），提交前重新核价'
    nearest=min(samples,key=lambda s:abs(s['duration']-seconds))
    return math.ceil(seconds*nearest['cost']/nearest['duration']),nearest['source']+'；按相近时长实际报价折算，参考素材费用可能有偏差'

def estimate_credits(task, pricing=None, observations=None):
    pricing=pricing or VERIFIED_PRICING
    rows=[];remaining_low=0;remaining_high=0;uncertain=False
    for index,segment in enumerate(task.get('segments',[])):
        profile=generation_profile(index,task)
        row_pricing=FIRST_PRICING if index==0 and task.get('production_mode')!='tour' else pricing
        samples=row_pricing['samples']
        low_rate=max(float(p[0])/int(sec) for sec,p in samples.items())
        seconds=int(segment['duration'])
        known=samples.get(str(seconds))
        # Each legacy sample is [effective price, crossed-out original price].
        # Both display bounds now mean expected effective spend only.
        low=high=math.ceil(known[0]) if known else math.ceil(seconds*low_rate)
        basis=profile['resolution']+('有效报价同秒数样本估算' if known else '有效报价样本单价推算')+'；尚未核对本次素材费用'
        observed=observed_estimate(seconds,profile,observations or [])
        if observed:low=high=observed[0];basis=observed[1]
        existing=bool(segment.get('file'))
        submitted=segment.get('status') in ('submitted','submitting','uncertain')
        checked=task.get('preflight') or {}
        checked_cost=checked.get('cost')
        live_quote=(checked.get('index')==index and checked.get('signature')==quote_signature(task,index)
                    and isinstance(checked_cost,(int,float)) and not isinstance(checked_cost,bool)
                    and math.isfinite(checked_cost) and checked_cost>0)
        if live_quote:low=high=math.ceil(checked_cost)
        recorded_cost=segment.get('cost')
        if (existing or submitted) and positive(recorded_cost):low=high=math.ceil(recorded_cost)
        elif existing:low=high=0
        uncertain=uncertain or submitted
        rows.append({'index':segment['index'],'duration':seconds,'low':low,'high':high,'generation':profile,'recorded_generation':segment.get('generation'),
                     'remaining_low':0 if existing or submitted else low,
                     'remaining_high':0 if existing or submitted else high,
                     'basis':'已下载，无需再次生成；按有效报价记录显示，导入片段不新增积分' if existing else '已提交或待核对，不重复计入后续费用' if submitted else '最近检查的当前有效报价（'+checked.get('checked_at','')+'）；提交前再次核价' if live_quote else basis})
        if not existing and not submitted:remaining_low+=low;remaining_high+=high
    spent=int(task.get('spent',0))
    return {'low':spent+remaining_low,'high':spent+remaining_high,
            'reserved':spent,'remaining_low':remaining_low,'remaining_high':remaining_high,
            'suggested_budget':spent+remaining_high,'budget':int(task.get('budget',0)),
            'shortfall':max(0,spent+remaining_high-int(task.get('budget',0))),
            'rows':rows,'pricing':pricing,'first_pricing':FIRST_PRICING,'uncertain':uncertain,
            'note':'仅按预计实际消耗的有效积分估算，不计划线原价。优先当前页面报价，再用同素材扣费报价记录推算；未知素材费用、优惠变化或重生成另计。已预留不是账户扣款凭证，提交前再次核价，预算不足则暂停。'}
