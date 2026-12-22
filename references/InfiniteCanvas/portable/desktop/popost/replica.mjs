import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile } from "node:fs/promises";
import { join } from "node:path";

const clamp = (v, min, max) => Math.max(min, Math.min(max,v));
const close = v => Number(v.toFixed(5));

async function hash(path) {
    const digest = createHash("sha256");
    for await (const part of createReadStream(path)) digest.update(part);
    return digest.digest("hex");
}

async function probe(run, file, format) {
    const args = ["-v","error","-protocol_whitelist","file,pipe","-show_entries",
        "format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate,duration,nb_frames","-of","json"];
    const data=JSON.parse(await run("ffprobe", [...args,...(format ? ["-f",format] : []),file]));
    const v=data.streams.find(s=>s.codec_type==="video"), a=data.streams.find(s=>s.codec_type==="audio");
    const [n,d]=(v?.avg_frame_rate || "0/1").split("/").map(Number);
    return { v, a, fps:n/d, duration:Number(v?.duration || data.format?.duration) };
}

export async function prepareVideo(input, {run,ffmpeg,status}) {
    const depthOnly=input.operation==="canvas-depth";
    await status(depthOnly ? "正在准备深度视频 · 对齐 30 帧时间线" : "正在读取视频与音轨");
    const file=input.sourceId ? join("..",input.sourceId,"source.mp4") : "visual-0.input";
    const {v,a,fps,duration}=await probe(run,file,input.format);
    if (!v || !Number.isFinite(duration) || duration<.3 || duration>180.01 || !Number.isFinite(fps) || fps<=0)
        throw Error("参考片需为 0.3 至 180 秒的可解码视频");
    if (v.width*v.height>4096*2304 || Math.min(v.width,v.height)<72)
        throw Error("请使用不超过 4K、短边至少 72 像素的视频");
    if (depthOnly && Math.max(v.width,v.height)>2.5*Math.min(v.width,v.height))
        throw Error("深度捕捉支持长短边比例不超过 2.5 的视频，请先裁切画面");
    // 统一工作时间线，原始文件仅用于本次本机分析。视频、音轨、缩略图共用同一时钟。
    if (input.sourceId) await copyFile(file,"source.mp4");
    else await ffmpeg("-f",input.format,"-i",file,"-map","0:v:0",...(depthOnly ? ["-an"] : ["-map","0:a:0?"]),
        "-t",String(duration),"-vf","fps=30,scale='min(1440,iw)':'min(1440,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=bicubic,setsar=1",
        "-threads","2","-preset","veryfast","-crf","16","-c:v","libx264","-pix_fmt","yuv420p",
        ...(depthOnly ? [] : ["-c:a","aac","-ar","48000","-b:a","192k"]),"-movflags","+faststart","source.mp4");
    if (depthOnly) {
        const {v:video}=await probe(run,"source.mp4");
        const frames=Number(video?.nb_frames);
        if (!Number.isInteger(frames) || frames<1 || frames>5400) throw Error("无法确认深度视频帧数，请检查视频时长");
        return {width:video.width,height:video.height,frames};
    }
    return {a,fps};
}

export async function inspectReference(input, {run,ffmpeg,popost,status,read,here,id}) {
    const {a,fps}=await prepareVideo(input,{run,ffmpeg,status});
    if (a) await ffmpeg("-i","source.mp4","-vn","-ac","1","-ar","16000","-f","f32le","mono.raw");
    await status("Popost 正在测量转场、画面运动与声音节奏");
    await popost("video","describe","source.mp4","--out","ref","--no-speech");
    await popost("video","replication","init","ref","--reference","source.mp4");
    const binding = await read("ref/replication.json");
    await status("正在跟踪运镜、识别字卡和复查切点");
    await run("python",["-I",join(here,"analyze.py")],15*60_000);
    const analysis=await read("outline.json");
    if (analysis.error) throw Error(analysis.error);
    if (!analysis.shots.length || analysis.frames!==binding.source.frames || analysis.frames>5400) throw Error("参考片帧数不一致，请重新导入");
    return {...analysis,id,title:input.title,createdAt:new Date().toISOString(),file:"source.mp4",
        hash:binding.source.fingerprint,sourceFps:input.sourceFps ?? close(fps)};
}

// 近景轨迹已经扣除相机运动。插画只移动主体，全幅替换素材用小幅取景修正，避免二次叠加运镜。
export function applyDepth(ref, depth, scenes) {
    if (depth.sourceId!==ref.id || depth.frames!==ref.frames || depth.shots.length!==ref.shots.length)
        throw Error("深度与原片不匹配，请重新捕捉");
    return {...ref,shots:ref.shots.map((s,i)=>{
        const track=depth.shots[i];
        if (track.start!==s.start || track.end!==s.end) throw Error("分镜已更改，请重新捕捉深度");
        const {camera,amount}=scenes[i].motion;
        if (camera!=="follow" || !amount || track.tracked<Math.max(2,(s.end-s.start-1)*.2)) return s;
        let j=0;
        const mediaKeys=track.keys.map(([t,dx,dy])=>{
            while (j+1<s.cameraKeys.length && s.cameraKeys[j+1][0]<=t) j++;
            const a=s.cameraKeys[j], b=s.cameraKeys[j+1] || a;
            const p=clamp((t-a[0])/Math.max(1,b[0]-a[0]),0,1);
            const at=k=>a[k]+(b[k]-a[k])*p;
            return [t,at(1)+clamp(dx*.5,-.12,.12),at(2)+clamp(dy*.5,-.12,.12),at(3),at(4)];
        });
        return {...s,objectKeys:track.keys,mediaKeys};
    })};
}

export function cameraPath(shot, controls, subject=false, media=false) {
    const end=shot.end-shot.start-1, k=controls.amount/100;
    const fixed=[[0,0,0,1,0],[Math.max(0,end),0,0,1,0]];
    if (controls.camera==="fixed" || !k) return fixed;
    if (controls.camera==="follow") {
        const samples=subject ? shot.objectKeys : media && shot.mediaKeys || shot.cameraKeys;
        return samples.map(([f,x,y,z,a])=>[f, close(clamp(x*k,-.8,.8)), close(clamp(y*k,-.8,.8)),
            close(clamp(1+(z-1)*k,.5,3)), close(clamp(a*k,-45,45))]);
    }
    if (subject) return fixed;
    const amount=.12*k;
    const changes={left:[-amount,0],right:[amount,0],up:[0,-amount],down:[0,amount]};
    if (controls.camera==="pull") fixed[0][3]+=amount;
    else if (controls.camera==="push") fixed[1][3]+=amount;
    else [fixed[1][1],fixed[1][2]]=changes[controls.camera];
    return fixed;
}

export function changeover(rows, i) {
    if (!i) return;
    const m=rows[i].motion;
    const frames=Math.min(m.frames,Math.round(Math.min(rows[i].seconds,rows[i-1].seconds)*30)-1);
    if (m.transition==="cut" || frames<2) return;
    const entry={transition:m.transition,frames};
    if (["slide","wipe","whip"].includes(m.transition)) entry.direction=m.direction;
    if (m.transition==="slide") entry.mode="push";
    return entry;
}

function poses(keys,length) {
    const last=keys.at(-1);
    return [...keys,...(last[0]<length-1 ? [[length-1,...last.slice(1)]]:[])].map(([f,x,y,z,a])=>
        `${close(f/length*100)}%{transform:translate(${close(x*100)}%,${close(y*100)}%) scale(${z}) rotate(${a}deg)}`).join("");
}

// 清晰文字优先采用逐帧位置和透明度。测量缺失时，按区域重放多个入场、移动和退场事件。
function layerMotion(shot, controls, layer, letters) {
    const length=shot.end-shot.start;
    const selector={title:"h1",body:"p",graphic:".art"}[layer];
    const word=layer!=="graphic";
    const curve=word && controls.effect==="follow" && shot.textKeys?.[layer==="title" ? 0 : 1];
    if (curve?.length) {
        const keys=curve.map(([f,x,y,a])=>`${close(f*100/length)}%{transform:translate(${close(x*100)}vw,${close(y*100)}vh);opacity:${a}}`);
        return `@keyframes ${layer}Trace{${keys.join("")}} ${selector}{animation:${layer}Trace var(--duration) linear both}`;
    }
    if (["none","pulse"].includes(controls.effect)) return "";
    const auto=controls.effect==="follow";
    const list=auto ? shot.events.filter(e=>{
        if (!e.box || e.box[3]<.023 || e.end<=e.start) return false;
        const [x,y,w,h]=e.box;
        if (word) {
            const [tx,ty,tw,th]=shot.textBox || [0,.52,1,.35];
            return x+w>tx && x<tx+tw && y+h>ty-.03 && y<ty+th+.07;
        }
        // 横跨文字和图案的大区域通常是切镜本身，由相邻镜头的转场处理。
        if (w*h>.28 && e.end>=length-2 || e.kind==="appear" && e.start>length*.45 && e.end>=length-2) return false;
        return e.box[1]+e.box[3]*.5<=.5 && (e.kind!=="change" || !shot.phase?.length) && e.start<length*.85;
    }).sort((a,b)=>a.start-b.start || b.end-a.end)
        : [{start:0,end:Math.min(Math.round(length*.48),15),how:controls.effect,kind:"appear",direction:controls.direction}];
    const frames=[];
    let occupied=-1, held="";
    for (const ev of list) {
        if (ev.start<occupied) continue;
        const start=clamp(ev.start,0,length-1), stop=clamp(ev.end,start+1,length);
        const exit=ev.kind==="disappear", type=ev.how, dir=ev.direction || controls.direction;
        const slide=({left:"17%,0",right:"-17%,0",up:"0,23%",down:"0,-23%"})[dir] || "0,18%";
        const wipe=({left:"0 0 0 100%",right:"0 100% 0 0",down:"0 0 100% 0",up:"100% 0 0 0"})[dir];
        const out=({slide:`transform:translate(${slide});opacity:.09`,wipe:`clip-path:inset(${wipe || "0 100% 0 0"})`,
            type:"clip-path:inset(0 100% 0 0)",blur:"filter:blur(18px);opacity:.1",
            scale:"transform:scale(.55);opacity:.15",pop:"transform:scale(.32);opacity:.15"})[type] || "opacity:0";
        const normal="opacity:1;transform:none;clip-path:inset(0);filter:none";
        const ease=type==="type" ? `steps(${Math.max(1,letters)},end)` : type==="pop" ?
            "cubic-bezier(.18,.78,.32,1.35)" : ev.ease==="in" ? "ease-in" : ev.ease==="in-out" ? "ease-in-out" : "ease-out";
        const from=exit ? normal : out, to=exit ? out : normal;
        if (!frames.length && start>0) frames.push(`0%{${from}}`);
        else if (occupied>=0 && start>occupied+1) frames.push(`${close((start-1)/length*100)}%{${held}}`);
        frames.push(`${close(start/length*100)}%{${from};animation-timing-function:${ease}}`,`${close(stop/length*100)}%{${to}}`);
        occupied=stop; held=to;
    }
    if (!frames.length) return "";
    return `@keyframes ${layer}Events{${frames.join("")}} ${selector}{animation:${layer}Events var(--duration) linear both}`;
}

function graphicTiming(shot,controls) {
    if (controls.effect!=="follow" || !shot.phase?.length) return ".art *{animation:none}";
    const length=shot.end-shot.start;
    const curve=shot.phase.map(([f,fraction])=>`${fraction} ${close(f/length*100)}%`).join(",");
    return `.art .sun,.art .orbit,.art .tide,.art .dawn,.art .branch,.art .shower,.art .drop,.art .ripples,.art .windows{
        animation-timing-function:linear(${curve},1 100%)}`;
}

export function timedScene(html, s, ref, i, options, media) {
    const shot=ref.shots[i], length=shot.end-shot.start, controls=s.motion;
    const keys=cameraPath(shot,controls), subject=cameraPath(shot,controls,true);
    const onsets=ref.sound.onsets.map(t=>Math.round(t*30)-shot.start).filter(t=>t>1 && t<length-4);
    const beat=onsets.filter((t,i)=>!i || t-onsets[i-1]>5);
    const pulse=controls.effect==="pulse" && beat.length ? `@keyframes pulse{${beat.map(t=>
        `${close((t-1)*100/length)}%{scale:1}${close(t*100/length)}%{scale:1.06}${close((t+4)*100/length)}%{scale:1}`).join("")}}
        .words{animation:pulse var(--duration) linear both}` : "";
    const flash=controls.effect==="follow" && shot.flashes.length ? `@keyframes flash{${shot.flashes.map(f=>
        `${close(Math.max(0,f-2)*100/length)}%{opacity:0}${close(f*100/length)}%{opacity:.89}${close(Math.min(length,f+2)*100/length)}%{opacity:0}`).join("")}}
        .post:after{position:absolute;content:"";inset:0;opacity:0;background:white;animation:flash var(--duration) linear}` : "";
    const color=shot.color;
    if (!media && options.palette && /^#[0-9a-f]{6}$/i.test(color)) {
        const [r,g,b]=color.slice(1).match(/../g).map(h=>parseInt(h,16));
        const dark=(r*.299+g*.587+b*.114)<130;
        const accent=shot.palette.find(c=>/^#[0-9a-f]{6}$/i.test(c) && c!==color && Math.max(...c.slice(1).match(/../g).map(v=>parseInt(v,16)))-Math.min(...c.slice(1).match(/../g).map(v=>parseInt(v,16)))>75);
        html=html.replace(/#101c34|#f4efdf|#ff643e/gi,color).replace(/#fffaf1|#163733|#221e21/gi,dark?"#fffaf1":"#163733")
            .replace(/#ffce81|#da522e|#fff2c1/gi,accent || (dark?"#ffce81":"#da522e"));
    }
    const css=`.art,h1,p{animation:none}
        ${!media ? graphicTiming(shot,controls) : ""}
        @keyframes view{${poses(keys,length)}} @keyframes subject{${poses(subject,length)}}
        .move{position:absolute;inset:0;animation:view var(--duration) linear both}
        .subject{position:absolute;inset:0;animation:subject var(--duration) linear both}
        ${layerMotion(shot,controls,"title",Array.from(s.heading).length)}
        ${layerMotion(shot,controls,"body",Array.from(s.body).length)}
        ${!media ? layerMotion(shot,controls,"graphic",8) : ""}
        ${pulse}${flash}
        ${controls.hideText ? ".words,header,footer,.shade{display:none}" : ""}
        ${media ? "header,footer{display:none}" : ""}`;
    if (!media) html=html.replace('<svg viewBox=', '<div class="move"><div class="subject"><svg viewBox=')
        .replace("</svg>","</svg></div></div>");
    return html.replace("</style>",()=>css+"</style>");
}

export async function audit(ref, reference, config, {run,popost,status,read,json,here}) {
    await status("正在核对原片与新片的切点、运动和音轨");
    const fileHash=await hash("movie.mp4");
    const {v,a}=await probe(run,"movie.mp4");
    const outputFrames=Number(v?.nb_frames || 0);
    if (outputFrames!==ref.frames) throw Error("输出帧数与参考片不一致，请重试");
    const report={referenceFrames:ref.frames,outputFrames,audioSeconds:Number(a?.duration || 0),fileHash,
        dimensions:{},flagged:[],notes:[],checked:false};
    if (config.depth) {
        const used=ref.shots.filter(s=>s.mediaKeys).length;
        report.notes.push(`深度辅助已用于 ${used} / ${ref.shots.length} 镜。手动运镜或近景跟踪不足时沿用分镜设置。`);
    }
    if (config.sound!=="silent" && !(config.sound==="original" && (!ref.sound.hasAudio || !config.volume)) &&
        (!a || Math.abs(report.audioSeconds-ref.frames/30)>.1)) throw Error("输出音轨长度不正确，请重试");
    try {
        const compare=JSON.parse(await popost("video","compare",reference,"movie.mp4"));
        if (compare.ok) {
            report.score=compare.composite;
            for (const [key,dimension] of Object.entries(compare.dimensions || {})) {
                if (dimension.n>0 && Number.isFinite(dimension.score)) report.dimensions[key]=dimension.score;
            }
            report.checked=true;
        }
    } catch { report.notes.push("Popost 对照测量未完成，请手动对比。"); }
    if (config.sound==="original" && ref.sound.hasAudio && config.volume && !ref.sound.silent) {
        await run("python",["-I",join(here,"media.py"),"compare",reference]);
        report.audioMatch=(await read("audio-match.json")).correlation;
    }
    if (config.sound==="dub") report.notes.push("原声在检测到语音的区间内已衰减，混合音轨可能留有少量原话。");
    report.flagged=ref.shots.flatMap((s,i)=>s.confidence<.8 || s.camera==="未确定" ? [i+1]:[]);
    try {
        await run("python",["-I",join(here,"media.py"),"motion"],4*60_000);
        report.timing=await read("motion-check.json");
        const differences=report.timing.filter(s=>s.activity<.58 || Math.abs(s.peakOffset||0)>6);
        report.flagged=[...new Set([...report.flagged,...differences.map(s=>s.shot)])].sort((a,b)=>a-b);
    } catch { report.notes.push("镜头内运动复查未完成，请手动检查。"); }
    await json("project/remake-review.json",report);
    return report;
}
