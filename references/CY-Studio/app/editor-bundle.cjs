'use strict';
// Only parse and bundle task source here. Executable source runs in the sandboxed browser.
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
const [modules,project,output,mode='preview']=process.argv.slice(2);
const req=createRequire(path.join(modules,'__hub_editor__.cjs')),esbuild=req('esbuild'),parser=req('@babel/parser');
const root=fs.realpathSync(project),runtime=fs.realpathSync(modules),host=__dirname;
const within=(p,b)=>p===b||p.startsWith(b+path.sep);
const remotion=path.resolve(req.resolve('remotion'),'../../esm/index.mjs');
const packages=new Set(['react','react-dom','remotion','lucide-react','three','@remotion/shapes','@remotion/paths','@remotion/transitions']);
const aliases={'cy-real-remotion':remotion,remotion:path.join(host,'editor-remotion.tsx'),'cy-editor-runtime':path.join(host,'editor-runtime.tsx'),
  react:req.resolve('react'),'react-dom':req.resolve('react-dom'),'react-dom/client':req.resolve('react-dom/client'),
  'react/jsx-runtime':req.resolve('react/jsx-runtime'),'@remotion/player':req.resolve('@remotion/player')};
const nodes=[];
function instrument(file){
  const code=fs.readFileSync(file,'utf8'),ast=parser.parse(code,{sourceType:'module',plugins:['jsx','typescript']}),edits=[];
  function walk(n){
    if(!n||typeof n!=='object')return;
    if(n.type==='JSXElement'&&n.openingElement.name.type==='JSXIdentifier'){
      const tag=n.openingElement.name.name;
      // Wrap only BookAuto's visual sequence. Its narration and captions are
      // siblings of Shot and must stay mounted when a page or proof is swapped.
      if(tag==='Shot'&&file===path.join(root,'index.tsx')&&code.includes('id="BookAuto"')&&n.openingElement.attributes.some(a=>a.name?.name==='scene')){
        const id='book-shot:'+n.start;
        nodes.push({id,tag:'book-shot',label:'图书画面'});
        edits.push([n.start,'<CYBookShot id='+JSON.stringify(id)+'>'],[n.end,'</CYBookShot>']);
      }
      if(['div','svg','img','video'].includes(tag)){
        const id=path.relative(root,file).split(path.sep).join('/')+':'+n.start;
        const pos=n.openingElement.name.end;
        const a=n.openingElement.attributes;
        const label=a.find(x=>x.name?.name==='aria-label')?.value?.value||a.find(x=>x.name?.name==='alt')?.value?.value||({svg:'插画',img:'图片',video:'视频',div:'画面元素'})[tag];
        nodes.push({id,tag,label});edits.push([pos,' data-cy-id='+JSON.stringify(id)]);
        if(tag==='svg'){
          edits.pop();
          edits.push([n.openingElement.name.start,'',pos,'CYVector data-cy-id='+JSON.stringify(id)]);
          if(n.closingElement)edits.push([n.closingElement.name.start,'',n.closingElement.name.end,'CYVector']);
        }else if(tag==='video'){
          edits.pop();
          edits.push([n.openingElement.name.start,'',pos,'CYImage cyTag="video" data-cy-id='+JSON.stringify(id)]);
          if(n.closingElement)edits.push([n.closingElement.name.start,'',n.closingElement.name.end,'CYImage']);
        }else if(!n.openingElement.selfClosing){edits.push([n.openingElement.end,'<CYEditable id='+JSON.stringify(id)+' tag='+JSON.stringify(tag)+'>']);edits.push([n.closingElement.start,'</CYEditable>']);}
        else if(tag==='img'){
          const attrs=code.slice(pos,n.openingElement.end-2);
          edits.pop();edits.push([n.start,'',n.end,'<CYImage data-cy-id='+JSON.stringify(id)+attrs+'/>']);
        }
      }
    }
    for(const [k,v] of Object.entries(n)){if(['loc','start','end','extra','comments'].includes(k))continue;if(Array.isArray(v))v.forEach(walk);else if(v&&typeof v==='object')walk(v);}
  }
  walk(ast);
  let value=code;for(const [at,insert,end,replacement] of edits.sort((a,b)=>b[0]-a[0]))value=value.slice(0,at)+(replacement??insert)+value.slice(end??at);
  return "import {CYEditable,CYImage,CYVector,CYBookShot} from 'cy-editor-runtime';\n"+value;
}
const plugins=[{name:'editor-boundary',setup(build){
  build.onResolve({filter:/.*/},a=>{
    if(aliases[a.path])return {path:aliases[a.path]};
    if(path.isAbsolute(a.path)&&within(a.path,host)&&['editor-player.tsx','editor-remotion.tsx','editor-runtime.tsx'].includes(path.basename(a.path)))return {path:a.path};
    if(path.isAbsolute(a.path)&&within(a.path,root)){if(!within(fs.realpathSync(a.path),root))throw Error('Import outside project: '+a.path);return {path:a.path};}
    if(a.importer&&within(a.importer,runtime))return;
    if(a.importer&&within(a.importer,host)&&a.path==='./editor-remotion')return {path:path.join(host,'editor-remotion.tsx')};
    if(a.path.startsWith('.')||path.isAbsolute(a.path)){
      const base=path.resolve(a.resolveDir||root,a.path),p=[base,...['.tsx','.ts','.jsx','.js','.json','.css'].map(x=>base+x),path.join(base,'index.tsx')].find(p=>fs.existsSync(p)&&fs.statSync(p).isFile());
      if(!p||!within(fs.realpathSync(p),root))throw Error('Import outside project: '+a.path);return {path:p};
    }
    const pkg=a.path.startsWith('@')?a.path.split('/').slice(0,2).join('/'):a.path.split('/')[0];
    if(!packages.has(pkg))throw Error('Unsupported browser dependency: '+pkg);return {path:req.resolve(a.path)};
  });
  build.onLoad({filter:/\.[jt]sx?$/},a=>{if(within(a.path,root))return {contents:instrument(a.path),loader:'tsx'};});
}}];
let entry='import '+JSON.stringify(path.join(root,'index.tsx'))+';';
if(mode==='preview')entry+='import '+JSON.stringify(path.join(host,'editor-player.tsx'))+';';
else {const setup=path.join(path.dirname(req.resolve('@remotion/bundler')),'setup-environment.js');const render=path.join(path.dirname(req.resolve('@remotion/studio/renderEntry')),'esm/renderEntry.mjs');entry='import '+JSON.stringify(setup)+';'+entry+'import '+JSON.stringify(render)+';';}
esbuild.build({stdin:{contents:entry,resolveDir:runtime,sourcefile:path.join(runtime,'__hub_editor_entry__.js')},bundle:true,platform:'browser',format:'iife',target:'chrome120',outfile:output,plugins,nodePaths:[runtime],define:{'process.env.NODE_ENV':'"production"','CY_PREVIEW':mode==='preview'?'true':'false'},loader:{'.woff2':'dataurl','.woff':'dataurl','.ttf':'dataurl','.png':'dataurl','.jpg':'dataurl','.svg':'dataurl'}})
.then(()=>fs.writeFileSync(output+'.nodes.json',JSON.stringify(nodes))).catch(e=>{console.error(e.message);process.exitCode=1;});
