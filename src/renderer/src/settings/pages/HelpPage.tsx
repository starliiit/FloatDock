import {
  BALL_SHAPES,
  DEFAULT_DOCK_SIZE,
  DEFAULT_LOG_MAX_MB,
  DOCK_SIZE_MAX,
  DOCK_SIZE_MIN,
  LETTER_STYLE_COUNT,
  LOG_BACKUPS,
  LOG_MAX_MB,
  LOG_MIN_MB,
  LOGO_LIST,
  MAX_BUTTONS,
  THEME_LIST
} from '@shared/constants';
import type { AppInfo } from '@shared/types';
import { UiIcon, type UiIconName } from '../../components/UiIcon';

interface HelpCardProps {
  icon: UiIconName;
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}

function HelpCard({ icon, eyebrow, title, children }: HelpCardProps): React.JSX.Element {
  return (
    <section className="card help-card">
      <header className="help-card__head">
        <span className="help-card__icon">
          <UiIcon name={icon} size={18} />
        </span>
        <div>
          <span className="overline">{eyebrow}</span>
          <h2>{title}</h2>
        </div>
      </header>
      <div className="help-card__body">{children}</div>
    </section>
  );
}

export function HelpPage({ info }: { info: AppInfo }): React.JSX.Element {
  return (
    <div className="page-scroll help-page">
      <div className="help-grid">
        <HelpCard icon="mouse" eyebrow="QUICK START" title="快速上手">
          <dl className="help-keys">
            <div>
              <dt>左键点击</dt>
              <dd>展开或收起动作按钮</dd>
            </div>
            <div>
              <dt>按住拖动</dt>
              <dd>把悬浮球移到桌面任意位置</dd>
            </div>
            <div>
              <dt>右键点击</dt>
              <dd>打开设置（悬浮球或展开面板都可以）</dd>
            </div>
            <div>
              <dt>Esc</dt>
              <dd>当悬浮球持有焦点时收起面板</dd>
            </div>
            <div>
              <dt>托盘菜单</dt>
              <dd>显示 / 隐藏悬浮球、打开设置、退出浮坞</dd>
            </div>
          </dl>
        </HelpCard>

        <HelpCard icon="grid" eyebrow="BUTTONS" title="按钮配置">
          <ul className="help-list">
            <li>
              每个按钮由「程序或命令 + 启动参数 + 工作目录」定义，最多 {MAX_BUTTONS} 个。
            </li>
            <li>
              <strong>程序或命令</strong>可填写 PATH 中的命令名，也可以浏览选择本机的可执行文件或脚本。
            </li>
            <li>
              <strong>启动参数</strong>每行一个完整参数，空格无需转义，空行会被忽略。
            </li>
            <li>
              <strong>窗口显示</strong>：「自动」会识别程序类型——记事本、文件管理器等图形程序正常显示窗口，PowerShell、Node 等命令行程序隐藏控制台；
              「显示窗口 / 隐藏窗口」则强制指定。
            </li>
            <li>
              <strong>工作目录</strong>需要完整路径；程序在此目录中运行并写入默认日志，目录不存在时会自动创建。
            </li>
            <li>
              执行脚本的任务（直接选择 <code>.bat</code> / <code>.cmd</code> / <code>.ps1</code> / <code>.py</code> / <code>.js</code> 等脚本文件，或通过 PowerShell、cmd、Node、Python 等解释器启动）在结束时弹出「已完成」提示；退出码非 0 时提示执行失败。面板收起时提示会以小胶囊显示在悬浮球上方。
            </li>
            <li>所有修改会自动保存，并立即同步到悬浮球；校验未通过时不会保存。</li>
          </ul>
        </HelpCard>

        <HelpCard icon="logs" eyebrow="RUN LOGS" title="执行日志">
          <ul className="help-list">
            <li>
              每个按钮可以单独<strong>开启或关闭执行日志</strong>。关闭后程序照常运行，但不会创建或写入日志文件；已有旧日志仍可查看或清空。
            </li>
            <li>
              默认写入<strong>工作目录</strong>，也可以指定单独的日志目录。
            </li>
            <li>
              单文件上限可在 <strong>{LOG_MIN_MB}–{LOG_MAX_MB} MB</strong> 之间设置（默认 {DEFAULT_LOG_MAX_MB} MB）；
              写满后自动滚动为 <code>.log.1 → .log.2 → .log.3</code>，最多保留 {LOG_BACKUPS} 份历史，最旧一份自动淘汰。
            </li>
            <li>
              文件名默认为 <code>&lt;按钮名&gt;.log</code>；按钮名中的非法路径字符会被移除，空白折叠为 <code>-</code>。
            </li>
            <li>
              运行日志页实时追加 stdout / stderr，并显示运行状态、退出码与占用情况；「清空」会删除当前日志和全部历史备份。
            </li>
          </ul>
        </HelpCard>

        <HelpCard icon="sparkles" eyebrow="GLYPHS" title="文字图案">
          <ul className="help-list">
            <li>
              输入 <strong>1–4 个英文字母</strong>（自动转为大写）或 <strong>1–2 个中文字</strong>（支持输入法组合输入）。数字与符号会被自动忽略。
            </li>
            <li>
              切换到「文字生成」时会自动从按钮名中提取：优先英文字母（最多 4 个），否则取前两个中文字。
            </li>
            <li>
              前 {LETTER_STYLE_COUNT} 种内置构图覆盖 6 套常用配色与版式；点击「换一种构图」会依次切换内置样式，随后进入编号不设上限的<strong>随机组合样式</strong>。
            </li>
            <li>
              「随机」按钮直接抽取一种随机构图。每次随机都以样式编号为种子确定性生成，同一编号始终得到同一图案。
            </li>
            <li>
              随机构图带有约束：配色以常见配色方案为基础做小幅色相 / 明度波动，并保证文字与背景对比度不低于 4.5:1；文字始终落在安全区内，字号、旋转角度与位置都有上限；装饰图形避让文字区域，避免出现看不清或过于离谱的按钮。
            </li>
            <li>原两个字母的哈希保持兼容，例如默认按钮「系统信息」的 SI 徽章样式不变。</li>
          </ul>
        </HelpCard>

        <HelpCard icon="palette" eyebrow="APPEARANCE" title="外观与尺寸">
          <ul className="help-list">
            <li>
              <strong>主题风格</strong>：
              {THEME_LIST.map((theme, index) => (
                <span key={theme.id}>
                  {index > 0 ? '；' : ''}
                  {theme.name}（{theme.tagline}）
                </span>
              ))}
              。三套主题会同步作用于悬浮球、展开面板与提示。
            </li>
            <li>
              <strong>悬浮球 Logo</strong>：
              {LOGO_LIST.map((logo, index) => (
                <span key={logo.id}>
                  {index > 0 ? '、' : ''}
                  {logo.name}（{logo.description}）
                </span>
              ))}
              。
            </li>
            <li>
              <strong>悬浮球形状</strong>：
              {BALL_SHAPES.map((shape, index) => (
                <span key={shape.id}>
                  {index > 0 ? '，' : ''}
                  {shape.name}
                </span>
              ))}
              ，可与任意主题、Logo 组合。
            </li>
            <li>
              <strong>Dock 尺寸</strong>：悬浮球与展开面板作为一个整体等比缩放，范围 {DOCK_SIZE_MIN}–{DOCK_SIZE_MAX} px，默认 {DEFAULT_DOCK_SIZE} px，支持以 1 px 为单位精确调整（数值框、滑块与 ±1 按钮）。
            </li>
            <li>悬浮球默认停在屏幕右下角，展开面板会朝靠近屏幕中心的方向打开并自动避开屏幕边缘。</li>
          </ul>
        </HelpCard>

        <HelpCard icon="sliders" eyebrow="DATA" title="数据与恢复">
          <ul className="help-list">
            <li>
              <strong>开机自动启动</strong>：登录系统后自动启动浮坞，悬浮球回到上次停留的位置。
            </li>
            <li>
              <strong>点击外部自动收起</strong>：展开后焦点移到其他窗口时自动收回按钮；关闭后需要再次点击悬浮球收起。
            </li>
            <li>
              <strong>恢复默认配置</strong>：主题、Logo、形状、Dock 尺寸、按钮与偏好都会回到初始状态，已生成的日志文件不会被删除。
            </li>
            <li>
              配置文件：<code>{info.configFile}</code>
            </li>
            <li>所有配置与日志只保存在本机，浮坞不会上传任何执行内容。</li>
          </ul>
        </HelpCard>
      </div>
    </div>
  );
}
