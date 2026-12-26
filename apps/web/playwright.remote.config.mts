import local from './playwright.config.mts'

// 只有显式的远端验证命令才可加载中台服务身份。
const { testIgnore: remoteFiles, ...config } = local
if (typeof remoteFiles !== 'string') throw new Error('远端验收路径未配置')
export default { ...config, testMatch: remoteFiles }
