# 落子 · 五子棋

在 15 × 15 棋盘上和电脑练习，或与朋友在同一台设备上轮流落子。支持悔棋、棋局提示、胜线高亮和浏览器内恢复棋局。键盘用户可以用方向键选择棋格，再按 Enter 或空格落子。

## 开发

使用 Node.js 24（具体版本见 `.node-version`）与 pnpm 10.34.9。项目无需 API 密钥或数据库。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

开发服务器监听端口 3000。规则为自由五子棋，横、竖、斜线连成五颗或更多同色棋子即可获胜。

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm start
```

生产服务器默认监听 3000，可用 `PORT` 指定其他端口。单元测试覆盖四方向胜负、长连、无效落子、平局和策略的取胜与防守优先级。

## 实现

- TanStack Start 和 React 负责服务端渲染及文件路由，Vite 和 Nitro 构建 Node.js 服务。
- TanStack Query 管理电脑落子的请求、缓存与重试。
- Vercel AI SDK UI 的 `useChat` 读取棋局提示流。提示与电脑共用服务端的确定性策略引擎，优先完成连五或封堵对手的直接威胁。
- 棋谱保存在当前浏览器。木纹和棋子素材为生成式图像，棋盘交叉点和按钮保留为可交互的 HTML。
