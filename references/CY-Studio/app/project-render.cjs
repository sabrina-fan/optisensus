'use strict';
// Task JavaScript runs only in the browser sandbox, never in this Node process.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const {createRequire}=require('node:module');
const [modules,bundleDir,publicDir,output,kind,range,compositionId,scaleValue,propsFile]=process.argv.slice(2);
// Set before loading Remotion: its compositor and FFmpeg inherit this location.
const renderTemp=path.resolve(bundleDir,'scratch');
fs.mkdirSync(renderTemp,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=renderTemp;
if(path.resolve(require('node:os').tmpdir())!==renderTemp)throw Error('Render temporary directory mismatch');
console.log('Temporary files: '+renderTemp);
const req=createRequire(path.join(modules,'__hub_runtime__.cjs'));
const renderer=req('@remotion/renderer');
const rendererRoot=path.dirname(req.resolve('@remotion/renderer'));
const {launchChrome}=require(path.join(rendererRoot,'browser/Launcher.js'));
const {getLocalBrowserExecutable}=require(path.join(rendererRoot,'get-local-browser-executable.js'));
const {studioHtml}=req('@remotion/studio-shared/studio-html');
const nonce=crypto.randomBytes(24).toString('hex');
const assets=new Map();
const mime={'.mp4':'video/mp4','.m4v':'video/mp4','.mov':'video/quicktime','.mp3':'audio/mpeg','.wav':'audio/wav','.m4a':'audio/mp4','.webm':'video/webm','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.css':'text/css'};
function list(dir,prefix='') {if(!fs.existsSync(dir))return;for(const e of fs.readdirSync(dir,{withFileTypes:true})){
  const p=path.join(dir,e.name);if(e.isSymbolicLink())throw Error('No asset links');
  if(e.isDirectory())list(p,prefix+e.name+'/');
  else if(e.isFile()){if(!mime[path.extname(p).toLowerCase()])throw Error('Unsupported public asset');assets.set('/'+nonce+'/public/'+(prefix+e.name).split('/').map(encodeURIComponent).join('/'),p);}
}}
list(publicDir);
let origin,browser;
const proxyPorts=new Set();
const staticServer=require(path.join(rendererRoot,'serve-static.js'));
const serveStatic=staticServer.serveStatic;
staticServer.serveStatic=async (...args)=>{const result=await serveStatic(...args);proxyPorts.add(String(result.port));return result;};
const server=http.createServer((request,response)=>{
  const u=new URL(request.url,'http://localhost');
  const headers={'Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  if(u.pathname==='/'+nonce+'/' || u.pathname==='/'+nonce+'/index.html'){
    let html=studioHtml({staticHash:nonce+'/public',publicPath:'/'+nonce+'/',editorName:null,inputProps:null,
      remotionRoot:'task',studioServerCommand:null,renderQueue:null,numberOfAudioTags:0,audioLatencyHint:'interactive',sampleRate:48000,
      publicFiles:[],publicFolderExists:'/'+nonce+'/public',includeFavicon:false,title:'Task render',projectName:'Task',installedDependencies:[],
      packageManager:'unknown',logLevel:'error',mode:'bundle'});
    if(fs.existsSync(path.join(bundleDir,'bundle.css')))html=html.replace('</head>','<link rel="stylesheet" href="/'+nonce+'/bundle.css"></head>');
    response.writeHead(200,{...headers,'Content-Type':'text/html','Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: http://localhost:*; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' http://localhost:*; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'"});response.end(html);return;
  }
  const file=u.pathname==='/'+nonce+'/bundle.js'?path.join(bundleDir,'bundle.js'):u.pathname==='/'+nonce+'/bundle.css'?path.join(bundleDir,'bundle.css'):assets.get(u.pathname);
  if(!file || !fs.existsSync(file) || request.method!=='GET'){response.writeHead(404);response.end();return;}
  const size=fs.statSync(file).size, match=/^bytes=([0-9]+)-([0-9]*)$/.exec(request.headers.range || '');
  const start=match?Number(match[1]):0,end=match&&match[2]?Math.min(size-1,Number(match[2])):size-1;
  if(start>end || start>=size){response.writeHead(416);response.end();return;}
  response.writeHead(match?206:200,{...headers,'Content-Type':mime[path.extname(file)] || (file.endsWith('.js')?'text/javascript':'application/octet-stream'),
    'Content-Length':end-start+1,'Accept-Ranges':'bytes',...(match?{'Content-Range':'bytes '+start+'-'+end+'/'+size}:{})});
  fs.createReadStream(file,{start,end}).pipe(response);
});
function localAsset(value){const u=new URL(value);return u.origin===origin&&assets.has(u.pathname)&&!u.search&&!u.hash;}
const downloads=require(path.join(rendererRoot,'assets/download-and-map-assets-to-file.js'));
const download=downloads.downloadAsset;
downloads.downloadAsset=options=>{if(!localAsset(options.src)&&!options.src.startsWith('data:'))throw Error('External render asset blocked');return download(options);};
const videoServer=require(path.join(rendererRoot,'offthread-video-server.js'));
const startVideo=videoServer.startOffthreadVideoServer;
videoServer.startOffthreadVideoServer=options=>{const svc=startVideo(options),listener=svc.listener;return {...svc,listener:(q,r)=>{
  try{if(!localAsset(new URL(q.url,'http://localhost').searchParams.get('src')))throw Error('Invalid source');return listener(q,r);}
  catch{r.writeHead(403);r.end('Task asset only');}
}};};
async function guard(page){
  const client=page._client();
  await client.send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
  client.on('Fetch.requestPaused',async e=>{
    let allow=false;
    try{const u=new URL(e.request.url);allow=u.protocol==='data:'||u.protocol==='blob:'||u.origin===origin&&(u.pathname==='/'+nonce+'/'||u.pathname==='/'+nonce+'/index.html'||u.pathname==='/'+nonce+'/bundle.js'||u.pathname==='/'+nonce+'/bundle.css'||assets.has(u.pathname));
      if(u.protocol==='http:'&&u.hostname==='localhost'&&proxyPorts.has(u.port)&&u.pathname==='/proxy')allow=localAsset(u.searchParams.get('src'));
    }catch{}
    try{await client.send(allow?'Fetch.continueRequest':'Fetch.failRequest',{requestId:e.requestId,...(allow?{}:{errorReason:'BlockedByClient'})});}catch{}
  });
}
async function main(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
  const executablePath=getLocalBrowserExecutable({preferredBrowserExecutable:null,logLevel:'error',indent:false,chromeMode:'headless-shell'});
  const userDataDir=fs.mkdtempSync(path.join(bundleDir,'browser-'));
  browser=await launchChrome({executablePath,userDataDir,defaultViewport:{width:720,height:1280,deviceScaleFactor:1},logLevel:'error',indent:false,timeout:25000,
    args:['about:blank','--headless=new','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--disable-background-networking','--disable-extensions','--disable-sync','--no-first-run','--no-default-browser-check','--mute-audio','--disable-dev-shm-usage','--user-data-dir='+userDataDir]});
  const create=browser._createPageInContext.bind(browser);
  browser._createPageInContext=async options=>{const page=await create(options);await guard(page);return page;};
  const inputProps=propsFile?JSON.parse(fs.readFileSync(propsFile,'utf8')):{};
  const common={serveUrl:origin+'/'+nonce+'/',puppeteerInstance:browser,inputProps,logLevel:'error',isProduction:false,licenseKey:null,
    onBrowserLog:log=>{if(log.type==='error')console.error(log.text);}};
  const composition=await renderer.selectComposition({...common,id:compositionId});
  if(process.env.HUB_RENDER_METADATA)fs.writeFileSync(process.env.HUB_RENDER_METADATA,JSON.stringify({width:composition.width,height:composition.height,fps:composition.fps,frames:composition.durationInFrames}));
  const scale=Number(scaleValue);
  if(kind==='still')await renderer.renderStill({...common,composition,output,frame:Number(range),scale,imageFormat:'png'});
  else if(kind==='book-check'){
    const checks=JSON.parse(range);
    if(compositionId!=='BookAuto'||!Array.isArray(checks)||!checks.length||checks.length>5||!checks.every(x=>Number.isInteger(x)&&x>=0&&x<composition.durationInFrames))throw Error('Invalid book check');
    for(const frame of checks)await renderer.renderStill({...common,composition,output:path.join(bundleDir,`check-${frame}.png`),frame,scale,imageFormat:'png'});
  }
  else {const bounds=JSON.parse(range);await renderer.renderMedia({...common,composition,outputLocation:output,frameRange:bounds,scale,codec:'h264',pixelFormat:'yuv420p',concurrency:2,
    // These caches belong to each individual renderer, not to the Studio queue.
    ...(compositionId==='BookAuto'?{offthreadVideoCacheSizeInBytes:256*1024*1024,offthreadVideoThreads:2,mediaCacheSizeInBytes:96*1024*1024,
      ffmpegOverride:({args})=>args.includes('libx264')?
        ['-filter_threads','2','-threads','2',...args.slice(0,-1),'-threads:v','4',args[args.length-1]]:args}:{}),
    onProgress:p=>console.log('Rendered '+p.renderedFrames+'/'+(bounds[1]-bounds[0]+1))});}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close({silent:true});server.closeAllConnections();server.close();});
