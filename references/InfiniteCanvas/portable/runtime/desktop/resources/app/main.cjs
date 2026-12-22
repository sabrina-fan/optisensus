const { app, BrowserWindow } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const { randomBytes, randomInt } = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const root = path.resolve(process.resourcesPath, '../../..');
const join = (...parts) => path.join(root, ...parts);
const demo = fs.existsSync(join('runtime/demo-only'));
const checking = process.argv.includes('--self-test');
const hidden = checking || app.commandLine.hasSwitch('no-startup-window');
const report = join('自检结果.txt');
const home = checking ? fs.mkdtempSync(path.join(app.getPath('temp'), 'canvas-check-')) : root;
const data = path.join(home, 'data');
const profile = path.join(data, 'desktop-profile');
const log = path.join(data, 'startup.log');
const node = join('runtime/node/node.exe');
const host = '127.0.0.1';
const children = [];
let win, quitting = false;

function note(line) {
  if (checking) fs.appendFileSync(report, line + '\r\n', 'utf8');
}

function localEnv() {
  const env = {};
  for (const [k,v] of Object.entries(process.env)) {
    if (/^(SystemRoot|WinDir|SystemDrive|ComSpec|ProgramFiles(?:\(x86\))?|ProgramData|PATHEXT|TEMP|TMP|APPDATA|LOCALAPPDATA|USERPROFILE|USERNAME|HOMEDRIVE|HOMEPATH|COMPUTERNAME|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|LANG|TZ|CODEX_HOME|HTTPS?_PROXY|NO_PROXY|ALL_PROXY)$/i.test(k)) env[k] = v;
  }
  const sys = path.join(process.env.SystemRoot, 'System32');
  return {...env, PATH: [join('runtime/node'),join('runtime/python'),join('runtime/media'),sys,
    process.env.SystemRoot,path.join(sys,'WindowsPowerShell/v1.0'),path.join(sys,'Wbem')].join(';'),
    CANVAS_VIDEO_FFMPEG_PATH: join('runtime/media/ffmpeg.exe'), HYPIT_CLI_DIR: join('runtime/hypit'),
    POPOST_CHROME: join('runtime/browser/chrome-headless-shell.exe'), NEXT_TELEMETRY_DISABLED: '1',
    CANVAS_DESKTOP_PORTABLE: '1', PYTHONDONTWRITEBYTECODE: '1', NODE_ENV: 'production',
    HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1'};
}

function free(port=0) {
  return new Promise((resolve, reject) => {
    const socket = net.createServer();
    socket.once('error',reject);
    socket.listen(port,host,() => {
      const chosen = socket.address().port;
      socket.close(() => resolve(chosen));
    });
  });
}

async function webPort() {
  // Keep the same origin for IndexedDB, even after the directory is moved.
  const file = path.join(data, 'desktop-port.txt');
  if (fs.existsSync(file)) {
    const port = Number(fs.readFileSync(file,'utf8').trim());
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('数据目录中的 desktop-port.txt 无效。请从备份恢复。');
    try { return await free(port); }
    catch { throw Error(`本地端口 ${port} 被占用。请关闭占用该端口的程序后重试，以继续使用原有画布。`); }
  }
  for (let i=0; i<20; i++) {
    const port = randomInt(20000,44000);
    try { await free(port); } catch { continue; }
    fs.writeFileSync(file,String(port),{flag:'wx'});
    return port;
  }
  throw Error('无法分配本机端口，请检查网络设置。');
}

function start(file, args, cwd, env) {
  const fd = fs.openSync(log, 'a');
  try {
    const child = spawn(file, args, {cwd,env,windowsHide:true,stdio:['ignore',fd,fd]});
    child.on('error',e => {child.failure = e;});
    children.push(child);
    return child;
  } finally { fs.closeSync(fd); }
}

function stop() {
  quitting = true;
  for (const child of children.splice(0).reverse()) {
    if (child.pid && child.exitCode === null && !child.signalCode) {
      spawnSync(path.join(process.env.SystemRoot,'System32/taskkill.exe'),['/PID',String(child.pid),'/T','/F'],
        {windowsHide:true,stdio:'ignore',timeout:4000});
    }
  }
}

async function ready(child, url, name, status=200) {
  const end = Date.now()+90000;
  do {
    if (quitting || child.failure || child.exitCode !== null) break;
    try {
      const res = await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(2200)});
      await res.body?.cancel();
      if (res.status === status && child.exitCode === null) return;
    } catch {}
    await delay(350);
  } while (Date.now()<end);
  throw Error(name+'启动失败，请检查解压是否完整。详情见 '+log);
}

async function run() {
  const env = localEnv();
  const port = await webPort();
  const origin = `http://${host}:${port}`;
  const key = randomBytes(32).toString('hex');
  const db = path.join(data,'infinite-canvas.db');
  win = new BrowserWindow({width:1440,height:900,minWidth:1024,minHeight:680,title:'无限画布',
    autoHideMenuBar:true,show:!hidden,backgroundColor:'#14161b',icon:join('runtime/desktop/resources/app/logo.ico'),
    webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:!hidden}});
  const web = win.webContents;
  if (demo) {
    web.on('page-title-updated',event=>{event.preventDefault();win.setTitle('无限画布 · 离线演示版');});
    web.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(details,cb)=>{
      const url = new URL(details.url);
      const operations = /^\/api\/(local-codex\/|local-popost\/|v1\/canvas\/hypit\/|v1\/(images|videos|chat)\/)/;
      cb({cancel:url.origin!==origin || (details.method!=='GET' && operations.test(url.pathname))});
    });
  }
  web.setWindowOpenHandler(() => ({action:'deny'}));
  const restrict = event => {
    if (URL.parse(event.url)?.origin !== origin) event.preventDefault();
  };
  web.on('will-frame-navigate',restrict);
  web.on('will-redirect',restrict);
  web.session.webRequest.onBeforeSendHeaders({urls:[origin+'/api/auth/setup']},(details,cb)=>{
    const page = !web.isDestroyed() && URL.parse(web.getURL());
    if (details.webContentsId === web.id && page?.origin === origin && page.pathname === '/login') {
      details.requestHeaders['X-Canvas-Setup'] = key;
    }
    cb({requestHeaders:details.requestHeaders});
  });
  await win.loadFile(path.join(__dirname,'loading.html'));
  const backend = await free();
  const api = `http://${host}:${backend}`;
  const service = start(join('desktop/infinite-canvas-accounts.exe'),[],home,{
    ...env, PORT:String(backend),CANVAS_DESKTOP_SETUP_KEY:key,ADMIN_USERNAME:'admin',ADMIN_PASSWORD:'',
    GIN_MODE:'release',STORAGE_DRIVER:'sqlite',DATABASE_DSN:db,JWT_SECRET:randomBytes(32).toString('hex')});
  await ready(service,api+'/api/auth/setup','账号服务');
  const frontend = start(node,['server.js'],join('web'),{
    ...env,HOSTNAME:host,PORT:String(port),CANVAS_DESKTOP_PORT:String(port),CANVAS_DESKTOP_ROOT:root,
    API_BASE_URL:api,CANVAS_AGENT_PORT:String(await free()),CANVAS_AGENT_TOKEN:randomBytes(32).toString('hex')});
  await ready(frontend,origin+'/','画布页面',307);
  if (quitting) return;
  await win.loadURL(origin+'/');
  if (checking) {
    await require('./check.cjs')({web,root,home,env,node,note,origin,demo});
    note('自检通过。可以打开无限画布。');
    app.quit();
  }
}

function failure(e) {
  if (quitting) return;
  if (checking) {
    note('未通过。'+e.message);
    stop();
    app.exit(1);
  } else if (win && !win.isDestroyed()) {
    win.loadFile(path.join(__dirname,'loading.html'),{query:{error:e.message}});
  } else {
    if (!hidden) require('electron').dialog.showErrorBox('无限画布启动失败','请解压到可写的本地目录。\n'+e.message);
    app.quit();
  }
}

try {
  if (checking) {
    fs.writeFileSync(report,'\uFEFF无限画布 · Windows 本机自检\r\n','utf8');
    app.disableHardwareAcceleration();
    app.on('quit',()=>{
      const tmp = path.resolve(app.getPath('temp'));
      if (path.dirname(home)===tmp && /^canvas-check-[\w-]{6}$/.test(path.basename(home))) {
        try {fs.rmSync(home,{recursive:true,force:true});} catch {}
      }
    });
  }
  fs.mkdirSync(profile,{recursive:true});
  app.setPath('userData',profile);
  app.setPath('sessionData',profile);
  if (!app.requestSingleInstanceLock()) app.quit();
  else {
    app.on('second-instance',()=>{if (win && !hidden) {win.restore();win.show();win.focus();}});
    fs.writeFileSync(log,'','utf8');
    app.on('before-quit',stop);
    app.on('window-all-closed',()=>app.quit());
    app.whenReady().then(run).catch(failure);
  }
} catch (e) {failure(e);}
