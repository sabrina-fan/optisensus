export type WindowsEngine = 'chrome' | 'edge'

// Windows 命令行只接收固定的单行程序。stdin 从第一字节起专用于浏览器管道。
export function windowsScript(engine: WindowsEngine): string {
  if (engine !== 'chrome' && engine !== 'edge') throw new Error('未知的 Windows 浏览器')
  const binary =
    engine === 'chrome' ? 'Google/Chrome/Application/chrome.exe' : 'Microsoft/Edge/Application/msedge.exe'
  return `
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
if (process.platform !== 'win32') process.exit(1);
const binary = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
  .filter(Boolean).map(root => join(root, '${binary}')).find(file => fs.existsSync(file));
if (!binary) process.exit(1);

let profile, browser, stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
    try {
      execFileSync(join(process.env.SystemRoot, 'System32', 'taskkill.exe'),
        ['/PID', String(browser.pid), '/T', '/F'], { stdio: 'ignore', timeout: 4000, windowsHide: true });
    } catch {
      browser.kill();
      code = 1;
    }
  }
  try {
    if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });
  } catch {
    code = 1;
  }
  process.exit(code);
}
const fail = () => stop(1);
process.stdin.once('end', () => stop(0));
process.stdin.once('close', () => stop(0));
process.once('SIGTERM', fail);
process.once('uncaughtException', fail);
setTimeout(fail, 150000);
profile = fs.mkdtempSync(join(tmpdir(), 'qa-windows-'));
browser = spawn(binary, [
  '--user-data-dir=' + profile, '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-pipe', '--autoplay-policy=no-user-gesture-required',
  '--disable-background-networking', '--disable-component-update', '--disable-default-apps',
  '--disable-extensions', '--disable-sync', '--disable-domain-reliability', '--disable-breakpad',
  '--metrics-recording-only', '--disable-quic', '--disable-features=MediaRouter,OptimizationHints,Translate,AutofillServerCommunication',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=http://blocked.invalid',
  '--proxy-bypass-list=<-loopback>', 'about:blank'
], { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
browser.once('error', fail);
browser.once('exit', code => (code === 0 ? stop(0) : fail()));
process.stdin.pipe(browser.stdio[3]);
browser.stdio[4].pipe(process.stdout, { end: false });
`
    .replaceAll('\n', ' ')
    .trim()
}
