"""Open Studio's own persistent research browser; never read or export login data."""
from pathlib import Path
import os
import subprocess
from urllib.parse import quote
import webbrowser


SOURCES = {
    'wechat': {'name':'微信视频号搜索（免费）', 'kind':'desktop',
               'note':'直接搜索视频号；需要微信登录及电脑使用授权。'},
    'admuse': {'name':'腾讯妙思 · 视频号广告参考', 'kind':'web',
               'url':'https://admuse.qq.com/#/idea',
               'note':'部分榜单可免费查看，更多内容需登录，以账号实际权限为准。广告榜单分数不代表销量。'},
    'douyin': {'name':'抖音网页版（免费搜索）', 'kind':'web',
               'url':'https://www.douyin.com/',
               'note':'在抖音网页查看公开搜索结果和视频详情。遇到登录或验证时，打开对标网页由本人处理。'},
}


def source_for(book):
    source = book.get('researchSource', 'wechat')
    if source not in SOURCES:
        raise ValueError('请选择有效的对标来源。')
    return source


def douyin_executable():
    root = Path(__file__).resolve().parent.parent
    return root/'CY·Studio.exe'


def open_external_douyin(keyword):
    url='https://www.douyin.com/search/'+quote(keyword, safe='')+'?type=general'
    if not webbrowser.open(url, new=2):
        raise ValueError('未能打开系统浏览器。')
    return {'source':'douyin','state':'opening','message':'已在系统浏览器打开抖音搜索，可用该浏览器已有的登录状态。'}


def open_window(source, keyword=''):
    if source not in ('admuse', 'douyin'):
        raise ValueError('微信视频号搜索请在微信客户端中使用。')
    root = Path(__file__).resolve().parent.parent
    executable = douyin_executable() if source == 'douyin' else root/'CY·Studio.exe'
    if os.name != 'nt' or not executable.is_file():
        raise ValueError('请从本机 CY·Studio 桌面版打开对标网页。')
    argv = [str(executable), '--book-research', source]
    if source == 'douyin' and keyword:
        argv.append(keyword)
    subprocess.Popen(argv, cwd=root,
                     creationflags=subprocess.CREATE_NO_WINDOW)
    return {'source':source, 'state':'opening',
            'message':'已请求打开'+('抖音' if source == 'douyin' else '腾讯妙思')+'网页。网页需要登录时，请在窗口内自行完成；登录状态保存在本机。'}
