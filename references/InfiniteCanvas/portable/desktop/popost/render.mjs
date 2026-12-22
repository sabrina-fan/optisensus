// 桌面端仅接受本应用生成的工程；Popost CLI 和媒体工具只在这个任务目录工作。
import { spawn } from "node:child_process";
import { existsSync, createReadStream, createWriteStream } from "node:fs";
import { constants, setPriority, tmpdir } from "node:os";
import { mkdir, mkdtemp, realpath, readFile, writeFile, readdir, rename, rm, copyFile, stat } from "node:fs/promises";
import { once } from "node:events";
import { resolve, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { Zip, ZipPassThrough } from "fflate";
import { inspectReference, prepareVideo, changeover, timedScene, cameraPath, audit, applyDepth } from "./replica.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const cli = join(here, "node_modules/popost/dist/cli.js");
const directory = process.cwd();
const tempRoot = await realpath(tmpdir());
const scratch = await mkdtemp(join(tempRoot, "canvas-popost-"));
const read = async file => JSON.parse(await readFile(file, "utf8"));
const json = (file, value) => writeFile(file, JSON.stringify(value, null, 2));
const cancelled = () => existsSync("stop");
const stopped = () => { if (cancelled()) throw new Error("已停止合成"); };
let stage = "准备工程", operation = "render";
const isDepth = () => operation === "depth" || operation === "canvas-depth";
async function status(label, result, analysis, depth, totalFrames) {
    stage = label;
    const workerPid = isDepth() && !depth ? process.pid : undefined;
    await json("state.tmp", { state: result || analysis || depth ? "complete" : "working", operation, label, result, analysis, depth, workerPid, totalFrames });
    await rename("state.tmp", "state.json");
    stopped();
}

async function run(program, args, timeout = operation === "canvas-depth" ? 10 * 60_000 : 120_000) {
    stopped();
    const child = spawn(program, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], shell: false });
    if (isDepth() && child.pid) {
        try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* 进程可能已经退出 */ }
    }
    let output = "", errors = "", reason = "";
    child.stdout.on("data", b => output = (output + b.toString()).slice(-128000));
    child.stderr.on("data", b => errors = (errors + b.toString()).slice(-4096));
    let started = Date.now();
    // 画布长片按最后一次实际推理进度计时，不因 CPU 逐帧计算仍在推进而超时。
    if (operation === "canvas-depth" && program === "python") {
        child.stdout.on("data", () => { started = Date.now(); });
    }
    const watch = setInterval(() => {
        if (!reason && child.pid && child.exitCode === null && (cancelled() || Date.now() - started > timeout)) {
            reason = cancelled() ? "已停止合成" : operation === "canvas-depth" ? stage + "超过 10 分钟没有进展，请重新捕捉" : "处理超时，请缩短内容后重试";
            if (process.platform === "win32") {
                spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill());
            } else child.kill();
        }
    }, 350);
    try {
        const [code] = await once(child, "close");
        if (reason) throw Error(reason);
        stopped();
        if (code !== 0) {
            if (process.env.CANVAS_RENDER_TEST === "1") console.error(program, args, errors.slice(-1200), output.slice(-1800));
            if (operation === "canvas-depth" && code === 75 && args.at(-1) === "--cuda") {
                return run(program, args.slice(0,-1), timeout);
            }
            if (isDepth()) throw Error("深度捕捉失败，请检查本机 Small 模型、Python 依赖和磁盘空间。原视频已保留");
            throw Error(stage + "失败，请检查素材格式、可用语音和本机运行环境");
        }
        return output.trim();
    } finally {
        clearInterval(watch);
    }
}

const popost = (...args) => run(process.execPath, [cli, ...args], 35 * 60_000);
const ffmpeg = (...args) => run("ffmpeg", ["-hide_banner", "-v", "error", "-nostdin", "-y", "-threads", "2", "-protocol_whitelist", "file,pipe", ...args]);
const duration = async file => Number(await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nk=1:nw=1", file]));

async function packageProject() {
    const target = createWriteStream("project.zip");
    const closed = once(target, "close");
    const zip = new Zip((error, data, final) => {
        if (error) throw error;
        target.write(data);
        if (final) target.end();
    });
    const add = async prefix => {
        for (const file of await readdir("project/" + prefix, { withFileTypes: true })) {
            if (file.name.startsWith(".") || file.name === "exports") continue;
            const name = prefix + file.name;
            if (file.isDirectory()) await add(name + "/");
            else if (file.isFile()) {
                const entry = new ZipPassThrough(name);
                zip.add(entry);
                for await (const chunk of createReadStream("project/" + name)) {
                    stopped();
                    entry.push(new Uint8Array(chunk));
                    if (target.writableNeedDrain) await once(target, "drain");
                }
                entry.push(new Uint8Array(), true);
            }
        }
    };
    await add("");
    zip.end();
    await closed;
}

async function build() {
    const input=await read("input.json");
    const { spec, sources, width, height } = input;
    operation=input.operation || "render";
    const id = basename(directory), video = spec?.format === "video";
    const api = {run,ffmpeg,popost,status,read,json,here,id};
    const size = { width, height };
    const files = (sources || []).map(() => ({}));
    const materials = [], tracks = [], segments = [], pages = [], middleFrames = [];
    let frames = 0;
    if (!isDepth() && !existsSync(cli)) throw Error("本机缺少 Popost，请安装桌面依赖");
    // 指定独立目录，不读取个人 Popost 登录信息，不连接托管模型或同步云端。
    Object.assign(process.env, {
        POPOST_NO_AUTO_UPDATE: "1", POPOST_NO_TELEMETRY: "1", POPOST_CPUS: "2", POPOST_RENDER_PAGES: "2",
        OMP_NUM_THREADS:"2", OPENBLAS_NUM_THREADS:"2", MKL_NUM_THREADS:"2", PYTHONUTF8:"1",
        POPOST_VIDEO_WORK: scratch, POPOST_VIDEO_CACHE_MAX_MB: "512", HOME: scratch, USERPROFILE: scratch,
    });
    // Windows 语音引擎无法从过长的用户目录加载声库。各进程使用独立的短临时目录。
    if (process.platform === "win32" && process.env.LOCALAPPDATA && !process.env.POPOST_CHROME) {
        const browsers = join(process.env.LOCALAPPDATA, "ms-playwright");
        const versions = (await readdir(browsers).catch(() => [])).filter(n => /^chromium_headless_shell-\d+$/.test(n)).sort().reverse();
        for (const version of versions) {
            const browser = join(browsers, version, "chrome-headless-shell-win64", "chrome-headless-shell.exe");
            if (existsSync(browser)) { process.env.POPOST_CHROME = browser; break; }
        }
    }
    if (isDepth()) {
        if (!existsSync(join(here,"../../data/popost-depth/video_depth_anything_vits.pth")))
            throw Error("未安装本机深度模型，请先配置 Video Depth Anything Small");
        const args=["-I","-B",join(here,"depth.py")];
        if (operation==="canvas-depth") {
            // 画布只需要整段灰度视频，不进行复刻分镜、字幕识别或声音测量。
            const video=await prepareVideo(input,api);
            await json("input.json",{...video,id,operation});
            await status("正在检测画面切换",undefined,undefined,undefined,video.frames);
            args.push("--canvas");
            if (existsSync(join(here,"../../data/popost-depth/cuda-packages.txt"))) args.push("--cuda");
        } else await status("正在加载本机深度模型");
        await run("python",args,operation==="canvas-depth" ? 10*60_000 : 40*60_000);
        const {shots,...summary}=await read("depth.json");
        await status("深度捕捉完成",undefined,undefined,{...summary,shots:shots.map(({start,end,tracked})=>({start,end,tracked}))});
        return;
    }
    if (operation==="analysis") {
        const analysis=await inspectReference(input,api);
        await status("分析完成",undefined,analysis);
        return;
    }
    const config=spec.remake;
    const path=config && join(directory,"..",config.sourceId);
    let ref=config && (await read(join(path,"state.json"))).analysis;
    let depth;
    if (config?.depth) {
        depth=(await read(join(path,"depth/state.json"))).depth;
        if (!depth) throw Error("请先完成深度捕捉");
        ref=applyDepth(ref,await read(join(path,"depth/depth.json")),spec.scenes);
    }
    const reference=ref && join(path,ref.file);
    let soundtrack, review;
    if (!video) await popost("init", "--dir", "project", "--brief", "Popost", "--width", String(width), "--height", String(height));
    const folder = video ? "scenes" : "pages";
    await mkdir("project/" + folder, { recursive: true });
    await mkdir("project/assets", { recursive: true });
    const lines = spec.scenes.flatMap((s, index) => video && spec.voice === "system" && !sources[index].audio ?
        [{ index, text: s.narration || [s.heading, s.body].filter(Boolean).join("。").replace(/([！？。，,!?])。/g, "$1") }] : []);
    if (lines.length) {
        await status("正在合成本机旁白");
        if (process.platform !== "win32") throw Error("请提供音频素材或选择关闭配音");
        await json("lines.json", lines);
        await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", await readFile(join(here, "voice.ps1"), "utf8")]);
    }

    for (const [i, s] of spec.scenes.entries()) {
        const src = sources[i], file = files[i], shot = "p" + (i + 1);
        await status(`正在准备第 ${i+1} / ${sources.length} 段`);
        const scene = folder + "/" + shot + ".html";
        let html = await readFile(`page-${i}.html`, "utf8");
        if (ref) html=timedScene(html,s,ref,i,config,src.visual);
        const base = { scene };
        const voiceInput = src.audio ? `audio-${i}.input` : `narration-${i}.wav`;
        if (video && (src.audio || spec.voice === "system") && (!config || ["voice","dub"].includes(config.sound))) {
            const name = `voice-${i}.wav`, voiceId = "voice-" + i;
            const output = "project/assets/" + name;
            // 只调整自动旁白的速度，保留原音高。实录配音维持原速，避免截断句尾。
            const filters = [];
            if (!src.audio) {
                const speech = await duration(voiceInput);
                const start=frames/30, end=start+s.seconds;
                const spans=ref?.sound.speech.filter(([a,b])=>a<end && b>start) || [];
                const delay=spans.length ? Math.max(0,Math.min(spans[0][0]-start,s.seconds-speech/1.32-.055)) : 0;
                const slot=spans.length ? Math.min(s.seconds,spans.at(-1)[1]-start) : s.seconds;
                const rate = Math.min(ref ? 1.36 : 1.3, (speech + .025) / Math.max(.05,slot-delay-(ref ? .045 : .15)));
                const chain=[];
                if (rate > 1) chain.push("atempo=" + rate.toFixed(5));
                if (delay>0) chain.push("adelay="+Math.round(1000*delay)+":all=1");
                if (chain.length) filters.push("-af",chain.join(","));
            }
            await ffmpeg(...(src.audio ? ["-f", src.audio] : []), "-i", voiceInput, "-vn", "-t", "31", ...filters, "-ac", "1", "-ar", "44100", "-c:a", "pcm_s16le", output);
            const spoken = await duration(output);
            if (ref && spoken>s.seconds+.005) throw Error(`第 ${i+1} 镜配音需要 ${spoken.toFixed(2)} 秒，超过原片的 ${s.seconds.toFixed(2)} 秒。请缩短旁白或选择其他声音方式`);
            if (!Number.isFinite(spoken) || spoken > 30) throw Error(`第 ${i+1} 段旁白超过 30 秒，请拆分为多个镜头`);
            if (!ref) s.seconds = Math.max(s.seconds, Math.min(30, Math.ceil((spoken + .12) * 30) / 30));
            materials.push({ id: voiceId, file: "assets/" + name, kind: "audio" });
            tracks.push({ id: "sound-" + i, type: "audio", material: voiceId, during: { segment: shot } });
            file.voice = name;
            if (src.audio) file.audio = name;
        }
        if (src.visual) {
            const clip = src.kind === "video";
            const name = `visual-${i}.${clip ? "mp4" : "jpg"}`, visualId = "visual-" + i;
            const output = "project/assets/" + name;
            const dims = ["-vf", `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`];
            await ffmpeg("-f", src.visual, "-i", `visual-${i}.input`, "-an", "-threads", "2", ...dims,
                ...(clip ? ["-t", String(s.seconds), "-r", "30", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "17", "-movflags", "+faststart"]
                    : ["-frames:v", "1", "-q:v", "2"]), output);
            if (clip && (await duration(output)) + .02 < s.seconds) {
                throw Error(`第 ${i+1} 段视频短于所需的 ${s.seconds.toFixed(1)} 秒，请缩短分镜或更换素材`);
            }
            file.visual = name;
            if (video) {
                const keys=ref && cameraPath(ref.shots[i],s.motion,false,true);
                const moved=keys?.some(([,x,y,z,a])=>Math.abs(x)+Math.abs(y)+Math.abs(z-1)+Math.abs(a)*.02>.003);
                let asset=name;
                if (moved) {
                    await copyFile(output,name);
                    await json("transform.json",{keys,width,height,frames:Math.round(s.seconds*30),clip});
                    await run("python",["-I",join(here,"media.py"),"transform",String(i)],8*60_000);
                    asset=`motion-${i}.mp4`;
                    await rm(name,{force:true});
                }
                materials.push({ id: visualId, file: "assets/" + asset, kind: moved ? "video" : src.kind });
                delete base.scene;
                Object.assign(base, { material: visualId, fit: "cover", overlay: { scene }, ...(clip || moved ? { audio: false } : ref ? {} : { camera: { zoom: .045 } }) });
            }
        }
        const count = Math.round(s.seconds * 30);
        await writeFile("project/" + scene, html.replace(/--duration:[\d.]+s;/, `--duration:${count / 30}s;`));
        middleFrames.push(frames + Math.floor(count * .62));
        frames += count;
        if (video && frames > 180*30) throw Error("配音后的成片超过 180 秒，请拆成两条制作");
        const transition=ref ? changeover(spec.scenes,i) : i && spec.style !== "signal" ? {transition:"dissolve",frames:7} : undefined;
        segments.push({ id: shot, frames: count, base, ...(transition ? {in:transition} : {}) });
        pages.push(shot + ".png");
    }
    if (ref) {
        await status("正在对齐原片声音和镜头时间线");
        await json("project/remake-map.json",{ hash:ref.hash, fps:30, frames:ref.frames, sound:ref.sound,
            shots:ref.shots.map((s,i)=>({...s,controls:spec.scenes[i].motion,segment:segments[i].id})) });
        if (config.volume && ref.sound.hasAudio && ["original","dub"].includes(config.sound)) {
            soundtrack="soundtrack.wav";
            const chain=["apad","atrim=end="+(frames/30)];
            if (config.sound==="dub") {
                if (!ref.sound.vad) throw Error("本机未能识别人声区间，请使用只用新配音或保留原声");
                const spans=ref.sound.speech.map(([a,b])=>`between(t,${a},${b})`);
                if (spans.length) chain.push(`volume='if(${spans.join("+")},0.035,0.75)':eval=frame`);
            }
            chain.push("volume="+config.volume/100);
            await ffmpeg("-i",reference,"-vn","-af",chain.join(","),"-ac","2","-ar","48000","-c:a","pcm_s16le","project/assets/"+soundtrack);
            materials.push({id:"reference-audio",file:"assets/"+soundtrack,kind:"audio"});
            tracks.push({id:"full-mix",type:"audio",material:"reference-audio",during:{segment:"p1",through:segments.at(-1).id}});
        }
    }
    // 下载包只携带可移植的数据，画布节点标识和原片引用留在当前账号。
    const scenes = spec.scenes.map(({ mediaNodeId, audioNodeId, ...scene }) => scene);
    await json("project/canvas.json", { ...spec, scenes, version: 1, referenceHash:ref?.hash, files: files.map(({ visual, audio }) => ({ visual, audio })) });
    if (video) {
        await status("Popost 正在检查视频工程");
        await json("project/video.json", { version: 1, canvas: { ...size, fps: 30 }, materials, segments, tracks });
        await popost("video", "check", "project");
        await status("Popost 正在渲染视频与声音");
        await popost("video", "render", "project", "--pages", "2", "--out", "movie.mp4", "--cloud", "off");
        const actual = await duration("movie.mp4");
        if (!Number.isFinite(actual) || Math.abs(actual - frames/30) > .2) throw Error("输出时长与分镜不一致，请重新生成");
        if (ref) review=await audit(ref,reference,config,api);
        await status("正在提取分镜预览");
        for (const [i, frame] of middleFrames.entries()) {
            await ffmpeg("-ss", String(frame/30), "-i", "movie.mp4", "-frames:v", "1", "-vf", "scale=540:540:force_original_aspect_ratio=decrease", pages[i]);
        }
    } else {
        await status("Popost 正在排版并渲染图文");
        const manifest = await read("project/social-studio-project.json");
        manifest.brief = spec.script;
        manifest.pages = spec.scenes.map((s, i) => ({ id: "p"+(i+1), name: s.heading || "第 "+(i+1)+" 页", htmlPath: "pages/p"+(i+1)+".html", ...size }));
        await json("project/social-studio-project.json", manifest);
        await popost("render", "--dir", "project", "--page", "all");
        for (const page of pages) await copyFile("project/exports/" + page, page);
    }
    await status("正在打包可编辑工程");
    for (const page of pages) if (!(await stat(page)).size) throw Error("图片未生成，请重试");
    await packageProject();
    for (const asset of files) {
        for (const file of new Set(Object.values(asset))) await rename("project/assets/" + file, file);
    }
    if (soundtrack) await rename("project/assets/"+soundtrack,soundtrack);
    const result = { id, spec, files, soundtrack, review, depth, createdAt: new Date().toISOString(), width, height, seconds: video ? frames / 30 : 0, pages, movie: video ? "movie.mp4" : undefined };
    await status("已完成", result);
}

try {
    await build();
} catch (err) {
    if (process.env.CANVAS_RENDER_TEST === "1") console.error(err);
    const label = cancelled() ? (isDepth() ? "已停止深度捕捉" : "已停止合成") : /^[\u4e00-\u9fff]|^Popost/.test(err.message) ? err.message : stage + "失败，请检查本机依赖和磁盘空间";
    await json("state.json", { state: "error", operation, label });
    process.exitCode = 1;
} finally {
    if (scratch.startsWith(join(tempRoot, "canvas-popost-")) && await realpath(scratch).catch(() => "") === scratch) {
        await rm(scratch, { recursive: true, force: true, maxRetries: 2 }).catch(() => {});
    }
    if (operation==="canvas-depth" && /^[0-9a-f-]{36}$/.test(basename(directory))) {
        for (const file of ["source.mp4","depth.json","frames.txt","device.txt",...(process.exitCode===1 ? ["depth.mp4"] : [])]) {
            await rm(file,{force:true}).catch(()=>{});
        }
    }
    if (operation==="depth" && basename(directory)==="depth") {
        for (const file of await readdir(".")) {
            if (/^(?:frames\.txt|state\.tmp|stop|input\.json|started)$/.test(file) ||
                (process.exitCode===1 && /^depth(?:-\d+)?\.(json|mp4)$/.test(file))) await rm(file,{force:true}).catch(()=>{});
        }
    }
    // 仅清理由本次任务写入的临时副本。检查本机任务根目录，保留最终工程及其成品。
    if (existsSync("input.json") && existsSync("state.json") && /^[0-9a-f-]{36}$/.test(basename(directory))) {
        const transient = /^(work|project|ref|outline\.json|mono\.raw|audio-match\.json|motion-check\.json|transform\.json|lines\.json|input\.json|started|state\.tmp|stop|(?:audio|visual)-\d+\.input|narration-\d+\.wav|page-\d+\.html)$/;
        const incomplete = /^(source\.mp4|soundtrack\.wav|thumb-\d+\.jpg|movie\.mp4|project\.zip|p\d+\.png|voice-\d+\.wav|visual-\d+\.(mp4|jpg))$/;
        for (const name of await readdir(".")) {
            if (!transient.test(name) && !(process.exitCode === 1 && incomplete.test(name))) continue;
            const path = resolve(name);
            if (path === await realpath(path).catch(() => "") && path.startsWith(directory + (process.platform === "win32" ? "\\" : "/"))) await rm(path, { force: true, recursive: true }).catch(() => {});
        }
    }
}
