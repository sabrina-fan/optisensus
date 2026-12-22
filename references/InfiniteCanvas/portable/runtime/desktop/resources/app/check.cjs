const fs = require('node:fs');
const path = require('node:path');
const run = require('node:util').promisify(require('node:child_process').execFile);
const {setTimeout: delay} = require('node:timers/promises');

module.exports = async ({web,root,home,env,node,note,origin,demo}) => {
  if (new URL(web.getURL()).origin !== origin) throw Error('登录页未启动');
  let ready = false;
  for (let i=0;i<100;i++) {
    if (await web.executeJavaScript(`document.body.innerText.includes('设置管理员密码')`)) { ready=true;break; }
    await delay(200);
  }
  if (!ready) throw Error('首次启动的管理员设置页未就绪');
  note('通过  账号服务、桌面窗口、首次登录页。未更改现有账号。');
  const need = file => {if (!fs.statSync(path.join(root,file)).size) throw Error('文件不完整 '+file);};
  for (const file of ['web/public/director/index.html','web/public/popost/morning.mp4','data/script-video/04.mp4',
                      'web/public/hypit/interview-remake.mp4','web/.next/BUILD_ID']) need(file);
  note('通过  导演台、画布页面和本机示例文件。');
  if (demo) {note('当前为离线演示版。仅供打开工程与已有视频。');return;}
  need('data/popost-depth/video_depth_anything_vits.pth');
  const options = {env,cwd:home,windowsHide:true,timeout:120000};
  await run(node,['--version'],options);
  await run(path.join(root,'runtime/media/ffmpeg.exe'),['-version'],options);
  await run(path.join(root,'runtime/media/ffprobe.exe'),['-version'],options);
  note('通过  本机视频工具。');
  const script=path.join(root,'desktop/popost/depth.py');
  await run(path.join(root,'runtime/python/python.exe'),['-I','-B','-c',
    'import sys,runpy; m=runpy.run_path(sys.argv[1]); m["model"](); import torch; assert not torch.version.cuda',script],options);
  note('通过  CPU 深度模型已加载，无需独立显卡。自检不生成视频。');
};
