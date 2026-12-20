# 浮坞 FloatDock

> 极简桌面悬浮启动器 · 点击展开动作按钮 · 每个按钮都可配置

把常用程序和脚本收进一颗悬浮球：左键展开，点击即执行，右键打开设置。所有配置只保存在本机。

项目地址：<https://github.com/starliiit/FloatDock> · 下载：[GitHub Releases](https://github.com/starliiit/FloatDock/releases/latest)

项目包含两套共用同一套 React 界面的实现：

- **Electron 版**：主实现，安装包自包含（约 107 MB）。
- **Tauri 2 版**：Rust 后端 + 系统 WebView2，安装包约 1.67 MB，启动更快。

![三套主题预览](docs/screenshots/overlay-themes.png)

## 功能特性

- **悬浮球交互**：左键展开 / 收起，按住拖动，右键打开设置；位置自动记忆，支持多显示器。
- **按钮配置（最多 8 个）**
  - 程序或命令、启动参数（每行一个，不经过 shell 拆分）、工作目录、可选日志目录。
  - 窗口显示方式：`自动`（图形程序正常弹窗，命令行 / 脚本隐藏控制台）、`显示窗口`、`隐藏窗口`。
  - 支持上移、下移、删除、立即试运行；配置校验通过后自动保存并同步到悬浮球。
- **脚本完成提示**：按钮执行的是脚本任务（`.bat / .cmd / .ps1 / .py / .js` 等，或通过 PowerShell、cmd、Node、Python 等解释器启动）时，结束后会弹出「已完成」提示；退出码非 0 则提示执行失败。面板收起时提示会显示在悬浮球上方。
- **滚动日志**
  - 每个按钮独立开关日志；关闭后程序照常运行，但不创建、不写入日志。
  - 单文件上限可设 **1–100 MB（默认 5 MB）**，写满自动轮转，保留 3 份历史备份（`.log.1` ~ `.log.3`）。
  - 自动识别 UTF-8 / GB18030 输出，记录 `[START]` 命令信息与 `[EXIT]` 退出码、耗时。
  - 运行日志页实时跟随输出，支持打开日志目录与一键清空。
- **按钮图案**
  - 16 个内置线性图案。
  - **文字生成**：输入 **1–4 个英文字母**或 **1–2 个中文字**自动生成徽章；内置 6 套构图，之后进入不设上限的随机构图（配色以常见方案为基础做小幅波动并保证文字对比度，文字位置、字号、旋转与装饰均有限制）。支持「换一种构图」与「随机」。
- **外观自定义**
  - 三套主题：新拟态（默认）、瑞士极简、粗野主义。
  - 两种 Logo：轨道（默认）、圆角轨道。
  - 悬浮球形状：圆形（默认）、圆角矩形。
  - **Dock 尺寸**：40–140 px（默认 68 px），支持数值输入、滑块和 ±1 px 步进，悬浮球与展开面板整体等比缩放。
- **设置中心**：按钮配置、外观风格、运行日志、通用设置、帮助五个页面；说明文字集中在帮助页，支持自动保存与恢复默认。
- **系统托盘**：显示 / 隐藏悬浮球、打开设置、退出。

## 界面预览

### 按钮配置

![按钮配置](docs/screenshots/settings-buttons.png)

### 按钮日志配置

![日志配置](docs/screenshots/settings-log-options.png)

### 按钮图案：内置图案与文字生成

<p>
  <img src="docs/screenshots/settings-icons.png" alt="内置图案" width="49%" />
  <img src="docs/screenshots/settings-letters.png" alt="文字生成图案" width="49%" />
</p>

### 外观风格

![外观风格](docs/screenshots/settings-appearance.png)

### 运行日志

![运行日志](docs/screenshots/settings-logs.png)

### 帮助页

![帮助页](docs/screenshots/settings-help.png)

## 下载与安装

已构建好的 Windows 版本见 [GitHub Releases](https://github.com/starliiit/FloatDock/releases/latest)：

| 文件 | 说明 |
| --- | --- |
| `FloatDock-1.0.0-Setup.exe` | Electron 版安装包（x64，约 107 MB，自带运行时） |
| `FloatDock-Tauri-1.0.0-Setup.exe` | Tauri 版安装包（约 1.67 MB，使用系统 WebView2） |
| `FloatDock-Tauri-1.0.0-Portable.zip` | Tauri 绿色版（解压后需保持 `FloatDock-Tauri.exe` 与 `WebView2Loader.dll` 在同一目录） |

- 两套安装包均未配置代码签名证书，Windows SmartScreen 可能提示「未知发布者」，选择「仍要运行」即可。
- Tauri 版需要系统已安装 WebView2 Runtime（Windows 11 与更新过的 Windows 10 默认已有）。
- 使用 GNU 工具链构建的 Tauri 绿色版依赖 `WebView2Loader.dll`（安装包会自动带上）；单独复制 exe 会提示找不到该 DLL。

## 快速开始

环境要求：Node.js ≥ 20.19（推荐 22 或 24）与 npm；Windows 10 / 11 为主要目标平台。

```bash
git clone https://github.com/starliiit/FloatDock.git
cd FloatDock
npm install        # 安装依赖
npm run dev        # 开发模式（Vite HMR + Electron）
npm run build      # 构建到 out/
npm start          # 预览构建产物
```

### 构建 Tauri 变体

工具链固定在 `tauri/src-tauri/rust-toolchain.toml`（`stable-x86_64-pc-windows-gnu`），需要 Rust / rustup、MinGW-w64 `gcc`（加入 `PATH`）以及系统 WebView2 Runtime：

```bash
npm run build                       # 先构建共享前端 out/renderer
cd tauri && npm install
npm run build                       # 编译 + 打包 NSIS 安装包
npm run build:exe                   # 仅编译 release 可执行文件
```

### 常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm run build` | 构建前端与 Electron 主进程到 `out/` |
| `npm test` | 单元测试（25 项） |
| `npm run test:e2e` | Electron 端到端测试（需先 `npm run build`） |
| `npm run test:os` | Windows 真实鼠标冒烟测试 |
| `npm run tauri:e2e` | Tauri 端到端测试（WebView2 CDP） |
| `npm run dist` | 打包 Electron 版 NSIS 安装包到 `release/` |
| `npm run tauri:build` | 打包 Tauri 版 NSIS 安装包到 `release-tauri/` |
| `npm run icons` | 重新生成应用 / 托盘图标 |

## 配置文件

- Electron：`%APPDATA%\floatdock\config.json`；Tauri：`%APPDATA%\com.floatdock.app\config.json`。
- 主要字段：`theme`（`neu` / `swiss` / `brutal`）、`logo`（`orbit` / `squircle`）、`ballShape`（`circle` / `rounded`）、`dockSize`（40–140）、`buttons`（每个按钮含程序、参数、工作目录、日志设置与图标；文字图案的 `style` 0–5 为内置构图，≥ 6 为随机构图编号）。
- 旧配置缺少新字段时自动补齐默认值；恢复默认配置不会删除已有日志文件。

## 技术栈

Electron 42 / Tauri 2 / Rust / React 19 / TypeScript / Vite。

## License

[MIT](LICENSE)
