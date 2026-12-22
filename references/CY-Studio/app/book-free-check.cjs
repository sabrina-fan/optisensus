'use strict';
// Parse only. Never import or evaluate a model-authored module in Node.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {createRequire}=require('node:module');
const [modules,file]=process.argv.slice(2);
const req=createRequire(path.join(modules,'__studio_check__.cjs'));
const parser=req('@babel/parser');
const prefix="import React from 'react';\nimport {AbsoluteFill, Easing, interpolate, spring} from 'remotion';\n";
const blocked=new Set(('eval Function constructor prototype __proto__ require process global globalThis self window document opener navigator localStorage sessionStorage indexedDB caches fetch XMLHttpRequest WebSocket Worker SharedWorker EventSource BroadcastChannel postMessage importScripts sendBeacon setTimeout setInterval requestAnimationFrame queueMicrotask cancelAnimationFrame Date performance crypto random Reflect Proxy WebAssembly Audio Image createElement createPortal cloneElement dangerouslySetInnerHTML innerHTML outerHTML insertAdjacentHTML ownerDocument defaultView getContext getComputedStyle useEffect useLayoutEffect useRef useState useReducer').split(' '));
const tags=new Set('div span p b i em strong small label section article main header footer aside figure figcaption h1 h2 h3 ol ul li mark br hr svg defs linearGradient radialGradient stop pattern clipPath mask filter feGaussianBlur feOffset feFlood feComposite feBlend feColorMatrix feMerge feMergeNode feDropShadow feTurbulence feDisplacementMap feComponentTransfer feFuncR feFuncG feFuncB feFuncA feMorphology g path circle ellipse rect polygon polyline line text tspan textPath use symbol marker title desc'.toLowerCase().split(' '));
const disallowed=new Set('Import ImportExpression MetaProperty NewExpression ThisExpression WithStatement DebuggerStatement WhileStatement ForStatement DoWhileStatement ForOfStatement ForInStatement ClassExpression ClassDeclaration AwaitExpression YieldExpression TaggedTemplateExpression ExportAllDeclaration ExportDefaultDeclaration TSImportEqualsDeclaration TSExportAssignment'.split(' '));
const fail=msg=>{throw Error(msg)};
function check(code){
 code=code.replace(/\r\n?/g,'\n');
 if(!code.startsWith(prefix))fail('必须使用 Studio 提供的导入。');
 const ast=parser.parse(code,{sourceType:'module',plugins:['jsx','typescript']});
 const names=new Set(),tree=[],stats={Creative:{},CaptionArt:{}};let count=0;
 function walk(n,p,field,scope,depth){
   if(!n||typeof n!=='object'||!n.type)return;
   if(++count>40000||depth>140)fail('代码过于复杂，请精简层级。');
   const ty=n.type;
   if(ty==='ImportDeclaration'){if(n.end>prefix.length)fail('请删除自行添加的 import。');return;}
   if(disallowed.has(ty)||n.async||n.generator)fail('请使用纯 JSX 与帧计算，移除 '+ty+'。');
   if(ty==='ExportNamedDeclaration'){
     if(n.source||!n.declaration)fail('请直接导出函数组件。');
     const decl=n.declaration,ids=decl.type==='VariableDeclaration'?decl.declarations.map(d=>d.id.name):[decl.id?.name];
     for(const name of ids){if(!Object.hasOwn(stats,name))fail('仅导出 Creative 和 CaptionArt。');names.add(name)}
     if(ids.length===1)scope=ids[0];
   }
   if(ty==='VariableDeclarator'&&Object.hasOwn(stats,n.id?.name))scope=n.id.name;
   const pos=()=>`第 ${n.loc.start.line-2} 行`;
   const key=ty==='Identifier'||ty==='JSXIdentifier'?n.name:null;
   const prop=(field==='key'&&!p.computed)||(field==='property'&&!p.computed)||ty==='JSXIdentifier';
   if(key){
     if(blocked.has(key)||(!prop&&['parent','location'].includes(key)))fail(pos()+'：请移除 '+key+'，只用本地帧计算。');
     if(scope&&ty==='Identifier'&&!prop&&p.type!=='ObjectProperty'&&field!=='params'&&field!=='id'){
       const bucket=stats[scope];if(['f','t','media','children'].includes(key))bucket[key]=(bucket[key]||0)+1;
     }
   }
   if(ty==='JSXOpeningElement'){
     if(n.name.type!=='JSXIdentifier'||(/^[a-z]/.test(n.name.name)&&!tags.has(n.name.name.toLowerCase())))fail(pos()+'：请只使用普通排版元素与本地 SVG。');
   }
   if(ty==='JSXAttribute'){
     const name=n.name.name;if(typeof name!=='string'||/^(ref|src|srcSet|srcDoc|action|formAction|poster|download|on[A-Z]|dangerously)/i.test(name))fail(pos()+'：请移除媒体地址、事件或 DOM 属性。');
     if(/^(xlinkHref|href)$/i.test(name)&&!/^#/.test(n.value?.value||n.value?.expression?.quasis?.[0]?.value?.raw||''))fail(pos()+'：只允许本地 SVG 锚点。');
   }
   if(ty==='StringLiteral'||ty==='TemplateElement'||ty==='JSXText'){
     const value=ty==='TemplateElement'?n.value.cooked||n.value.raw:n.value;
     if(typeof value==='string'&&(/(?:https?:|file:|data:|blob:|javascript:|@import|url\(\s*(?!#))/i.test(value)||(p.computed&&field==='property'&&blocked.has(value))))fail(pos()+'：禁止外部资源或间接调用。');
   }
   // Keep the shape, operators, SVG/HTML vocabulary and style keys. Literal contents,
   // comments, source positions, identifier spelling and type annotations are immaterial.
   if(ty==='JSXText'&&!n.value.trim())return;
   tree.push('(',ty,n.operator||'',key&&prop?key:'');
   for(const [k,v] of Object.entries(n)){
     if(['loc','start','end','extra','comments','leadingComments','trailingComments','innerComments','typeAnnotation','typeParameters','returnType'].includes(k))continue;
     if(Array.isArray(v))for(const item of v)walk(item,n,k,scope,depth+1);
     else if(v&&typeof v==='object')walk(v,n,k,scope,depth+1);
   }
   tree.push(')');
 }
 walk(ast.program,null,'',null,0);
 for(const [name,bucket] of Object.entries(stats)){
   if(!names.has(name))fail('缺少具名导出 '+name+'。');
   if(!bucket.f&&!bucket.t)fail(name+' 必须用传入的 f 或 t 驱动动画。');
   const slot=name==='Creative'?'media':'children';if(!bucket[slot])fail(name+' 必须渲染 {'+slot+'}。');
 }
 return crypto.createHash('sha256').update(tree.join('|')).digest('hex');
}
try{const fingerprint=check(fs.readFileSync(file,'utf8'));console.log(JSON.stringify({ok:true,fingerprint}));}
catch(e){console.log(JSON.stringify({ok:false,error:String(e.message).slice(0,250)}));}
