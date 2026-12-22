"""A whole-video shot budget, shared across generation segments."""
from balanced_segments import sentences,weighted_count


AUTO_CUT_REASON='按时长安排两个完整镜头，整句结束后到另一处实际区域，省略中间路程；不是原地换角度'


def target_for_duration(seconds):
 return max(1,int(seconds/20+.5))


def apply_default(task,manual_continuous=()):
 """Rebalance automatic cuts while keeping submitted and manually set shots."""
 import tour,tour_continuity,tour_shot_route
 segments=task.get('segments',[])
 adaptive=tour.config(task)['shot_pacing']=='adaptive'
 budget=max(len(segments),target_for_duration(sum(s['duration'] for s in segments)))
 eligible=[]
 for segment in segments:
  data=segment['tour']
  if tour_shot_route.frozen(segment):continue
  auto_cut=data.get('cut_policy')=='reframe' and data.get('cut_reason')==AUTO_CUT_REASON
  end=data.get('shot_end_area') if auto_cut else ''
  if auto_cut:data.update(cut_policy='continuous',shot_end_area='',cut_reason='')
  if not adaptive or segment['index'] in manual_continuous:continue
  if data.get('cut_policy','continuous')!='continuous' or data.get('movement')=='walk' or segment['duration']<12:continue
  if len(partition(segment['text'],2,segment['duration']))!=2:continue
  end=end or tour_shot_route.choose(task,segment)
  if end:eligible.append((segment,end))
 existing=sum((len(s.get('tour',{}).get('shots',[])) or tour_continuity.shot_count(s))
              if tour_shot_route.frozen(s) else tour_continuity.shot_count(s) for s in segments)
 for segment,end in sorted(eligible,key=lambda row:(-row[0]['duration'],row[0]['index']))[:max(0,budget-existing)]:
  segment['tour'].update(cut_policy='reframe',shot_end_area=end,cut_reason=AUTO_CUT_REASON)


def partition(text,count,duration):
 parts=sentences(text)
 if count<=1 or len(parts)<=1:return [text]
 weights=[weighted_count(p) for p in parts];total=sum(weights)
 prefix=[0]
 for w in weights:prefix.append(prefix[-1]+w)
 # Choose sentence boundaries near an even duration. Reject tiny insert shots.
 for k in range(min(count,len(parts)),1,-1):
  dp={(0,0):(0,[])}
  for used in range(1,k+1):
   for end in range(used,len(parts)+1):
    candidates=[]
    for start in range(used-1,end):
     previous=dp.get((used-1,start))
     if previous is None:continue
     seconds=duration*(prefix[end]-prefix[start])/max(1,total)
     if seconds<6:continue
     candidates.append((previous[0]+(seconds-duration/k)**2,previous[1]+[end]))
    if candidates:dp[used,end]=min(candidates,key=lambda row:row[0])
  found=dp.get((k,len(parts)))
  if found:
   groups=[];start=0
   for end in found[1]:groups.append(''.join(parts[start:end]));start=end
   return groups
 return [text]

def summary(task):
 import tour,tour_continuity,tour_shot_route
 segments=task.get('segments',[]);total=sum(s['duration'] for s in segments)
 adaptive=tour.config(task)['shot_pacing']=='adaptive'
 wanted=target_for_duration(total) if adaptive and segments else len(segments)
 planned=sum((len(s.get('tour',{}).get('shots',[])) or 1) if tour_shot_route.frozen(s) else
             len(tour_continuity.shots(task,s)) if s.get('tour') else 1 for s in segments)
 note=('自动规划按每分钟 3 个镜头分配，切镜放在完整句子之后。' if adaptive else
       '连续长镜头模式默认每个生成片段一个镜头。')
 warning=''
 if segments and planned!=wanted:
  warning=f'本片目标 {wanted} 镜，当前 {planned} 镜。镜头数取决于台词句界、原有分镜与可用换景区域。'
 return {'duration':total,'target':wanted,'planned':planned,'generation_segments':len(segments),'note':note,'warning':warning}
