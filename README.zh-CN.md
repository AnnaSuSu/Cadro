<p align="center">
  <img src="./assets/cadro/icon-256.png" width="76" height="76" alt="Cadro 图标" />
</p>

<h1 align="center">Cadro</h1>

<p align="center">
  <strong>开源、Codex 风格的多 Coding Agent 桌面工作台。</strong><br />
  跨模型派发 · 双屏并行协同 · 代码级零遥测 · 可完全自部署
</p>

<p align="center">
  <a href="https://github.com/AnnaSuSu/Cadro/releases/latest">
    <img src="https://img.shields.io/github/v/release/AnnaSuSu/Cadro?style=flat-square&label=release&color=18181b" alt="Latest release" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-18181b?style=flat-square" alt="MIT License" />
  </a>
  <a href="#零遥测">
    <img src="https://img.shields.io/badge/telemetry-zero-16a34a?style=flat-square" alt="Zero telemetry" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/AnnaSuSu/Cadro/releases/latest"><strong>下载客户端</strong></a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="./docs/DEPLOY.md">自部署与编译</a> ·
  <a href="https://linux.do">LINUX DO</a> ·
  <a href="./README.md">English</a>
</p>

<p align="center">
  <img
    src="./.github/readme/demo-zh.gif"
    width="100%"
    alt="Cadro 动态演示：跨模型派发、双屏并行协同与多提供方设置"
  />
</p>

<table>
  <tr>
    <td align="center" width="33%">
      <a href="./.github/readme/dispatch-zh.webp"><img src="./.github/readme/dispatch-zh.webp" alt="跨模型派发与零遥测审计" /></a><br />
      <sub><strong>跨模型派发与零遥测审计</strong></sub>
    </td>
    <td align="center" width="33%">
      <a href="./.github/readme/split-zh.webp"><img src="./.github/readme/split-zh.webp" alt="双屏多模型并行协同" /></a><br />
      <sub><strong>双屏多模型协同</strong></sub>
    </td>
    <td align="center" width="33%">
      <a href="./.github/readme/providers-zh.webp"><img src="./.github/readme/providers-zh.webp" alt="多提供方与自定义环境变量设置" /></a><br />
      <sub><strong>多提供方与自定义中转</strong></sub>
    </td>
  </tr>
</table>

---

## 为什么做 Cadro

- **一个工作台，驱动本机所有 Agent** — 直接连接你本机已装好的 **Claude Code**、**Codex**、**Cursor**、**OpenCode**、**Antigravity**、**Grok Build**、**Kiro**、**Pi**、**Muse Code**、**fx** 及 **ACP** 智能体。支持在单会话内跨模型派发任务，也支持双屏/多屏并行干活。（[配置指南](./docs/user/install.md#providers)）
- **Codex 风格清爽界面** — 极简左侧图标栏、按项目分组的会话树、Git Worktree 隔离、侧边 Diff 审查、内嵌终端与实时用量配额。
- **多账号 & 自定义中转友好** — 同一提供方可建多个实例，独立配置主目录、API Key 与自定义 Base URL；不转售 Token，不绑第三方云账号。
- **本地优先、代码级零遥测** <a id="零遥测"></a> — 代码仓库、登录凭证与会话状态全留在你自己机器上，无埋点 SDK、无 Clerk 登录锁死、无闭源云中继。
- **自由自部署与源码自编译** — 可通过 **Cloudflare Pages + `cloudflared` Tunnel**、**Tailscale HTTPS** 或 **局域网** 远程直连宿主机，也可无商业签名直接从源码打包全平台安装包。

<details>
<summary>一行命令自查零遥测、零 Clerk、零闭源中继</summary>

在仓库根目录执行（无任何匹配时退出码为 `1`）：

```sh
git grep -niE '@clerk/|electron-webauthn|clerk\.accounts\.dev|posthog-(js|node)|posthog\.com|api\.segment\.io|amplitude\.com|sentry\.io|(connect|relay)\.t3\.codes' \
  -- apps packages package.json pnpm-workspace.yaml pnpm-lock.yaml \
  ':(exclude,glob)**/*.test.*' ':(exclude,glob)**/i18n/**'
```

</details>

## 快速开始

### 下载桌面客户端

前往 [最新 Release](https://github.com/AnnaSuSu/Cadro/releases/latest) 直接下载安装包（附带 `SHA256SUMS` 校验）：
**macOS**（`arm64` / `x64` `.dmg`）· **Linux**（`x64` `.AppImage`）· **Windows**（`x64` `.exe`）

### 本地源码运行

环境要求：**Node.js 24.10+** 与 **Corepack**：

```sh
git clone https://github.com/AnnaSuSu/Cadro.git && cd Cadro
corepack enable pnpm
corepack pnpm install --frozen-lockfile && corepack pnpm dev
```

更多文档：[提供方配置](./docs/user/install.md) · [自部署与桌面端自编译](./docs/DEPLOY.md) · [后台常驻服务](./docs/user/background-service.md) · [Worktree 管理](./docs/user/project-settings.md) · [常见问题](./docs/user/faq.md)

## 路线图

- [ ] **跨客户端统一 MCP 层（Unified Cross-Harness MCP Layer）** — 全局或按项目配置一次 MCP Server，自动注入并同步到 Claude Code、Codex、ACP 等各类底层 Harness。

## 社区交流与致谢

本项目认可并感谢 [LINUX DO](https://linux.do) 社区的开源分享精神与技术交流氛围，欢迎在社区内交流使用体验与改进建议。

## 开源协议

基于 [MIT 协议](./LICENSE) 开源。核心编排与 Provider 内核衍生自 [`pingdotgg/t3code`](https://github.com/pingdotgg/t3code)，详见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。
