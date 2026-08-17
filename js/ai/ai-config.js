// 只填写你自己的服务端中转地址。不要把模型密钥放进小游戏包。
// 服务端接口约定见 docs/AI_MODE.md。
export default {
  // 本地开发由 npm run relay:edgefn 提供；发布前替换为已备案的 HTTPS 中转域名。
  endpoint: 'http://127.0.0.1:8787/v1/game/respond',
  model: 'DeepSeek-V4-Flash',
  timeoutMs: 18000,
};
