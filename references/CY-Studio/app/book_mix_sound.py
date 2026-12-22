"""Bind the final mixed BookAuto layout to scene-local foley anchors.

The rendered animation, not the topic of the narration, owns these timings.
book_foley still handles real footage, profile, global spacing and clip selection.
"""
import re


# Headline / BookHero: anchors in local Remotion frames, not percentages of a shot.
_HERO = {
    'paper': ((3, 'swipe', '标题上移'), (13, 'underline', '手写标题划线')),
    'prism': ((7, 'snap', '开场取景锁定'),),
    'ledger': ((3, 'paper', '小票展开'), (11, 'underline', '票面划线')),
    'stride': ((2, 'swipe', '问题滑入'), (12, 'select', '回答气泡就位')),
    'swiss': ((4, 'swipe', '标题色块展开'),),
    'comic': ((5, 'swipe', '漫画爆框弹入'),),
    'film': ((5, 'swipe', '胶片字幕展开'),),
    'blueprint': ((4, 'stroke', '蓝图中线描绘'),),
    'terminal': ((4, 'key', '终端标题显现'),),
    'collage': ((2, 'paper', '拼贴纸入画'), (10, 'underline', '拼贴标题划线')),
    'archive': ((4, 'paper', '档案夹上移'),),
    'kinetic': ((4, 'swipe', '两行标题交错滑入'),),
    'news': ((4, 'swipe', '标题条横向展开'),),
    'magazine': ((4, 'paper', '封面标题移入'),),
    'sticky': ((4, 'paper', '便签落下'),),
    'route': ((3, 'stroke', '描出路线'),),
    'minimal': ((4, 'paper', '标题纸卡入画'),),
    'compare': ((5, 'swipe', '对比双栏展开'),),
    'neon': ((6, 'toggle', '灯牌亮起'),),
    'sketch': ((8, 'underline', '板书标题划线'),),
}
_CLASSIC = {'paper', 'prism', 'ledger', 'stride'}
_PAPER = {'paper', 'ledger', 'collage', 'sticky', 'archive', 'magazine'}
_CHART = {
    'dog': ((7, 'circle', '圈出胸围'), (19, 'select', '胸围箭头落定')),
    'lace': ((6, 'cloth', '鞋带展开'), (18, 'tap', '标出鞋带两端')),
    'ruler': ((4, 'underline', '沿刻度比量'), (16, 'toggle', '尺上定位')),
}
_LONG = {'stroke', 'underline', 'circle', 'cross', 'type', 'flip', 'paper', 'cloth'}


def _diagram(layout, rows, active, enter):
    if not rows:
        return
    # Diagram reveals a row every four frames; Rows has a six-frame stagger.
    if enter:
        if layout in _PAPER:
            yield 2, 'paper', '讲解纸卡入画'
        elif layout == 'route':
            yield 2, 'stroke', '绘制步骤连线'
        else:
            yield 2, 'swipe', '讲解卡滑入'
    if type(active) is not int or not 0 <= active < len(rows):
        return
    if layout == 'ledger':
        yield 10 + 6 * active, 'stroke', '小票重点打勾'
    elif layout == 'sketch':
        yield 10 + 4 * active, 'underline', '划出讲解重点'
    else:
        frame = 11 + 6 * active if layout in _CLASSIC else 10 + 4 * active
        yield frame, 'select', '重点行就位'


def _action(scene, layout):
    kind, effect, text = scene.get('kind'), scene.get('effect'), scene.get('text') or ''
    if kind == 'ai':
        if effect == 'type':
            # Ask uses the original scene length when calculating its send pulse.
            yield 5, 'type', '输入提问'
            yield max(20, min(31, scene['to'] - scene['from'] - 7)), 'send', '发送提问'
        elif re.search('拍法|镜头|玩法', text):
            if layout in _CLASSIC:
                yield 4, 'swipe', '分镜卡滑入'
                yield 18, 'select', '第三张卡片展开'
            else:
                yield from _diagram(layout, range(3), 1, True)
        else:
            if effect == 'swipe':
                yield 3, 'swipe', '提问框滑入'
            yield 8 if effect == 'tap' else 15, 'send', '发送提问'
    elif kind == 'phone':
        if re.search('左下角|点击下方|点下方|下方链接', text):
            yield 8, 'tap', '链接点击波纹'
        elif re.search('发布|发视频', text):
            yield 8, 'publish', '发布视频'
        elif re.search('小黄车|挂车|挂商品|上架', text):
            yield 8, 'toggle', '挂上商品'
        else:
            yield 8, 'tap', '选择商品'
    elif kind == 'review':
        if layout in {'archive', 'comic', 'collage', 'route', 'sketch', 'kinetic', 'sticky'}:
            focus = 2 if re.search('卖不出去|商品|下单', text) else int(bool(re.search('原因|复盘', text)))
            yield from _diagram(layout, range(3), focus, False)
        else:
            yield 8, 'select', '定位复盘项'


def _page(scene, previous, layout):
    clock = scene.get('pageClock') or 0
    same = bool(scene.get('page') and scene['page'] == previous.get('page')
                and (previous.get('mix') or {}).get('role') == 'page')
    box = scene.get('box')
    table = scene.get('bookTable') and box and abs(box[1] - .178) < .003
    lines = scene.get('readingLines') or scene.get('lineMarks')
    duration = scene.get('pageDuration') or scene['to'] - scene['from']
    ink_at = round(18 * max(.35, min(1., duration / 34)))
    # On a short insert, favor the visible marking over an entrance swish.
    if not clock and not same and not table and (not lines or ink_at >= 11):
        if scene.get('effect') == 'flip' and previous.get('page'):
            yield 6, 'flip', '翻到下一页'
        else:
            yield 3, 'paper', '书页展开'
    # A line can begin in the next narration slice. Subtract the shared clock
    # instead of restarting an underline every time the speech is split.
    if lines:
        # If the previous slice had <5 frames for this mark it was discarded;
        # the same stroke is still being drawn at the first frame after the cut.
        if ink_at - clock > -5:
            yield max(0, ink_at - clock), 'underline', '划出原书短句'
    elif not clock and box and (not same or previous.get('box') != box):
        if table:
            yield 10, 'circle' if scene.get('effect') == 'circle' else 'underline', '标出表格重点'
        elif scene.get('bookMethod') and re.search('评论|截图|往前翻|前一页|整理出|发给|详细步骤', scene.get('text') or ''):
            yield 6 if same else 16, 'stroke', '标记操作步骤'
        elif box[3] < .115:
            yield 10 if same else 16, 'underline', '划出原文重点'
        elif layout in {'prism', 'terminal', 'neon', 'blueprint'}:
            yield 12 if same else 18, 'focus', '书页局部合焦'
        else:
            yield 10 if same else 16, 'stroke', '描出原文选框'


def _anchors(scene, previous, role, layout, hold):
    last = (previous.get('mix') or {}).get('role')
    if role == 'hero' and last != 'hero':
        yield from _HERO.get(layout, ())
    elif role == 'page':
        yield from _page(scene, previous, layout)
    elif role == 'explain':
        spec = scene.get('explain')
        if not isinstance(spec, (list, tuple)) or len(spec) < 4:
            return
        _, rows, mode, active = spec[:4]
        if mode in _CHART:
            yield from _CHART[mode]
        else:
            yield from _diagram(layout, rows, active, last != 'explain' and hold >= 27)
    elif role == 'action':
        yield from _action(scene, layout)
    elif role == 'focus':
        yield (7, 'snap', '快门锁定') if scene.get('effect') == 'snap' else (8, 'focus', '取景框合焦')
    elif role == 'cross':
        # The two strokes overlap at f8; accent the second at the intersection.
        yield 4, 'cross', '画叉起笔'
        yield 12, 'cross', '交叉收笔'
    elif role == 'link':
        yield 3, 'stroke', '绘制链接箭头'
        yield 12, 'tap', '箭头落点波纹'
    elif role == 'label' and last != 'label':
        yield 3, 'paper' if layout in _PAPER else 'swipe', '书签滑入'


def apply(plan):
    """Replace provisional beats in place after the model's wording is validated."""
    scenes = plan['scenes']
    for index, scene in enumerate(scenes):
        mix = scene.get('mix') or {}
        role = mix.get('role')
        if not role:
            continue  # Legacy free designs retain their authored timing.
        previous = scenes[index - 1] if index else {}
        layout = mix.get('layout') or (plan.get('mix') or {}).get('home')
        length = scene['to'] - scene['from']
        start = max(0, mix.get('at', 0))
        end = min(length, start + mix.get('hold', length))
        original = scene.get('freeBeats', ())
        beats = scene['freeBeats'] = []
        if scene.get('proof') or role in ('clean', 'proof') or end <= start:
            continue
        if role == 'insert':
            # The submitted frame is already relative to the shot, not the insert.
            anchors = ((b['at'], b['kind'], b['label']) for b in original)
        else:
            anchors = ((start + frame, kind, label) for frame, kind, label in
                       _anchors(scene, previous, role, layout, end - start) if frame >= 0)
        for at, kind, label in anchors:
            if at < start or end - at < (5 if kind in _LONG else 2):
                continue
            if beats and at - beats[-1]['at'] < .25 * plan.get('fps', 30):
                continue
            beats.append(dict(at=at, kind=kind, label=label))
    return plan
