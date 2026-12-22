"""One high resolution anchor, followed by low-cost draft clips."""
FIRST={'model':'即梦 Seedance 2.5','resolution':'720P','aspect':'9:16','reference_mode':'全能参考'}
FOLLOWING={'model':'即梦 Seedance 2.5 (样片模式)','resolution':'480P','aspect':'9:16','reference_mode':'全能参考'}

def generation_profile(index,task=None):
    if not isinstance(index,int) or index<0:raise ValueError('无效分段序号')
    return dict(FOLLOWING if task and task.get('production_mode')=='tour' else FIRST if index==0 else FOLLOWING)

def selected_choice(label,text,choice):
    # The regular name is a prefix of the draft and Flash model names.
    compact=lambda s:''.join(s.split()).replace('（','(').replace('）',')')
    return compact(text)==compact(choice) if label=='模型' else choice in text
