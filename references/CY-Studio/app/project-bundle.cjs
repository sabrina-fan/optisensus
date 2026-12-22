'use strict';
// Compile browser-only task source. No project config, plugins, or Node execution.
const fs=require('node:fs');
const path=require('node:path');
const {createRequire}=require('node:module');
const [modules, project, output]=process.argv.slice(2);
const req=createRequire(path.join(modules,'__hub_runtime__.cjs'));
const esbuild=req('esbuild');
const root=fs.realpathSync(project), runtime=fs.realpathSync(modules);
const within=(p,base)=>p===base || p.startsWith(base+path.sep);
const safe=(p,base)=>{const real=fs.realpathSync(p);if(!within(real,base))throw Error('Import outside isolated source');return real;};
const packages=new Set(['react','react-dom','remotion','lucide-react','three','@remotion/shapes','@remotion/paths','@remotion/transitions']);
const remotionRoot=path.resolve(req.resolve('remotion'),'../..');
const aliases={'remotion':path.join(remotionRoot,'esm/index.mjs'),
  'remotion/no-react':path.join(remotionRoot,'esm/no-react.mjs'),
  'remotion/version':path.join(remotionRoot,'esm/version.mjs'),
  'react':req.resolve('react'),'react-dom':req.resolve('react-dom'),
  'react-dom/client':req.resolve('react-dom/client'),'react/jsx-runtime':req.resolve('react/jsx-runtime')};
const plugins=[{name:'task-boundary',setup(build){
  build.onResolve({filter:/.*/},args=>{
    const importer=args.importer;
    if(aliases[args.path])return {path:aliases[args.path]};
    if(importer && within(importer,runtime))return;
    const name=args.path;
    if(name.startsWith('.') || path.isAbsolute(name)){
      let file=path.resolve(args.resolveDir || root,name);
      const candidates=[file,...['.tsx','.ts','.jsx','.js','.json','.css'].map(e=>file+e),...['index.tsx','index.ts','index.js'].map(e=>path.join(file,e))];
      file=candidates.find(p=>fs.existsSync(p)&&fs.statSync(p).isFile());
      if(!file)throw Error('Local import missing: '+name);
      safe(file,root);
      return {path:file};
    }
    const pkg=name.startsWith('@')?name.split('/').slice(0,2).join('/'):name.split('/')[0];
    if(!packages.has(pkg))throw Error('Browser package not allowed: '+pkg);
    return {path:safe(req.resolve(name),runtime)};
  });
}}];
const setup=path.join(path.dirname(req.resolve('@remotion/bundler')),'setup-environment.js');
const render=path.join(path.dirname(req.resolve('@remotion/studio/renderEntry')),'esm/renderEntry.mjs');
esbuild.build({stdin:{contents:
  'import '+JSON.stringify(setup)+';import '+JSON.stringify(path.join(root,'index.tsx'))+';import '+JSON.stringify(render)+';',
  resolveDir:runtime,sourcefile:path.join(runtime,'__hub_entry__.js')},
  bundle:true,platform:'browser',format:'iife',target:'chrome120',outfile:output,plugins,
  define:{'process.env.NODE_ENV':'"production"'},nodePaths:[runtime],logLevel:'warning',
  loader:{'.woff2':'dataurl','.woff':'dataurl','.ttf':'dataurl','.png':'dataurl','.jpg':'dataurl','.svg':'dataurl'},
}).catch(e=>{console.error(e.message);process.exitCode=1;});
