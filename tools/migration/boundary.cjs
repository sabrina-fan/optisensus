// Dependency Cruiser 接收正则字符串，路径在大小写不敏感的卷上仍会保留原拼写。
const separator = String.raw`[\\/]`
const snapshot = '[Rr][Ee][Ff][Ee][Rr][Ee][Nn][Cc][Ee][Ss]'
const workbenches = ['infinite-canvas', 'cy-studio', 'jimeng']
const insensitive = (value) => value.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`)
const directory = (name) => `(^|${separator})${insensitive(name)}(${separator}|$)`
const otherRepo = directory('tc-agent-runtime')

module.exports = {
  forbidden: [
    { name: 'no-cycles', severity: 'error', from: {}, to: { circular: true } },
    { name: 'no-runtime-source', severity: 'error', from: {}, to: { path: otherRepo } },
    ...['platform', 'engines', 'packages'].map((name) => ({
      name: name + '-independent',
      severity: 'error',
      from: { path: directory(name) },
      to: { path: directory('modules') },
    })),
    ...workbenches.map((name) => ({
      name: `isolate-${name}`,
      severity: 'error',
      from: { path: directory(`modules${separator}${name}`) },
      to: {
        path: directory(`modules${separator}(${workbenches.filter((other) => other !== name).join('|')})`),
      },
    })),
    {
      name: 'no-snapshot-import',
      severity: 'error',
      from: {},
      to: { path: `(^|${separator})${snapshot}(${separator}|$)` },
    },
  ],
  options: {
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'node', 'default', 'require'],
    },
    tsConfig: { fileName: 'tsconfig.json' },
    doNotFollow: {
      path: `(^|${separator})(node_modules|${snapshot}|generated)${separator}|${otherRepo}`,
    },
  },
}
