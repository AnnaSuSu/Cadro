<p align="center">
  <img src="./assets/cadro/icon-256.png" width="76" height="76" alt="Cadro icon" />
</p>

<h1 align="center">Cadro</h1>

<p align="center">
  <strong>Open-source, Codex-style desktop workbench for all your coding agents.</strong><br />
  Multi-agent dispatch · Split-pane collaboration · Zero telemetry · Self-hostable
</p>

<p align="center">
  <a href="https://github.com/AnnaSuSu/Cadro/releases/latest">
    <img src="https://img.shields.io/github/v/release/AnnaSuSu/Cadro?style=flat-square&label=release&color=18181b" alt="Latest release" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-18181b?style=flat-square" alt="MIT License" />
  </a>
  <a href="#zero-telemetry">
    <img src="https://img.shields.io/badge/telemetry-zero-16a34a?style=flat-square" alt="Zero telemetry" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/AnnaSuSu/Cadro/releases/latest"><strong>Download</strong></a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="./docs/DEPLOY.md">Self-Host</a> ·
  <a href="https://linux.do">LINUX DO</a> ·
  <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img
    src="./.github/readme/demo.gif"
    width="100%"
    alt="Cadro live demo: cross-model dispatch, side-by-side split panes, and multi-provider settings"
  />
</p>

<table>
  <tr>
    <td align="center" width="33%">
      <a href="./.github/readme/dispatch.webp"><img src="./.github/readme/dispatch.webp" alt="Cross-model dispatch and zero-telemetry audit" /></a><br />
      <sub><strong>Cross-Model Dispatch</strong></sub>
    </td>
    <td align="center" width="33%">
      <a href="./.github/readme/split.webp"><img src="./.github/readme/split.webp" alt="Side-by-side split-pane workspace" /></a><br />
      <sub><strong>Split-Pane Collaboration</strong></sub>
    </td>
    <td align="center" width="33%">
      <a href="./.github/readme/providers.webp"><img src="./.github/readme/providers.webp" alt="Multi-provider and custom environment settings" /></a><br />
      <sub><strong>Multi-Provider &amp; Custom Env</strong></sub>
    </td>
  </tr>
</table>

---

## Why Cadro

- **One workspace, all your local agents** — Drives the CLIs already installed on your machine: **Claude Code**, **Codex**, **Cursor**, **OpenCode**, **Antigravity**, **Grok Build**, **Kiro**, **Pi**, **Muse Code**, **fx**, and **ACP** agents. Delegate subtasks across models in one thread, or run agents side by side in split panes. ([Setup guide](./docs/user/install.md#providers))
- **Codex-style calm UI** — Slim activity rail, project-grouped sidebar, Git worktree isolation, inline diff review, integrated terminal, and live provider quota indicators.
- **Multi-account & custom endpoints** — Add multiple instances per provider with separate homes, custom API keys, and custom base URLs. No token reselling, no cloud account required.
- **Local-first & zero telemetry** <a id="zero-telemetry"></a> — Your repositories, credentials, and sessions stay on your host. No analytics SDKs, no Clerk lock-in, no closed cloud relay.
- **Self-host & self-build freely** — Access your host remotely via **Cloudflare Pages + `cloudflared` Tunnel**, **Tailscale HTTPS**, or **LAN**, and build native desktop installers directly from source.

<details>
<summary>Verify zero telemetry &amp; zero closed relay in one command</summary>

Run from the repository root (`git grep` exits with `1` when there are zero matches):

```sh
git grep -niE '@clerk/|electron-webauthn|clerk\.accounts\.dev|posthog-(js|node)|posthog\.com|api\.segment\.io|amplitude\.com|sentry\.io|(connect|relay)\.t3\.codes' \
  -- apps packages package.json pnpm-workspace.yaml pnpm-lock.yaml \
  ':(exclude,glob)**/*.test.*' ':(exclude,glob)**/i18n/**'
```

</details>

## Quick Start

### Download Desktop App

Grab prebuilt installers (with `SHA256SUMS`) from the [latest release](https://github.com/AnnaSuSu/Cadro/releases/latest):
**macOS** (`arm64` / `x64` `.dmg`) · **Linux** (`x64` `.AppImage`) · **Windows** (`x64` `.exe`)

### Run from Source

Requires **Node.js 24.10+** and **Corepack**:

```sh
git clone https://github.com/AnnaSuSu/Cadro.git && cd Cadro
corepack enable pnpm
corepack pnpm install --frozen-lockfile && corepack pnpm dev
```

More guides: [Provider Setup](./docs/user/install.md) · [Self-Hosting & Desktop Self-Build](./docs/DEPLOY.md) · [Background Service](./docs/user/background-service.md) · [Worktrees](./docs/user/project-settings.md) · [FAQ](./docs/user/faq.md)

## Roadmap

- [ ] **Unified Cross-Harness MCP Layer** — Configure MCP servers once (global or per-project) and inject them across Claude Code, Codex, ACP, and other harnesses automatically.

## Community

Cadro recognizes and appreciates the [LINUX DO](https://linux.do) community for its open-source spirit, technical discussions, and feedback.

## License

Released under the [MIT License](./LICENSE). Core orchestration and provider kernel derived from [`pingdotgg/t3code`](https://github.com/pingdotgg/t3code) — see [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md).
