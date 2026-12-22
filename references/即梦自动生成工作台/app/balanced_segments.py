"""Fill clips up to 30 seconds with complete sentences, never token cuts."""
import math
import re


def weighted_count(text):
    return len(re.findall(r'[\u4e00-\u9fff]|[A-Za-z0-9]+', text))


def sentences(text):
    # Commas/colons are not sentence boundaries. Keep closing quotes and
    # following whitespace with the complete sentence. Do not split decimals.
    ending = re.compile(r'''(?:[。！？!?]+|\.(?=\s|$)|\n+)[”’」』）》)\]"']*[ \t\r\n]*''')
    parts, start = [], 0
    for match in ending.finditer(text):
        part = text[start:match.end()]
        if weighted_count(part):parts.append(part)
        elif parts:parts[-1] += part
        else:continue
        start = match.end()
    if start < len(text):
        tail = text[start:]
        if weighted_count(tail):parts.append(tail)
        elif parts:parts[-1] += tail
    return parts


def _pack(parts, capacity):
    chunks, pending, words = [], '', 0
    for sentence in parts:
        length = weighted_count(sentence)
        if pending and words + length > capacity + 1e-6:
            chunks.append((pending, words))
            pending, words = '', 0
        pending += sentence
        words += length
    if pending:chunks.append((pending, words))
    return chunks


def _compact_ending(chunks, parts, rate, ceiling, limit):
    """Avoid paying for one closing sentence with at most a gentle pace lift."""
    if len(chunks)<2 or len(sentences(chunks[-1][0]))!=1:
        return chunks, rate, False
    combined = chunks[-2][1] + chunks[-1][1]
    # Prefer changing only the final clip, leaving the earlier delivery intact.
    if combined <= ceiling * limit + 1e-6:
        return chunks[:-2]+[(chunks[-2][0]+chunks[-1][0],combined)], rate, True
    # Otherwise redistribute whole sentences across the full script. Find the
    # smallest integer capacity that removes a clip; no splitting or deletion.
    low, high = math.floor(rate*limit)+1, math.floor(ceiling*limit+1e-6)
    target = len(chunks)-1
    if high<low or len(_pack(parts,high))>target:return chunks, rate, False
    while low<high:
        mid=(low+high)//2
        if len(_pack(parts,mid))<=target:high=mid
        else:low=mid+1
    repacked = _pack(parts,low)
    if len(sentences(repacked[-1][0]))==1:return chunks, rate, False
    return repacked, low/limit, True


def split_script(text, seconds=30, speed=6.3, total_seconds=None):
    text = text.strip()
    speed = float(speed)
    limit = int(seconds)
    if not text or not weighted_count(text):
        raise ValueError('请先输入或提取口播文案')
    if not 5 <= limit <= 30 or not math.isfinite(speed) or not 2 <= speed <= 9:
        raise ValueError('每段最多5—30秒，语速2—9字/秒')
    raw_total = weighted_count(text) / speed if total_seconds is None else float(total_seconds)
    if not math.isfinite(raw_total) or not 0 < raw_total <= 6000:
        raise ValueError('预计总时长须大于0且不超过6000秒')
    words = weighted_count(text)
    if math.ceil(raw_total / limit) > words:
        raise ValueError('文案太短，无法按指定总时长自然分段，请缩短总时长')
    # Core supplies a calibrated natural/reference pace. Pack whole sentences
    # in order; move the next sentence intact if it would exceed 30 seconds.
    rate = max(speed*.88,min(words/raw_total,speed*1.12))
    capacity = rate * limit
    parts = sentences(text)
    for number, sentence in enumerate(parts, 1):
        length = weighted_count(sentence)
        if length > capacity + 1e-6:
            needed = math.ceil(length / rate - 1e-6)
            raise ValueError(f'第{number}句按当前语速约需{needed}秒，超过{limit}秒上限。为避免切断整句话，请在完整意思结束处补句号或换行，或缩短这句话；不会在逗号或句中强行切开。句子开头：{sentence.strip()[:32]}')
    chunks = _pack(parts,capacity)
    # At most 8% above the planned/reference pace, always within the existing
    # 12% natural pace ceiling. A long closing sentence must never force a rush.
    ceiling = min(rate*1.08, speed*1.12)
    original_count = len(chunks)
    chunks, delivery_rate, compacted = _compact_ending(chunks,parts,rate,ceiling,limit)
    # Rescue short internal clips left between long, indivisible sentences.
    # Try a gentle local pace lift first, then move a whole neighbouring sentence.
    chunks=list(chunks)
    adjusted=False
    for i in range(len(chunks)-2,0,-1):
        if i>=len(chunks)-1 or chunks[i][1]>=rate*8:
            continue
        neighbours=[j for j in (i-1,i+1) if chunks[j][1]+chunks[i][1]<=ceiling*limit+1e-6]
        if neighbours:
            j=min(neighbours,key=lambda j:chunks[j][1])
            a=min(i,j)
            chunks[a:a+2]=[(chunks[a][0]+chunks[a+1][0],chunks[a][1]+chunks[a+1][1])]
            adjusted=True
            continue
        choices=[]
        for a in (i-1,i):
            pair=sentences(chunks[a][0]+chunks[a+1][0])
            for k in range(1,len(pair)):
                left,right=''.join(pair[:k]),''.join(pair[k:])
                counts=weighted_count(left),weighted_count(right)
                if min(counts)>chunks[i][1] and max(counts)<=rate*limit:
                    choices.append((abs(counts[0]-counts[1]),a,[(left,counts[0]),(right,counts[1])]))
        if choices:
            _,a,replacement=min(choices,key=lambda row:row[0])
            chunks[a:a+2]=replacement
    result=[]
    for i,(part,length) in enumerate(chunks):
        part_rate = max(delivery_rate,length/limit) if compacted or adjusted else rate
        duration=max(5,min(limit,math.floor(length/part_rate+.5)))
        # Rounding seconds must not push the actual delivery past the
        # comfortable pace ceiling, especially after a short target clamp.
        duration=max(duration,math.ceil(length/(ceiling if compacted else speed*1.12)-1e-6))
        result.append({'index':i+1,'text':part,'duration':duration,
                       'speech_rate':round(length/duration,2),
                       'status':'draft','cost':0,'file':None})
    if compacted:result[-1]['ending_compaction']={'original_segments':original_count,'base_rate':round(rate,4),'max_rate':round(ceiling,4)}
    return result
