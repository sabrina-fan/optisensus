const [bundler, entryPoint, publicDir, outDir] = process.argv.slice(2);
require(bundler).bundle({entryPoint, publicDir, outDir, enableCaching:false,
  rspack:process.env.HUB_TASK_RENDER === '1', symlinkPublicDir:process.env.HUB_COPY_PUBLIC !== '1'})
  .catch(error=>{ console.error(error.message); process.exitCode = 1; });
