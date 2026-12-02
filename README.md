# 落子 · 五子棋

在 15 × 15 棋盘上和电脑练习、同设备双人对弈，或创建好友房间联机。人机模式可以选择执黑或执白。键盘用户可以用方向键选择棋格，再按 Enter 或空格落子。

打开「好友联机」，选择每步思考时限、每方每局的悔棋次数和房主首局执棋，再把邀请链接或 8 位邀请码发给好友。好友可在联机大厅直接输入邀请码加入。黑方先手，双方同意再战后交换黑白。房间自创建起保留七天。

联机悔棋由对方确认，会撤回申请方的最近一步和其后的应手。批准后才扣除一次额度。受邀方可以「退出并释放座位」，用其他浏览器打开同一个邀请链接接着下。等待新玩家时，棋谱和剩余思考时间会保留。

触屏上点一下预览落点，再点同一点确认。「外观与声音」里可以切换棋盘和棋子、试听音效或关闭声音，选择保存在当前浏览器。

## 开发

使用 Node.js 24（具体版本见 `.node-version`）与 pnpm 10.34.9。项目无需 API 密钥或数据库。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

开发服务器监听端口 3000，支持人机和同设备双人对弈。规则为自由五子棋，横、竖、斜线连成五颗或更多同色棋子即可获胜。

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm start
```

生产服务器默认监听 3000，可用 `PORT` 指定其他端口。单元测试覆盖四方向胜负、长连、无效落子、平局和策略的取胜与防守优先级。

## Cloudflare

本地联机开发使用 Cloudflare Workers 模拟器。可以用两个独立的浏览器会话打开同一个邀请链接测试。

```sh
pnpm dev:cloudflare
pnpm build:cloudflare
```

Cloudflare Workers Builds 的生产分支设为 `main`。收到 GitHub 推送事件后，构建会按锁文件安装依赖，运行类型检查和单元测试，成功后部署 `luozi-gomoku`。

手动发布需要 Cloudflare Workers 账号。

```sh
pnpm exec cf auth login
pnpm deploy
```

Cloudflare Workers 托管整个应用。每个好友房间对应一个 SQLite Durable Object，由它校验落子、保存棋谱并通过 WebSocket 同步双方。座位凭证保存在浏览器中，邀请链接只包含房间 ID。

## 实现

- TanStack Start 和 React 负责服务端渲染及文件路由，Vite 和 Nitro 构建 Node.js 服务。
- TanStack Query 管理电脑落子的请求、缓存与重试，以及棋局提示的加载和错误状态。
- 棋局提示和电脑落子共用服务端的确定性策略引擎，优先完成连五或封堵对手的直接威胁。
- 棋谱保存在当前浏览器。木纹和棋子素材为生成式图像，棋盘交叉点和按钮保留为可交互的 HTML。
