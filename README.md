# 浮坞 FloatDock

> 极简桌面悬浮球 · 点击展开动作按钮 · 每个按钮都可配置

浮坞是一个常驻桌面的悬浮启动器：默认收纳成一颗悬浮球，点击后展开一组动作按钮；每个按钮都可以配置要执行的程序、启动参数、工作目录与日志目录，并拥有专属图案与滚动日志。内置三种极简外观风格、三种可切换 Logo，整个 Dock 支持以 1 px 精度缩放，设置即时生效、自动保存。品牌标记提供「轨道弧线 + 悬浮圆点」与「圆角轨道」两款设计。

项目包含两套共用同一套 React 界面的实现：

- **Electron 42 版**（主实现，`release/`）：Node 主进程 + 自有 Chromium，功能完整、安装包自包含。
- **Rust + Tauri 2 版**（实验变体，`release-tauri/`）：Rust 后端 + 系统 WebView2，安装包仅 1.67 MB、启动约 0.4 秒；功能与界面效果对齐 Electron 版，资源占用实测对比见[资源占用与轻量化](#资源占用与轻量化)。

项目地址：<https://github.com/starliiit/FloatDock> · 下载：[GitHub Releases](https://github.com/starliiit/FloatDock/releases/latest)

所有配置与日志只保存在本机。技术栈：Electron 42 / Tauri 2.13 / Rust 1.100 / React 19 / TypeScript 5.9 / Vite 7。

![三套主题预览](docs/screenshots/overlay-themes.png)

<p align="center"><sub>新拟态 · 瑞士极简 · 粗野主义（示意图，实际为透明置顶悬浮窗）</sub></p>

---

## 功能特性

- **收纳态悬浮球**：透明无边框置顶窗口（默认 Dock 尺寸 68 px 时窗口为 140 × 140（四周各留 36 px 透明边距容纳新拟态等主题的柔和阴影）），默认停在屏幕右下角；左键展开 / 收起，按住拖动，右键打开设置，位置自动记忆并对多显示器做边界收敛。
- **按钮配置（最多 8 个）**
  - 程序或命令：可填写 PATH 中的命令名，或通过文件选择器选择 `.exe / .bat / .cmd` 等程序与脚本。
  - 启动参数：每个参数独立一行输入，完整保留空格与引号，不经过 shell 二次拆分。
  - 工作目录：程序在该目录中启动；默认日志也输出到这里。
  - 日志目录（可选）：留空即输出到工作目录，也可以指定独立目录。
  - 窗口显示：`自动`（默认，图形程序显示窗口、命令行程序隐藏控制台）、`显示窗口`、`隐藏窗口`；自动模式通过解析程序路径与 PE 头判断程序类型。
  - 列表顺序即展开顺序，支持上移、下移、删除、立即试运行。
  - 表单校验与自动保存：配置不完整（缺程序、缺目录、重名、文字图案无效等）时不会写入，已完善后 340 ms 防抖自动保存并同步到悬浮球；关闭窗口前若有尚未触发的保存，会在 `beforeunload` 中立即落盘。
- **滚动日志（每个按钮可开关、上限可配 1–100 MB）**
  - 每个按钮都有独立的「执行日志」开关：关闭后程序仍照常运行，但不创建、不写入任何日志（已有旧日志仍可在运行日志页查看 / 清空）。
  - 捕获 `stdout + stderr`，默认写入 `<工作目录>/<按钮名>.log`。
  - 单文件大小上限可在按钮编辑器中设置：**1–100 MB，默认 5 MB**；写满后自动滚动为 `.log.1 → .log.2 → .log.3`，最多保留 3 份历史，最旧一份自动淘汰。
  - 单次超大输出也会被拆分到多个滚动文件，不会撑爆单个文件。
  - 每次执行记录 `[START]` 头（时间、命令、工作目录、日志路径）与 `[EXIT]` 尾（退出码、耗时）；启动失败（如 ENOENT）同样写入 `[ERROR]` 日志。
  - 自动识别 UTF-8 / GB18030（兼容中文 Windows 控制台输出），移除 ANSI 控制序列。
  - 设置内置「运行日志」页：实时追加、自动滚动（跟随最新）、容量进度、历史份数、刷新、打开目录、清空（含确认）。
- **按钮图案**
  - 16 个内置线性图案：终端、文件夹、浏览器、音乐、相机、代码、火箭、笔记、下载、云端、游戏、工具、邮件、聊天、日历、闪电。
  - **文字生成**：输入 **1–4 个英文字母**或 **1–2 个中文字**（不再强制两个字母），自动生成专属文字徽章：内容决定默认配色与构图（6 套内置版式），可点击「换一种构图」依次切换；内置样式之后进入**编号不设上限的随机组合样式**，也可点击「随机」直接抽取。随机构图带有配色对比度、文字安全区、字号 / 旋转上限与装饰避让等约束，避免生成看不清的图案（详见[文字图案如何生成](#文字图案如何生成)）。默认按钮「系统信息」使用 `SI` 徽章；切换到文字生成时会优先取按钮名中的英文字母（最多 4 个），否则取前两个中文字（如「系统信息」→「系统」）。支持中文输入法组合输入，输入框可粘贴混合字符并自动清洗。
  - 原 2×2 四点标记已废弃；悬浮球标记、侧边栏 Logo、主题预览、托盘 / 应用图标统一改用新的品牌标记系统。
- **三套内置主题**（切换立即生效并自动保存；默认新拟态）
  - 新拟态 Neumorphism、瑞士极简 Minimalism & Swiss Style、粗野主义 Brutalism。玻璃拟态因观感不佳已移除，旧配置中的 `glass` 会自动回退为新拟态。详见[主题说明](#主题说明)。
- **2 种可切换 Logo**（外观风格页「悬浮球 Logo」）：`轨道`（圆弧 + 悬浮圆点，默认）、`圆角轨道`（轨道的圆角矩形版本）。此前的「对话栈 / 堆栈 / 浮坞 / 环形核心」已移除，旧配置中的无效值会自动回退为 `orbit`。Logo 立即同步到悬浮球、侧边栏品牌标记、主题预览与关于页；应用 / 托盘图标固定使用 `orbit`。
- **悬浮球形状可切换**：`圆形`（默认）或 `圆角矩形`，与三套主题、两种 Logo 任意组合，立即同步到悬浮球与主题卡片预览。
- **Dock 整体尺寸可调（1 px 精度）**：外观风格页「Dock 尺寸」范围为 **40–140 px，默认 68 px**（可见悬浮球直径，同时作为按钮尺寸），支持数值输入、滑块与 ±1 px 步进及一键重置。悬浮球、展开面板、按钮与阴影整体等比缩放，例如 80 px 时悬浮球 80 px、收纳窗口 165 px、展开面板 541 × 508 px；修改即时生效并自动保存。
- **脚本完成提示**：当按钮执行的是脚本任务（`.bat / .cmd / .ps1 / .py / .js` 等脚本文件，或通过 PowerShell / cmd / Node / Python 等脚本宿主启动，含内联 `-Command` / `-e`）时，进程退出后会弹出「已完成」提示；退出码非 0 时显示「执行失败（退出码 N）」。展开面板时显示常规提示条；面板收起时会在悬浮球上方显示紧凑胶囊提示；设置窗口也会同步显示完成提示。
- **展开动画无重复悬浮球**：点击悬浮球展开时，渲染层先按共享几何预计算并同步应用展开后的悬浮球位置，同时临时隐藏悬浮球并等待两帧确保“透明的收起态画面”已经提交，再通知主进程放大/移动窗口，随后一次性显示展开态；收起时同样先隐藏悬浮球并预应用收起布局。这样既避免了 DOM 旧布局在窗口左上角闪现，也避免了 Windows/WebView2 把旧帧位图复制到放大窗口左上角形成第二个悬浮球（切换主题后或多次展开/收起后同样稳定）。Tauri 版额外为悬浮球窗口启用 `no_redirection_bitmap(true)`（`WS_EX_NOREDIRECTIONBITMAP`）并在 `SetWindowPos` 中加入 `SWP_NOCOPYBITS`，进一步消除透明 WebView2 窗口重绘残影。
- **面板不再有独立「设置」按钮**：展开后的动作按钮下方已清空；随时右键点击悬浮球或展开面板即可打开设置页（托盘菜单同样可用）。
- **移除悬浮球悬停时的原生 "FloatDock" 标题提示**：悬浮球窗口标题改为空并移除按钮的原生 `title` 属性，避免 Windows 在悬浮球上方显示带背景的系统标题提示；按钮名称改用面板内自绘标签显示。
- **设置中心**：独立窗口，包含按钮配置、外观风格、运行日志、通用设置、帮助五个页面；界面只保留必要的标签与控件，详细说明集中到独立的「帮助」页。保留自动保存状态、校验提示、删除 / 清空 / 恢复默认的确认对话框。
- **系统托盘**：显示 / 隐藏悬浮球、打开设置、查看当前风格与按钮数量、退出。
- **通用设置**：开机自动启动、点击外部自动收起、重置悬浮球位置、打开配置目录、恢复默认配置。
- **轻量运行**：默认软件合成、移除无用模糊特效、压缩渲染包、关闭 Chromium/WebView2 后台服务。Electron 版收纳空闲约 65.7 MB 专用工作集、4 个进程、空闲 CPU ≈ 0；Tauri 版安装包 1.67 MB、冷启动约 0.4 秒、收纳空闲约 59.4 MB 专用工作集。详见[资源占用与轻量化](#资源占用与轻量化)。

---

## 资源占用与轻量化

在 Windows 10 19045、12 逻辑处理器上，分别测量了最终打包的 **Electron 版**（`release/win-unpacked/FloatDock.exe`，`npm run measure`）与 **Tauri 版**（`tauri/src-tauri/target/x86_64-pc-windows-gnu/release/floatdock-tauri.exe`，`npm run measure:tauri`）。每个场景静置 10–20 秒，数值随机器、WebView2 / 驱动版本与后台负载有 ±5–15% 波动。

### 两套实现对比

| 指标 | Electron 版 | Rust + Tauri 2 版 |
| --- | --- | --- |
| 界面与功能 | 同一套 React 19 + TypeScript + CSS | 复用同一套前端资源（Tauri 初始化脚本注入 `window.dock` 适配层） |
| 后端 | Node / Electron 42 主进程 | Rust 1.100（Tauri 2.13），主进程专用工作集仅约 4 MB |
| 安装包 / 应用本体 | 107 MB / 225 MB（自带 Chromium） | **1.67 MB / 4.06 MB**（依赖系统 WebView2，已预装于 Win11 与更新过的 Win10） |
| 冷启动到悬浮球可交互* | 约 1.44 秒 | **约 0.43 秒** |
| 进程数 / 线程 / 句柄（收纳） | **4 / 95 / 1802** | 7 / 153 / 2951 |
| 收纳空闲 CPU（单核占比） | 0–0.2% | 0–1.0%（首个采样窗口含 WebView2 启动后的后台整理，之后 0–0.4%） |

\* 包含自动化测试框架启动与连接开销，绝对时间会因机器而异，但相对关系明显。

### 各场景内存与 CPU（左：Electron，右：Tauri）

| 场景 | 专用工作集加总（任务管理器口径） | 工作集加总（含共享页） | 提交大小加总 | CPU（单核占比） |
| --- | --- | --- | --- | --- |
| 收纳态空闲（默认） | 65.7 MB ／ **59.4 MB** | 267.5 MB ／ 272.2 MB | 101.5 MB ／ 99.5 MB | 0.15% ／ 0.98%* |
| 展开 4 个按钮、空闲 | 70.8 MB ／ 67.3 MB | 287.0 MB ／ 302.7 MB | 106.2 MB ／ 107.1 MB | 0.30% ／ 0.10% |
| 设置窗口打开（按钮页） | 108.1 MB ／ 98.3 MB | 411.9 MB ／ 394.8 MB | 159.1 MB ／ 148.3 MB | 0% ／ 0.40% |
| 设置窗口打开（外观页） | 111.0 MB ／ 101.2 MB | 415.5 MB ／ 404.8 MB | 162.1 MB ／ 153.8 MB | 0.15% ／ 0.29% |
| 关闭设置后回到收纳态 | **70.5 MB** ／ 71.7 MB | 285.5 MB ／ 313.2 MB | 105.6 MB ／ 110.8 MB | 0% ／ 0% |

\* Tauri 的空闲 CPU 主要来自启动后第一个 20 秒窗口里 WebView2 运行时的后台初始化，随后展开 / 设置 / 关闭场景均为 0–0.4%。

### 结论：Tauri 更轻吗？

- **体积与启动速度大幅胜出**：安装包 107 MB → 1.67 MB，应用本体 225 MB → 4.06 MB，冷启动约快 3 倍；Rust 后端本身只占约 4 MB 专用工作集。
- **内存没有数量级下降**：Tauri 版把渲染交给系统 WebView2（Edge）后，后者会启动自己的 browser / GPU / network / crashpad / renderer 多进程。收纳态专用工作集比 Electron 低约 6 MB（约 10%），展开和设置窗口场景基本持平或略低 3–12 MB，关闭设置后的专用工作集反而略高 1 MB、工作集加总高约 28 MB（WebView2 进程常驻较多）。
- **因此**：如果目标是「安装包小、启动快、后端用 Rust」，Tauri 变体是可行且有价值的替代；如果唯一目标是极限压低常驻内存，Tauri + WebView2 并不是银弹——要压到 30 MB 以内需要原生 UI 工具包（Rust egui / Slint / iced、WinUI 或 C++ 原生窗口）重写界面，这会放弃现有 CSS 三套主题的直接复用。
- 两套实现都保留，可按偏好选用。Tauri 变体的界面与功能已通过独立端到端测试（见[测试与验证](#测试与验证)）。

**内存口径**：`专用工作集加总`（`WorkingSetPrivate`，与任务管理器「内存」列同源）最接近实际感受；`工作集加总` 会把共享 DLL 页重复计入，偏高；`提交大小` 是各进程私有提交内存。CPU 按进程树 CPU 时间增量 ÷ 采样时长计算，1% 单核 ≈ 12 核整机的 0.08%。

### 已做的轻量化措施

- **Electron 默认软件合成**：`app.disableHardwareAcceleration()` 让 GPU 进程提交内存从约 80–140 MB 降到约 15 MB；实测展开动画平均帧间隔 8.3 ms（120 Hz 环境）。
- **Tauri 同样默认软件合成**：向 WebView2 传入 `--disable-gpu --disable-background-networking --disable-component-update --disable-sync ...`，GPU 进程从约 19 MB 降到约 5–9 MB 专用工作集，并且打开设置后不再长期上涨（硬件合成下关闭设置后专用工作集约 102 MB，开启后约 72 MB）。
- 两套实现均可通过环境变量 `FLOATDOCK_HARDWARE_ACCELERATION=1` 重新开启硬件合成（Electron 与 Tauri 各自生效）。
- **移除不必要的 `backdrop-filter` 与模糊滤镜**、**压缩渲染包**（公共 React 块 666 KB → 236 KB，悬浮球入口 JS 16 KB → 7.4 KB，设置入口 JS 87.6 KB → 41.8 KB）、关闭 Chromium 后台网络与组件更新、设置窗口按需创建关闭即销毁、托盘复用主进程。
- 与优化前 Electron 对比（同机）：收纳态工作集加总约 320 MB → 267.5 MB、私有提交约 167 MB → 101.5 MB；打开再关闭设置后的私有提交约 230 MB → 105.6 MB。

复测命令：`npm run measure`（Electron 打包版）与 `npm run measure:tauri`（Tauri release），仅支持 Windows。脚本输出每个进程的专用工作集 / 工作集 / 提交大小 / 线程数与汇总 JSON。

---

## 界面预览

### 按钮配置

![按钮配置](docs/screenshots/settings-buttons.png)

### 按钮日志配置（开关与 1–100 MB 上限）

![日志配置](docs/screenshots/settings-log-options.png)

### 按钮图案：内置图案与文字生成（1–4 字母 / 1–2 中文字）

<p>
  <img src="docs/screenshots/settings-icons.png" alt="内置图案" width="49%" />
  <img src="docs/screenshots/settings-letters.png" alt="文字生成图案" width="49%" />
</p>

### 外观风格（Logo、悬浮球形状与三套主题）

![外观风格](docs/screenshots/settings-appearance.png)

### 运行日志

![运行日志](docs/screenshots/settings-logs.png)

### 通用设置

![通用设置](docs/screenshots/settings-general.png)

### 帮助页（集中展示原设置页中的文字说明）

![帮助页](docs/screenshots/settings-help.png)

---

## 快速开始

环境要求：Node.js ≥ 20.19（推荐 22 或 24）与 npm；Windows 10 / 11 为主要目标平台。

```bash
git clone https://github.com/starliiit/FloatDock.git
cd FloatDock
npm install        # 安装依赖（会下载 Electron 运行时）
npm run dev        # 开发模式（Vite HMR + Electron）
npm run build      # 编译主进程、预加载与两个渲染页面到 out/
npm start          # 预览已构建产物
```

构建产物不会提交进仓库，已打包好的 Windows 版本发布在 [GitHub Releases](https://github.com/starliiit/FloatDock/releases/latest)：

- **Electron 版**：`FloatDock-1.0.0-Setup.exe`（NSIS，x64，约 107 MB，可选安装目录，创建桌面与开始菜单快捷方式）；本地构建后位于 `release/`。
- **Tauri 版**：`FloatDock-Tauri-1.0.0-Setup.exe`（约 1.67 MB，自动安装所需 DLL）；绿色版压缩包 `FloatDock-Tauri-1.0.0-Portable.zip`（解压后约 4.06 MB，**必须保留同目录的 `WebView2Loader.dll`**）；本地构建后位于 `release-tauri/`。

> **为什么直接运行 `FloatDock-Tauri.exe` 会报「找不到 WebView2Loader.dll」？**  
> 当前 Tauri 版使用 `x86_64-pc-windows-gnu`（MinGW）工具链构建。`webview2-com-sys` 对 MSVC 目标会静态链接 `WebView2LoaderStatic.lib`，但在非 MSVC（GNU）目标下会以动态方式导入 `WebView2Loader.dll`；因此编译出的 `floatdock-tauri.exe` 需要运行目录或系统搜索路径中存在这个约 157 KB 的加载器 DLL。NSIS 安装包会自动把 `WebView2Loader.dll` 装到 exe 旁边，所以安装版没有这个问题；单独复制绿色版 exe 时会漏掉它。  
> **解决方式**：将 `WebView2Loader.dll` 与 `FloatDock-Tauri.exe` 放在同一目录（`release-tauri/` 已如此配置）；如需真正单文件，需要改用 MSVC 工具链 + Visual Studio 生成工具重新编译以静态链接加载器，或在打包时自行把 DLL 一并封装。本项目选择随绿色版附带 DLL，零额外环境依赖。
>
> 两套安装包均未配置代码签名证书，Windows SmartScreen 可能提示「未知发布者」，选择「仍要运行」即可。Tauri 版依赖系统 WebView2 运行时（Windows 11 与更新过的 Windows 10 默认已安装），安装包本身不再重复打包浏览器内核。

### 构建 Tauri 变体

本机采用 Rust GNU 工具链（`tauri/src-tauri/rust-toolchain.toml` 已固定为 `stable-x86_64-pc-windows-gnu`），需要：

- Rust / rustup（`rust-toolchain.toml` 会自动安装 GNU 工具链）
- MinGW-w64 的 `gcc`（本机通过 `scoop install mingw` 安装；需保证 `C:\Users\<you>\scoop\apps\mingw\current\bin` 在 `PATH` 中，或自行安装 MSVC 生成工具后移除工具链文件）
- 系统 WebView2 Runtime（运行期依赖）

```bash
# 在仓库根目录
npm run build                       # 先构建共享前端 out/renderer
cd tauri && npm install             # 安装 @tauri-apps/cli
npm run build:exe                   # 仅编译 release 可执行文件到 src-tauri/target/x86_64-pc-windows-gnu/release/
npm run build                       # 编译 + 打包 NSIS 安装包（自动包含 WebView2Loader.dll）
npm run dev                         # 开发模式（加载 ../out/renderer）
```

> GNU 工具链构建后，`src-tauri/target/x86_64-pc-windows-gnu/release/` 中会同时生成 `floatdock-tauri.exe` 与 `WebView2Loader.dll`。制作绿色版时需要把两个文件一起复制到 `release-tauri/`；若只复制 exe，启动时会弹出「找不到 WebView2Loader.dll」。

### 常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 启动开发模式 |
| `npm run build` | 构建到 `out/` |
| `npm start` | 预览构建产物 |
| `npm run typecheck` | 主进程与渲染进程 TypeScript 检查 |
| `npm test` | 单元测试（日志滚动 / 开关 / 可配上限、文字图案与随机构图约束、Dock 尺寸几何、解码、校验、程序类型与窗口模式判定等 25 项） |
| `npm run test:e2e` | 端到端测试（需先 `npm run build`，使用 Playwright 驱动 Electron） |
| `npm run test:os` | Windows 真实鼠标冒烟（需先构建；通过 `user32.dll` 驱动系统光标） |
| `npm run measure` | 测量 Electron 打包版在收纳、展开、设置页等场景下的 CPU / 内存占用 |
| `npm run measure:tauri` | 测量 Tauri release 版的 CPU / 内存占用（进程树含 WebView2 子进程） |
| `npm run tauri:build` | 编译并打包 Tauri 变体（依赖 MinGW 在 PATH 中，见上） |
| `npm run tauri:e2e` | Tauri 变体端到端测试（通过 WebView2 CDP 驱动同一套 React UI） |
| `npm run dist` | 构建并打包 Electron 版 Windows NSIS 安装包到 `release/` |
| `npm run icons` | 从内置矢量定义重新生成 Electron 与 Tauri 图标、托盘图标、`build/icon.ico` |

---

## 使用说明

### 悬浮球的交互

| 操作 | 效果 |
| --- | --- |
| 左键点击悬浮球 | 在收纳态与展开态之间切换 |
| 按住悬浮球拖动 | 移动位置；松开后位置写入配置。展开面板会朝靠近屏幕中心的方向打开（左上 / 右上 / 左下 / 右下） |
| 右键点击悬浮球 | 打开设置窗口 |
| 点击面板空白边缘 | 收起悬浮球（类似弹出层的交互） |
| 点击面板外其他窗口 | 默认自动收起（可在「通用设置 → 点击外部自动收起」关闭） |
| 点击动作按钮 | 立即执行；运行期间按钮右上角显示脉冲状态点，再次点击可再启动一个实例 |
| 右键点击展开面板（任意按钮 / 空白处） | 收起面板并打开设置窗口；面板下方不再有单独的「设置」按钮 |
| `Esc` | 当悬浮球窗口持有焦点时收起面板 |

悬浮球启动时使用非抢焦点方式显示，不会打断当前正在使用的程序；窗口始终置顶、不占任务栏，也不会出现在任务切换器中（`skipTaskbar`）。

### 配置一个按钮

1. 右键悬浮球（或托盘菜单「打开设置…」）进入 **按钮配置**，点击列表右上角的 `+`。
2. 填写**显示名称**（同时决定默认日志文件名；不能与其他按钮重名）。
3. 填写**程序或命令**与**工作目录**，可按需添加多个**启动参数**，选择**窗口显示**方式（自动 / 显示窗口 / 隐藏窗口）。
4. 在「执行日志」中开关日志并设置**单文件大小上限**（1–100 MB，默认 5 MB）；开启时可再指定可选的日志目录。
5. 在「按钮图案」中选择内置图案，或切到「文字生成」输入 1–4 个英文字母或 1–2 个中文字并挑选构图（「换一种构图」或「随机」可进入无限随机构图）。
6. 修改会自动保存：右上角状态从「保存中…」变为「已自动保存」后即已同步到悬浮球。若显示「还有 N 项待完善」，按编辑区顶部的橙色提示补全即可。
7. 在「外观风格」页顶部可继续更换悬浮球 Logo（3 种）与形状（圆形 / 圆角矩形），并通过「Dock 尺寸」以 1 px 精度调整整个 Dock 的大小，再选择三套主题之一。

> 新按钮在程序与目录填写完整之前不会写入配置，也不会出现在悬浮球里；完善后自动生效。

### 日志规则

- **开关**：每个按钮的「执行日志」可独立关闭；关闭后不会创建或写入 `<按钮名>.log`，`[START]` / 输出 / `[EXIT]` 都不会落盘，日志追加事件也不再发出；程序仍按配置启动。重新开启后继续沿用原来的日志文件与上限。
- **文件名**：`<按钮名>.log`。按钮名中的非法路径字符（`<>:"/\|?*` 与控制字符）会被移除，空白会折叠成 `-`，过长的名称截断到 48 个字符；空名称回退为 `button.log`。
- **目录**：`日志目录` 非空时写入日志目录，否则写入`工作目录`。目录不存在时会自动递归创建。
- **滚动策略**：当前日志为 `<name>.log`，历史依次为 `<name>.log.1`、`.log.2`、`.log.3`。单文件上限由按钮的 `logMaxMB` 决定（**1–100 MB，默认 5 MB**）；写满后整体后移，`.log.3` 被覆盖。每个按钮最多占用 `(1 + 3) × 上限` 的日志空间（默认上限 5 MB 时约 20 MB）。运行时修改上限会立即生效，同一日志文件的下一次写入就按新上限判断轮转。
- **实时查看**：打开「运行日志」页并选择按钮即可看到最近内容（最多显示尾部约 128 KB，超出会提示）；运行中追加的日志会实时出现，默认跟随滚动，手动点击「跟随最新」可暂停 / 恢复。
- **清空**：删除当前日志与全部历史备份，不可恢复；不会影响按钮配置。
- **恢复默认配置**不会删除任何已产生的日志文件。

一次成功执行的日志示例：

```text
[2026-12-18 21:24:13.454] [START] 系统信息
  command: powershell.exe -NoProfile -NonInteractive -Command "[Console]::OutputEncoding=..."
  cwd:     C:\Users\you\FloatDock
  log:     C:\Users\you\FloatDock\系统信息.log
FloatDock 系统信息

Caption : Microsoft Windows 10 专业版
Version : 10.0.19045

记录时间: 2026-12-18 21:24:13
[2026-12-18 21:24:13.925] [EXIT] code=0 · 耗时 0.47s
```

### 程序如何被执行

- 主进程使用 `cross-spawn` 直接启动程序，每个参数原样传入，不经过 shell 重新分词；`.cmd / .bat` 与 `npm` 一类命令在 Windows 上会被正确解析。
- **窗口显示模式（默认「自动」）**：Windows 上会在启动前解析目标程序的真实路径（`where.exe` + PATH / PATHEXT 回退）并读取 PE 可选头的 Subsystem 字段。记事本、文件资源管理器、Windows Terminal、Chrome 等图形界面程序以 `windowsHide: false` 启动，**窗口正常弹出**；PowerShell、Node、cmd、`npm`、`.bat / .cmd` 脚本等控制台程序以 `windowsHide: true` 启动，不闪黑框，`stdin` 关闭，`stdout / stderr` 通过管道写入日志。Store 应用别名（如 Windows 11 的新版记事本）等没有 PE 头的 `.exe` 会按图形程序处理，避免误隐藏。
- 如果自动判断不符合需要，可以在按钮编辑器的「窗口显示」中强制选择「显示窗口」或「隐藏窗口」。
- `explorer.exe` 打开文件夹后自身很快以退出码 `1` 结束，这是资源管理器的正常行为，窗口会保持打开。
- 需要键盘输入的交互式终端，推荐把程序配置为 Windows Terminal（`wt.exe`）等 GUI 终端；被启动程序的输出只有 `stdout / stderr` 会被捕获，直接绘制到控制台的界面不会进入日志。
- 日志头会记录本次的窗口判定，例如 `window:  visible (mode=auto)`，方便排查。
- 若需要 Python 输出 UTF-8 日志，浮坞在环境变量未设置时会默认补充 `PYTHONUTF8=1` 与 `PYTHONIOENCODING=utf-8`。
- 启动失败（找不到程序、没有权限、无法写入日志等）会在悬浮球上显示错误提示，并把原因写入日志文件。

### 文字图案如何生成

- 输入支持两种形式：**1–4 个英文字母**（自动转大写，去掉数字 / 符号等非法字符），或 **1–2 个中文字**（Unicode 汉字，含扩展 A 与兼容区）。同时出现中英文时优先按中文处理（只保留前两个汉字）；超过长度自动截断。
- 空内容或无效内容（如只输入数字）会阻止保存并提示「请输入 1–4 个英文字母，或 1–2 个中文字」；输入框支持中文输入法组合态，不会打断候选词选择。
- 内容通过确定性哈希选择默认构图（0–5）：保留原两字母哈希公式，因此 `SI` 等旧徽章样式不变；1 个字母、3–4 个字母与中文使用 FNV-1a 哈希。同一内容每次得到相同初始图案。
- 内置 0–5 六种构图分别使用独立调色板：斜切条纹、左对齐强调轨、轨道圆盘、构成主义角标、分栏色块、圆环徽章；字体大小根据字数（1–4 字母 / 1–2 汉字）自动缩放。
- **无限随机构图（`style >= 6`）**：`style` 为任意非负整数，没有上限。点击「换一种构图」会依次经过内置 0–5，再进入 6、7、8…；「随机」按钮从 6–999999 中抽取一种，并可继续「换一种构图」递增。每个编号是确定性种子（同一编号永远得到同一图案），由约束化配方生成：
  - **配色**：以 16 套常见配色方案（海军蓝 / 琥珀、奶油 / 陶土、青柠 / 墨黑、钴蓝 / 粉、腮红 / 紫、瑞士红 / 米白、森林 / 薄荷、梅子 / 蜜桃、青绿 / 珊瑚、沙色 / 靛蓝、炭黑 / 霓虹、天蓝 / 橙、茄紫 / 金、鼠尾草 / 砖红、石板灰 / 青柠、芥末 / 深青）为基础，对背景、文字与强调色做小幅度 HSL 抖动（色相 ±5–10°、饱和度 ±4–6、明度 ±3–4）；文字与背景强制达到 **≥ 4.5:1** 对比度（WCAG AA），强调色与背景 ≥ 2.1:1。
  - **文字布局**：9 种安全锚点（居中、四角、左 / 右、上 / 下）；每套锚点都有固定的内边距，字号只做 0.95–1.02 的微小抖动，并旋转限制在 ±4.5° 以内，文字始终位于安全区、不会被裁切或遮挡。
  - **装饰**：低透明度软色图案（斜纹、圆点、网格、柔光或留白）；主强调图形（圆、圆环、圆角方块或胶囊）放在远离文字锚点的角落，居中 / 边对齐布局只使用紧凑的角落图形；次级标记（圆点、小环、短条）放在另一安全角落，避免与文字重叠。
- 生成结果是 `28%` 圆角的自适应徽章，在按钮、列表、设置预览和图案选择器里使用同一套组件缩放渲染；随机构图的样式编号显示为「随机构图 #0006」等。`ThemePreview` 的示例文字徽章使用单字「文」。

### 主题说明

| 主题 | 关键词 | 设计要点 |
| --- | --- | --- |
| **新拟态** Neumorphism（默认） | 柔和 · 克制 · 可触碰 | 同色系雾面底板与双向浮雕阴影；按下时切换为内凹阴影，强调色只出现在运行点与悬浮标记的圆点 |
| **瑞士极简** Minimalism & Swiss Style | 秩序 · 网格 · 留白 | 黑白红配色、严格网格、`01–08` 编号、方形按钮与硬边强调投影；展开时悬浮球变为红色 |
| **粗野主义** Brutalism | 直白 · 厚重 · 有态度 | 粗黑描边、硬边投影、高饱和色块、按钮内置常显文字条与粗体字；悬浮球展开时变为粉色 |

> 玻璃拟态（Glassmorphism）在试做后被认为观感不佳，已从代码、样式、主题选择器与预览中完全移除。三套保留主题共享同一套行为与焦点样式；旧配置里的 `glass` 自动回退为新拟态。

品牌标记说明：早期 2×2 四点图案被反馈像保龄球，现已改为「一条留有缺口的轨道弧线 + 一颗落在缺口处的圆点」。它既是 FloatDock 的首字母联想（轨道 / 停靠），也在收起与展开之间旋转切换为 `×`；新拟态圆点为钴蓝、瑞士极简为红、粗野主义为粉，应用图标与托盘图标使用白弧 + 珊瑚色圆点。可选的第二款 `圆角轨道` 将同一概念放进带缺口的圆角矩形。此前的「对话栈 / 堆栈 / 浮坞 / 环形核心」均已移除。

---

## Rust + Tauri 变体（实验）

`tauri/` 是独立可运行的 Tauri 2 项目，与 Electron 版共用 `src/renderer` 与 `src/shared`（前端构建产物 `out/renderer` 被嵌入 Tauri 二进制）：

- **界面零重写**：Tauri 窗口通过 `initialization_script` 注入 `tauri/src-tauri/src/adapter.js`，在 Rust 命令 / 事件之上实现与 Electron preload 相同的 `window.dock` 契约；React 组件、CSS 主题、布局与像素级交互完全复用。
- **Rust 后端**（`tauri/src-tauri/src/`）：
  - `main.rs`：窗口创建、Win32 样式（`WS_POPUP` + `SWP_NOACTIVATE` 解决 Tauri 默认窗口最小宽度 136 px 与启动抢焦点问题；同时保留 `WS_CAPTION` 并配合 tao 的 `decorations(false)` 去掉实际标题栏——纯 `WS_POPUP` 无 `WS_CAPTION` 的窗口被真实鼠标激活后，Windows 会在窗口顶部画出一条半透明幽灵标题栏横条）、按 Dock 尺寸派生的 `DockMetrics` 几何布局、托盘、自启动、单实例插件与全部 IPC 命令。
  - `config.rs` / `models.rs`：与 Electron 版一致的配置模型、归一化（含 `dockSize` 与任意非负 `style`）、默认按钮、校验与带重试的同步原子写。
  - `program_info.rs` / `runner.rs`：Windows 程序解析、PE 头 Subsystem 判定、`CREATE_NO_WINDOW` 隐藏控制台、`.bat/.cmd` 经 `cmd.exe` 包装、stdout/stderr 流式读取与运行事件。
  - `logger.rs`：按按钮开关与 1–100 MB 上限（默认 5 MB）滚动 × 3 备份日志、UTF-8 / GB18030 回退流解码、ANSI 清理、读取与清空。
  - `adapter.js` / `settings_init.js`：`window.dock` 适配层与原生标题栏下的设置页间距修正。
- **功能对齐**：三套主题、2 种 Logo（轨道 / 圆角轨道）、圆形 / 圆角矩形悬浮球、40–140 px Dock 整体尺寸缩放、按钮编辑与校验、1–4 字母 / 1–2 中文文字图案（含无限随机构图）、窗口显示模式、日志开关与可配上限、实时追加、托盘、自启动、通用设置、五页设置中心（含帮助页）、位置记忆与恢复默认均可用；Tauri 端到端测试全部通过。
- **WebView2Loader.dll**：GNU 工具链下 Tauri 可执行文件动态依赖 `WebView2Loader.dll`（详见[快速开始](#快速开始)）。NSIS 安装包会把它安装到 exe 同目录；绿色版 `release-tauri/FloatDock-Tauri.exe` 也必须与 `WebView2Loader.dll` 放在同一目录运行。
- **Tauri 版与 Electron 版的已知差异**：
  - 设置窗口使用系统原生标题栏（含最小化 / 最大化 / 关闭按钮），设置页顶部间距自动适配。
  - `saveSync` 没有同步 IPC：自动保存仍为 340 ms 防抖，关闭设置窗口前触发的最后一次保存是「尽力而为」的异步调用；建议看到「已自动保存」后再关闭。
  - `隐藏窗口` 通过 `CREATE_NO_WINDOW` 隐藏控制台；若对 GUI 程序强制选隐藏，Windows 仍可能显示其自身窗口（自动与显示窗口模式不受影响）。
  - 配置目录独立于 Electron 版（`%APPDATA%\com.floatdock.app\config.json` 与 Electron 的 `%APPDATA%\floatdock\config.json`），不会互相覆盖；日志默认工作目录同为 `~/FloatDock`。
  - 文件选择使用 `rfd` 原生对话框；WebView2 Runtime 需系统已安装（未内置离线安装器）。

---

## 配置与行为说明

配置文件为应用数据目录下的 `config.json`（Electron 在 `userData`，Tauri 在 `app_config_dir`，可分别在「通用设置 → 配置与数据目录」查看并打开）。结构示例：

```json
{
  "version": 1,
  "theme": "neu",
  "logo": "orbit",
  "ballShape": "circle",
  "dockSize": 68,
  "buttons": [
    {
      "id": "8e0c2f5a-…",
      "name": "系统信息",
      "icon": { "type": "letters", "letters": "SI", "style": 2 },
      "program": "powershell.exe",
      "args": ["-NoProfile", "-NonInteractive", "-Command", "…"],
      "cwd": "C:\\Users\\you\\FloatDock",
      "logDir": "",
      "windowMode": "auto",
      "logEnabled": true,
      "logMaxMB": 5
    }
  ],
  "ball": { "x": 1860, "y": 980 },
  "preferences": { "launchAtLogin": false, "autoCollapse": true }
}
```

- `windowMode` 可为 `auto`（默认）、`visible`、`hidden`；旧版本配置缺少该字段时自动按 `auto` 处理。
- `logEnabled` 缺省为 `true`，`logMaxMB` 缺省为 `5`（范围 1–100）；旧配置加载时自动补齐。
- `logo` 可为 `orbit`（默认）或 `squircle`；旧配置中已移除的 `stack` / `dock` / `orb` 以及缺省值会自动回退为 `orbit`。`ballShape` 可为 `circle`（默认）或 `rounded`。
- `dockSize` 为 Dock 整体尺寸（可见悬浮球直径，px），范围 40–140、缺省 68，加载与保存时都会取整并收敛。
- `icon.style`：`0–5` 为六种内置构图；任意 `>= 6` 的整数为随机构图编号（无上限），配置归一化只保证为非负整数。
- `ball` 为悬浮球中心的屏幕坐标（DIP）。为 `null` 或超出当前显示器时，会回退 / 收敛到可见工作区。
- 默认工作目录为 `~/FloatDock`（启动时自动创建），可在设置中自由修改。
- 首次启动带 4 个可直接运行的示例按钮：**系统信息**（PowerShell 输出系统版本，使用 `SI` 字母徽章并产生日志）、**记事本**、**文件**（打开默认工作目录）、**下载**（打开系统下载目录）。macOS / Linux 默认配置使用对应平台命令。
- 设置保存时主进程会做防御性归一化（主题、图标、数量上限 8、字段类型与长度、ID 去重），配置损坏时会保留 `.corrupt-<时间戳>` 副本并用默认配置启动。
- 安全设置：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: false`（预加载仅使用 `contextBridge` 暴露固定 API）、页面 CSP、禁止导航与新窗口；渲染进程没有 Node 权限。
- 开机自启通过系统登录项实现（Windows 下开发模式指向 `electron.exe` 加应用路径，打包后指向 `FloatDock.exe`）。
- 关闭设置窗口不会退出应用，托盘常驻；「退出浮坞」会等待日志与配置写盘完成后再退出。被启动的子进程不会随浮坞退出而终止（需要保留的运行中的程序可继续运行）。

---

## 项目结构

```text
dock/
├─ src/
│  ├─ shared/                  # 主进程、预加载、渲染进程共享
│  │  ├─ types.ts              # 配置、IPC、日志等类型与 DockApi 契约
│  │  ├─ channels.ts           # IPC / 事件通道常量
│  │  ├─ constants.ts          # 日志上限、Dock 尺寸范围、Logo/主题元数据、内置图标表
│  │  ├─ glyph-style.ts        # 随机构图配方：16 套基础配色 + HSL 抖动、对比度、布局与装饰约束
│  │  └─ logic.ts              # 窗口几何（按 dockSize 派生）、日志路径、校验、文字哈希、字节格式化
│  ├─ main/
│  │  ├─ index.ts              # 应用生命周期、窗口、托盘、IPC 注册
│  │  ├─ config.ts             # 默认配置、归一化、持久化（带重试的原子写）
│  │  ├─ overlay.ts            # 悬浮球窗口控制器（收纳 / 展开 / 拖动 / 复位）
│  │  ├─ logger.ts             # RollingFileWriter、StreamDecoder、LogService
│  │  ├─ program_info.ts       # PATH 解析、PE Subsystem 识别、窗口模式策略
│  │  └─ runner.ts             # 子进程启动、日志管道、运行事件
│  ├─ preload/index.ts         # contextBridge 暴露 window.dock
│  └─ renderer/
│     ├─ overlay.html          # 悬浮球窗口入口
│     ├─ settings.html         # 设置窗口入口
│     └─ src/
│        ├─ components/        # 动作图案、字母徽章、悬浮球标记、UI 图标
│        ├─ overlay/           # OverlayApp：球、展开动画、拖动、提示
│        ├─ settings/          # SettingsApp 与五个页面（按钮 / 外观 / 日志 / 通用 / 帮助）、模态框、主题预览（三套）
│        └─ styles/            # 内置与随机构图样式、三套悬浮球主题样式（新拟态 / 瑞士极简 / 粗野主义）
├─ tauri/                      # Rust + Tauri 2 变体（与 Electron 版共用 out/renderer）
│  ├─ package.json             # @tauri-apps/cli 脚本
│  └─ src-tauri/
│     ├─ Cargo.toml / build.rs / rust-toolchain.toml / tauri.conf.json
│     ├─ capabilities/default.json
│     ├─ icons/                # 由 npm run icons 生成的同款品牌图标
│     └─ src/
│        ├─ main.rs            # 窗口、Win32 样式、托盘、IPC、几何与设置窗口
│        ├─ models.rs / config.rs
│        ├─ program_info.rs / runner.rs
│        ├─ logger.rs
│        └─ adapter.js / settings_init.js
├─ scripts/
│  ├─ generate-icons.mjs       # SVG → PNG / ICO（Electron + Tauri 图标）
│  ├─ e2e.mjs                  # Electron Playwright 端到端测试与截图
│  ├─ tauri-e2e.mjs            # Tauri 端到端测试（WebView2 CDP）
│  ├─ os-smoke.mjs             # Windows 真实鼠标交互冒烟
│  ├─ measure-runtime.mjs      # Electron 运行时 CPU / 内存测量
│  └─ measure-tauri.mjs        # Tauri 运行时 CPU / 内存测量
├─ tests/
│  ├─ logic.test.ts
│  ├─ logger.test.ts
│  └─ programInfo.test.ts
├─ release/                    # Electron 安装包与 win-unpacked
├─ release-tauri/              # Tauri 安装包、绿色版 exe 与必需的 WebView2Loader.dll
├─ build/                      # icon.ico / icon.png（electron-builder 资源）
├─ resources/                  # 运行时 icon.png、tray.png、tray@2x.png
├─ docs/screenshots/           # README 截图
├─ electron-builder.yml
├─ electron.vite.config.ts
└─ package.json
```

### 主进程要点

- **悬浮球窗口**：`BrowserWindow` 透明、无边框、`skipTaskbar`、`alwaysOnTop`；默认 Dock 尺寸 68 px 时收纳为 140 × 140、展开为 460 × 432，并保持悬浮球屏幕坐标不变；所有尺寸按 `dockSize / 68` 等比派生（如 80 px → 165 / 541 × 508）。收纳窗口四周各留 36 px 透明边距，专门容纳新拟态等主题的阴影模糊（最大 12 px 偏移 + 24 px 模糊），避免阴影被透明窗口边界裁出直线；此前 96 × 96 窗口只有 14 px 边距，未展开时新拟态阴影会被裁切出一条明显界线，展开后窗口足够大界线才消失。展开时根据悬浮球位于屏幕哪一半决定面板朝向，并始终把窗口限制在当前显示器工作区内；在设置里修改尺寸会立即按当前球心重算收纳窗口。
- **Dock 缩放实现**：主进程持有真实像素的窗口几何；渲染层在基础像素（球 / 按钮 68 px）中排版，再以 CSS `zoom = dockSize / 68` 统一缩放，使阴影、边框与文字随整体一起变化。
- **去除 Windows 幽灵标题栏**：悬浮球无边框窗口显式设置 `thickFrame: false`（不启用原生调整边框），并在 `ready-to-show`、`focus`、`blur` 与重新显示时重新应用不可最大化 / 最小化 / 全屏约束，避免透明窗口在失焦后被系统画出一条原生标题栏残影（即悬浮球上方的灰色矩形条）。
- **指针交互**：在 `pointerup`（而非 `click`）时切换展开状态，避免 Windows 首次点击仅激活未聚焦窗口而「吞掉」点击；拖动使用指针捕获 + `requestAnimationFrame` 节流，松手后落盘。
- **日志写入器**：每个日志路径维护独立写入队列，逐字节计算剩余空间；上限取自按钮的 `logMaxMB`（1–100 MB，默认 5 MB），写满前先轮转，运行中修改上限即时生效；支持写入超过上限的单个数据块并自动拆分。
- **流式解码**：按行边界用严格 UTF-8 解码，失败时回退 GB18030，再按流缓存倾向编码；同时处理 `\r` 进度刷新、无换行长输出与跨分块的多字节字符。
- **运行事件**：`started / exited / error` 与运行计数广播到悬浮球和设置窗口；日志追加事件在写入成功后广播，供日志页实时追加。

---

## 测试与验证

```bash
npm run typecheck     # 通过
npm test              # 25 项单元测试全部通过
npm run build
npm run test:e2e      # Electron 版：11 个阶段（含 8b / 10b）全部通过（Playwright 驱动真实 Electron 应用）
npm run test:os       # Electron 版：Windows 真实鼠标冒烟全部通过
npm run tauri:e2e     # Tauri 版：7 个阶段（含 5b / 6b）全部通过（WebView2 CDP 驱动共享 React UI）
npm run measure       # Electron 打包版资源采样
npm run measure:tauri # Tauri release 版资源采样
```

- **单元测试**：窗口几何与展开方向、拖动边界约束、Dock 尺寸归一化与 1 px 缩放几何（68 → 80 px：折叠窗口 140 → 165、面板 460×432 → 541×508；140 的折叠尺寸保证阴影不被裁切）、文字图案归一化与校验（1–4 英文字母 / 1–2 中文、英文名 / 中文名自动建议、哈希确定性、内置 0–5 → 随机 6+ 递增序列）、脚本任务识别（脚本扩展名 / PowerShell、cmd、Node、Python 等脚本宿主 / 脚本参数，GUI 程序不计入）、随机构图配方（确定性、400 个样式的对比度 ≥ 4.5:1 / 强调色 ≥ 2.1:1、字号 / 旋转 / 装饰范围约束与组合多样性）、日志路径与文件名清洗、配置校验（含日志开关与 1–100 MB 上限）、`RollingFileWriter`（小上限轮转、单块拆分、5 MB 默认上限、历史淘汰、并发写入、嵌套目录创建）、`StreamDecoder`（逐字节 UTF-8、GB18030 回退、`\r` 进度）、`LogService`（追加、读取、清空、自定义日志目录、按按钮开关与 1 MB 上限实测轮转），以及 `programInfo`（合成 PE 头 Subsystem 解析、窗口模式策略、真实 Windows 程序 notepad / explorer / cmd / powershell 与 `.bat` 的自动分类）。
- **端到端测试**（隔离的临时 `userData` 与工作目录）：
  1. 收纳态启动，窗口 140×140、置顶可见；点击展开期间逐帧采样，验证悬浮球不会在窗口左上角闪出重复影像。
  2. 点击悬浮球展开为 460×432，4 个默认按钮。
  2b. 点击默认「记事本」确实出现带可见窗口的 `notepad.exe` 进程；点击默认「文件」确实出现 `Visible=True` 的文件资源管理器窗口（Shell.Application 检测），并分别验证日志头为 `window:  visible (mode=auto)`。
  3. 真实运行 PowerShell「系统信息」，校验日志头、系统信息输出与 `[EXIT] code=0`。
  4. 右键点击悬浮球打开设置窗口（面板上已无独立设置按钮），悬浮球收起。
  5. 运行日志页读取并展示真实输出、滚动元数据与跟随状态。
  6. 校验外观页只有三张主题卡（新拟态 / 瑞士极简 / 粗野主义，不含玻璃拟态）、2 个 Logo 选项（轨道 / 圆角轨道）与 2 个形状选项；选择「圆角轨道 + 圆角矩形」验证悬浮球实时使用该 Logo 与形状；将 Dock 尺寸设为 80 px，验证收纳窗口 165×165、渲染悬浮球 80 px、展开面板 541×508、读数「悬浮球 80 px · 展开面板 541 × 508 px」，再测试 ±1 px 步进与「重置」回 68 px / 140×140；恢复「轨道 + 圆形」；切换瑞士极简与粗野主义并切回新拟态，悬浮球即时换肤并持久化。
  7. 新建按钮：必需项校验、内置 / 文字图案切换、自动建议（`新按钮 → 新按`）、`ZZ`、点击「换一种构图」改变样式、点击「随机」渲染 `lm-random` 随机构图（`data-style >= 6`、显示「随机构图 #…」与 ∞ 徽标）、再次「换一种构图」编号 +1；4 字母 `ABCD`、中文 `浮坞`（`浮坞设计` 截断）、中文随机样式、无效输入报错、最终 `LG`；参数列表、日志上限设为 10 MB 后日志摘要更新、自动保存、悬浮球同步、重名拦截。
  8. 流式进程：实时日志在进程退出前出现、运行徽标、退出后重载；脚本结束后面板收起时悬浮球上方出现「已完成」胶囊、设置窗口出现完成提示；确认清空日志文件。
  8b. 关闭该按钮的「执行日志」后再运行一次：程序正常执行，但不再创建 `流式输出.log`；运行日志页显示「此按钮已关闭日志 / 日志已关闭」。
  9. 删除按钮并同步到悬浮球。
  10. 通用设置：两个开关、重置悬浮球位置、恢复默认配置（主题 / Logo / 形状 / Dock 尺寸 / 日志开关与上限均回到默认值）。
  10b. 帮助页：6 张帮助卡片，包含 Dock 尺寸与对比度约束说明，设置页不再堆叠说明文字。
  11. 关闭并重新启动应用：主题、配置保持不变；在自动保存防抖触发前立刻关闭窗口的最后一次编辑，也会通过 `beforeunload` 落盘。
- **真实鼠标冒烟**（`scripts/os-smoke.mjs`，Windows）：真实点击首次展开、悬停显示按钮名、点击运行程序、点击透明边缘收起、真实拖动到新位置并落盘、在新位置按上 / 下象限切换展开方向、再次点击收起、右键打开设置全部通过。
- **Tauri 端到端测试**（`scripts/tauri-e2e.mjs`，以隔离的 `FLOATDOCK_DATA_DIR` / `FLOATDOCK_WORKSPACE` 运行 release exe，经 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=…` 连接 CDP）：
  1. 冷启动后视图为 140×140、主题新拟态；点击展开期间逐帧采样确认没有左上角重复悬浮球，展开为 460×432、4 个默认按钮。
  2. 点击「记事本」「文件」分别验证真实可见的 Notepad 窗口与 File Explorer 窗口（Shell.Application `Visible=True`）。
  3. PowerShell 按钮隐藏运行、写日志并出现 `[EXIT] code=0`。
  4. 右键悬浮球打开设置页（导航 5 项）；校验 3 张主题卡、2 个 Logo 与 2 种形状选项，选择「圆角轨道 + 圆角矩形」验证 Tauri 序列化与悬浮球 `data-ball-shape` / `data-logo` 同步；将 Dock 尺寸设为 80 px 验证 WebView2 窗口 165×165、悬浮球 80 px、展开面板 541×508，再重置回 68 px / 140×140 并恢复默认 Logo 与圆形；日志页真实输出，切换三套主题时悬浮球通过 Tauri 事件即时换肤。
  5. 新建按钮并测试文字生成（`ZZ`、中文 `浮坞`、构图切换与随机样式 `lm-random`、4 字母 `VSCO`、最终 `LG`）、日志上限设为 8 MB、自动保存、重名校验、实时日志（首块日志在进程退出前到达）、清空日志。
  5b. 关闭「执行日志」后运行程序：不会创建日志文件，运行日志页显示已关闭状态；随后删除按钮。
  6. 通用设置开关、重置位置、恢复默认（主题回到新拟态、Logo 回到轨道、形状回到圆形、Dock 尺寸回到 68、日志默认开启且上限 5 MB、4 个默认按钮）。
  6b. 帮助页：6 张帮助卡片正常渲染。
  7. 选择瑞士极简并结束进程，重新启动后主题与配置保持。
- **资源测量**：`npm run measure`（Electron）与 `npm run measure:tauri`（Tauri）各完成 6 个场景采样，对比表见[资源占用与轻量化](#资源占用与轻量化)。两者空闲 CPU 均接近 0；Tauri 收纳态专用工作集约 59.4 MB、Electron 约 65.7 MB；Tauri 安装包 1.67 MB、Electron 安装包 107 MB。
- **打包验证**：
  - Electron：`release/win-unpacked/FloatDock.exe` 可启动并完成展开与打开设置；`release/FloatDock-1.0.0-Setup.exe`（107.1 MB）由 electron-builder 26.18.1 成功生成。
  - Tauri：`tauri/src-tauri/target/x86_64-pc-windows-gnu/release/floatdock-tauri.exe`（4.06 MB）通过完整端到端测试；`FloatDock_1.0.0_x64-setup.exe`（1.67 MB）由 Tauri CLI 2.13.1（NSIS 3.13）成功生成，已复制到 `release-tauri/`。

验证环境：Windows 10 19045 x64、Node.js 24.14.0、Electron 42.11.18、Rust 1.100.1（GNU 工具链）+ MinGW-w64 GCC 16.2、Tauri 2.13.1 / Wry 0.58.2、WebView2 Runtime 159.0.4402.55、electron-vite 5.0.0、Vite 7.3.8、React 19.3.1、TypeScript 5.9.3。

---

## 已知说明与边界

- Windows 是主要目标并完成了安装包与真实鼠标验证；macOS / Linux 的平台默认按钮与路径已编写，但未在对应系统上打包或实测（`electron-builder.yml` 目前只配置了 Windows 与 Linux AppImage 目标）。
- 玻璃拟态已按要求移除；三套保留主题均默认关闭硬件加速以降低常驻内存，如更偏好硬件合成可设置 `FLOATDOCK_HARDWARE_ACCELERATION=1`（Electron 与 Tauri 均生效）。Tauri 变体的专属差异与限制见 [Rust + Tauri 变体](#rust--tauri-变体实验)。
- 两套安装包均未签名；如需分发请配置自己的代码签名证书。Tauri 版依赖系统 WebView2，当前构建使用 GNU 工具链与 MinGW 链接器，不要求本机安装 Visual Studio；代价是绿色版 exe 需要同目录的 `WebView2Loader.dll`（安装包、`release-tauri/` 均已包含）。
- 已移除的旧 Logo（对话栈 / 堆栈 / 浮坞 / 环形核心）在旧配置加载时会自动回退为 `orbit`（轨道）；旧文字徽章的 `style` 0–5 保持不变。
- 新拟态悬浮球未展开时阴影曾因 96 × 96 窗口边距不足（14 px）而被透明窗口裁出界线；现在折叠窗口按比例扩大到 140 × 140（36 px 边距），阴影完整显示，视觉上仍可在桌面右下角自然拖放，展开面板尺寸不变。
- Dock 尺寸范围 40–140 px；展开面板在较小屏幕上仍会被限制在显示器工作区内，不会超出屏幕。超小尺寸下按钮与文字会等比缩小，仍可通过「重置」一键回到默认 68 px。
- 日志关闭时不产生新日志文件，但不会删除已有日志；每个按钮的单文件上限可在 1–100 MB 之间设置（默认 5 MB）、保留 3 份历史，因此单个按钮日志总占用上限为上限的 4 倍（默认约 20 MB）。日志查看页只读取当前活动日志文件（不拼接历史备份），历史文件可在日志目录直接查看。
- 悬浮球窗口标题为空，且按钮不再设置原生 `title` 属性，因此 Windows 不会在悬浮球上方显示带背景的「FloatDock」悬停提示；按钮名在展开面板内通过自绘标签显示。Tauri 版使用原生标题栏的设置窗口仍保留「浮坞 FloatDock · 设置」标题。
- 不捕获被启动程序的图形界面内容；仅 `stdout / stderr` 会进入日志。关闭了 `stdin`，因此不适合需要键盘输入的纯控制台交互程序（请改用 `wt.exe` 等 GUI 终端程序；「显示窗口」只改变窗口可见性，不会恢复标准输入）。
- 悬浮球展开后的透明矩形区域在系统层面仍属于悬浮窗；点击空白边缘会直接收起面板，而不是穿透点击下方桌面。点击矩形之外的区域则正常落到其他窗口并触发自动收起（若未关闭该选项）。

---

## License

[MIT](LICENSE)
