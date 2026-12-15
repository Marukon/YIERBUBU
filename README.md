<div align="center">
  <img src="src-tauri/icons/icon.png" alt="YIERBUBU 一二和布布" width="88" height="88" />
  <h1>YIERBUBU · 一二和布布</h1>
  <p>
    <strong>轻量透明置顶的「一二和布布」桌面敲键盘宠物</strong><br />
    <sub>Rust + Tauri v2 + TypeScript Canvas 2D 打造 · 双角色交接换班 · 3D 透视按键投影 · 10 种待机动作 · 休息提醒</sub>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Version-v0.2.0-f28ba6?style=flat-square" alt="Version v0.2.0" />
    <img src="https://img.shields.io/badge/Tauri-v2%20%2B%20Rust-c98660?style=flat-square&logo=tauri&logoColor=fff" alt="Tauri v2 + Rust" />
    <img src="https://img.shields.io/badge/Frontend-TypeScript%20%2B%20Canvas%202D-583a2e?style=flat-square&logo=typescript&logoColor=fff" alt="TypeScript + Canvas 2D" />
    <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%2010%2F11%20%7C%20Ubuntu%20Xorg%20%7C%20Web%20%E9%A2%84%E8%A7%88-818cf8?style=flat-square" alt="Platform macOS, Windows, Ubuntu Xorg & Web" />
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-22c55e?style=flat-square" alt="MIT License" /></a>
  </p>

  <p>
    <a href="#demos"><strong>🎬 动态演示</strong></a> &nbsp;·&nbsp;
    <a href="#whats-new"><strong>🆕 0.1.0 以来的更新</strong></a> &nbsp;·&nbsp;
    <a href="#features"><strong>✨ 特色动画与彩蛋</strong></a> &nbsp;·&nbsp;
    <a href="#interactions"><strong>🎮 交互与待机机制</strong></a> &nbsp;·&nbsp;
    <a href="#settings"><strong>⚙️ 设置与系统托盘</strong></a> &nbsp;·&nbsp;
    <a href="#quickstart"><strong>🛠️ 运行与打包安装</strong></a>
  </p>
</div>

<br />

<a id="demos"></a>

## 🎬 动态演示

<table>
  <tr>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/hero-yier-typing.webp" alt="一二实时敲键、粉光透视按键投影、连击爆汗与揉头互动演示" width="100%" />
      <br />
      <strong>🐼 一二 · 实时敲键 × 粉光投影 × 爆汗 &amp; 揉头</strong>
      <br />
      <sub>全局键鼠实时同步 · 连续速打 3 秒触发努力爆汗 · 左键按头软弹揉头</sub>
    </td>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/hero-character-switch.webp" alt="一二与布布双角色 4.7 秒专属交接换班及布布白光按键投影演示" width="100%" />
      <br />
      <strong>🔄 一二 ↔ 布布 · 4.7s 专属交接换班动画</strong>
      <br />
      <sub>跳下转椅跑动击掌交接 · 一二粉白键帽粉光 / 布布经典灰键帽白光</sub>
    </td>
  </tr>
</table>

### 新增动作

<table>
  <tr>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-cheek-pinch.webp" alt="一二和布布的左脸颊随鼠标拖动被捏长，松手后弹回" width="100%" />
      <br />
      <strong>🫶 捏脸</strong>
      <br />
      <sub>按住左脸颊拖动，松手后软弹回正</sub>
    </td>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-mouse-clicks.webp" alt="布布在键鼠正向和反向时依次按下鼠标左键、右键和滚轮键" width="100%" />
      <br />
      <strong>🖱️ 鼠标按键</strong>
      <br />
      <sub>正向和反向各演示一次左键、右键和滚轮键</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-eat-noodles.webp" alt="一二端起泡面杯，用叉子挑起面条嗦面" width="100%" />
      <br />
      <strong>🍜 吃泡面</strong>
      <br />
      <sub>右键 → 互动 → 吃点啥 → 吃泡面</sub>
    </td>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-eat-drumstick.webp" alt="布布举起鸡腿咬下一口，鼓着脸颊咀嚼" width="100%" />
      <br />
      <strong>🍗 吃鸡腿</strong>
      <br />
      <sub>右键 → 互动 → 吃点啥 → 吃鸡腿</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-cheek-rub.webp" alt="布布抬起双爪揉自己的脸颊" width="100%" />
      <br />
      <strong>🥰 揉脸</strong>
    </td>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-stretch.webp" alt="一二把转椅滑离键盘，举起双爪伸懒腰后回到工位" width="100%" />
      <br />
      <strong>🙌 伸懒腰</strong>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-whistle.webp" alt="布布左右张望着吹口哨，金色音符从嘴边飘起" width="100%" />
      <br />
      <strong>🎵 吹口哨</strong>
    </td>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-character-idles.webp" alt="一二用化妆镜和粉扑补妆，随后展示布布抠鼻屎" width="100%" />
      <br />
      <strong>🎀 一二补妆 · 布布抠鼻屎</strong>
    </td>
  </tr>
</table>

揉脸、伸懒腰、吹口哨和角色专属动作都可以在短待机时随机触发，也可以通过右键菜单的「互动 → 做点啥」点播。[查看待机规则和休息提醒演示](#interactions)

---

<a id="whats-new"></a>

## 🆕 v0.1.0 以来的新增特性

- 新增**拖动捏脸、鼠标三键动效和 7 个动作**。桌宠右键菜单可让另一位角色交班，也可在「吃点啥」「喝点啥」「做点啥」中点播动作。
- **休息提醒**支持自定义间隔和触发条件。到点后桌宠会揉脸提醒，点击气泡就一起伸懒腰。
- 键盘可选 **87 / 98 / 104 / 108 键**布局，键鼠可反向摆放。桌宠支持透明度调节、开机自启动和单实例运行。鼠标穿透会记住开关状态，指针经过桌宠时会降低桌宠透明度。
- **macOS** 支持全局键鼠同步、菜单栏和程序坞操作、在全屏应用上方显示，并配置了通用 DMG 构建。**Ubuntu** 新增 X11 全局键鼠输入、托盘和 `.deb` 打包。[Ubuntu 安装说明](#ubuntu)
- **Windows 游戏模式**支持以管理员身份重启和通过任务计划程序自启动。Windows 后台键鼠响应及窗口置顶更稳定，桌宠窗口会从任务栏隐藏。
- **Windows、macOS 和 Linux** 均支持应用内手动检查更新和启动时自动检查。检查与下载优先使用 GitCode，失败后回退 GitHub。
- 摸鱼、捏脸、补妆、吹口哨和伸懒腰等改用 **Canvas 2D 矢量绘制**。Windows 和 macOS 按需创建桌宠菜单窗口，Windows 会暂停隐藏窗口的 WebView2。

---

<a id="features"></a>

## ✨ 核心特性与动态彩蛋

<table>
  <tr>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-entrance-exit.webp" alt="开机从键盘后粗现出场与托盘退出一脚蹬桌下班动画演示" width="100%" />
      <br />
      <strong>✨ 开机「粗现」出场 × 🚪 托盘「蹬桌下班」退场</strong>
      <br />
      <sub>启动时从键盘后探头粗现就座 · 托盘退出时皱眉一脚蹬飞键盘，手写「下班」潇洒离场</sub>
    </td>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-idle-fishing-phone.webp" alt="长待机自动轮换：一二转椅摸鱼与布布左右放风偷偷玩手机演示" width="100%" />
      <br />
      <strong>🐟 长待机轮换：转椅摸鱼 × 📱 偷偷玩手机</strong>
      <br />
      <sub>无操作满 2 分钟自动轮换：滑离工位翘脚拍大鱼「摸鱼中…」，或左右放风偷偷低头刷手机</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-idle-drinks.webp" alt="短待机随机小憩：一二喝热茶与布布吸珍珠奶茶演示" width="100%" />
      <br />
      <strong>☕ 短待机小憩：喝热茶 × 🧋 吸珍珠奶茶</strong>
      <br />
      <sub>闲置 25–45 秒随机触发：端起热茶吹气啜饮露笑颜，或举起珍珠奶茶猛吸「滋~」</sub>
    </td>
    <td align="center" width="50%" valign="top">
      <img src="docs/demos/demo-sleep-settings.webp" alt="深夜或深度挂机趴桌打瞌睡惊醒以及独立设置窗与系统托盘预览" width="100%" />
      <br />
      <strong>💤 深夜趴睡惊醒 × ⚙️ 独立设置窗 &amp; 托盘控制</strong>
      <br />
      <sub>深夜或久坐不动自动趴桌飘 Zzz，键鼠一动立即惊醒回工位；从桌宠右键菜单进入设置</sub>
    </td>
  </tr>
</table>

- **🐼🐻 一二 & 布布双角色 + 交接换班**：依据标准三视图精细绘制，两只角色拥有专属配色键帽、小鼠与办公转椅；切换角色时完整播放 4.7 秒跳椅击掌换班动画。
- **⌨️ 全局键鼠同步 + 视线追踪 + 疾速爆汗**：即使焦点在其他应用，桌宠依然实时跟敲按键、滑动鼠标并随键位方向转动视线；连续快速敲击超过 3 秒还会努力冒汗。
- **✨ 3D 透视按键投影（默认关闭）**：开启后敲击键帽会沿原透视向上放大并伴随立体光柱淡出——**一二**为键帽同款粉光，**布布**为清爽白光。
- 拖动头顶可**揉头**，拖动左侧脸颊可**捏脸**，拖动身体或键盘可移动窗口。轻点键帽也能直接敲键。
- 桌宠会随闲置时间随机小憩、摸鱼、玩手机或趴桌打盹，共有 **10 种待机动作**。启动时从键盘后「粗现」，退出时「蹬桌下班」。
- 桌宠的**透明无边框窗口**支持多屏位置记忆与防越界缩放。系统关闭动画效果时，桌宠仍会播放角色动作。

---

<a id="interactions"></a>

## 🎮 交互操作与生态待机机制

### 桌面交互一览

| 操作方式 | 触发效果 |
| --- | --- |
| **左键按住头顶拖动** | 揉一二 / 布布的头，脑袋随拖动方向软弹摇摆 |
| **左键按住左侧脸颊拖动** | 捏一二 / 布布的脸，脸颊随鼠标拖动方向与距离拉扯，松手后软弹回正 |
| **左键拖动身体或键盘** | 自由移动透明桌宠窗口，自动记住跨屏位置 |
| **轻点桌宠键帽** | 直接触发对应键帽敲击与按键投影 |
| **全局敲键盘 / 移鼠标 / 滚轮** | 前台应用照常接收输入，桌宠同步敲键、握鼠和响应活动 |
| **按下鼠标左键、右键或滚轮键** | 桌宠同步按下对应鼠标键并播放动效，键鼠正向和反向均可用 |
| **右键点击角色（Windows / macOS / Linux）** | 打开快捷菜单，可进入设置、让一二 / 布布交班、点播互动、隐藏桌宠、暂停键鼠响应、开启鼠标穿透或退出 |
| **右键点击 macOS 程序坞中的桌宠图标** | 打开设置、显示已隐藏的桌宠、关闭鼠标穿透或重置位置 |
| **桌宠已隐藏或开启穿透时点按 macOS 程序坞图标** | 重新显示桌宠并恢复鼠标点击 |
| **右键点击 Windows 托盘图标 / 点击 macOS 菜单栏或 Linux 托盘图标** | 呼出托盘快捷菜单（设置、显示/隐藏、暂停、穿透、重置、退出） |

> macOS 开启「在全屏应用上方显示」后，程序坞图标会隐藏，以上程序坞操作请改用菜单栏图标。

### 右键菜单可点播的动作

| 互动分类 | 可点播动作 |
| --- | --- |
| 吃点啥 | 吃泡面、吃鸡腿 |
| 喝点啥 | 喝热茶、喝珍珠奶茶 |
| 做点啥 | 揉脸、伸懒腰、吹口哨，以及当前角色的专属动作（一二补妆 / 布布抠鼻屎） |

点播动作播放期间，前台应用照常接收键鼠输入。

### 生态待机时间轴

| 待机阶段 | 触发条件 | 演出动作 |
| --- | --- | --- |
| **短待机小憩** | 闲置 25–45 秒（35% 概率，3 分钟冷却） | 随机播放 **☕ 喝热茶**、**🧋 喝珍珠奶茶**、**🥰 揉脸**、**🙌 伸懒腰**、**🎵 吹口哨**、**🎀 补妆** 或 **抠鼻屎**。补妆仅一二可触发，抠鼻屎仅布布可触发，吹口哨的抽选权重是其他单个短待机动作的一半 |
| **长待机摸鱼** | 常规时段连续无操作满 2 分钟 | 自动轮换 **🐟 转椅摸鱼** 与 **📱 偷偷玩手机** |
| **深夜 / 深度打盹** | 深夜 `23:00–05:00` 满 2 分钟，或任意时段满 8 分钟 | 进入 **💤 趴桌打瞌睡**（飘 Zzz），任意键鼠输入即刻惊醒回工位 |

暂停键鼠响应后，桌宠仍会播放待机动画。

### 休息提醒

在桌面版「设置 → 休息提醒」中开启，默认间隔为 30 分钟。选择「未触发摸鱼动作」时，每次开始转椅摸鱼或偷偷玩手机都会重新计时。选择「到时间就提醒」时，按设定间隔提醒。

到点后桌宠会揉脸并显示「休息时间到」。3 秒后出现「点我伸懒腰」气泡，在 60 秒内点击会播放伸懒腰动画，超时后桌宠会自行收起提醒。

<p align="center">
  <img src="docs/demos/demo-rest-reminder.webp" alt="一二揉脸时显示休息时间到，点击气泡后放下双爪并伸懒腰" width="50%" />
</p>

---

<a id="settings"></a>

## ⚙️ 独立设置与系统托盘

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>🎛️ 独立设置窗口（右键角色后选择「设置…」）</strong>
      <ul>
        <li><strong>角色切换</strong>：在「一二」与「布布」间实时交接切换</li>
        <li><strong>无级缩放</strong>：<code>25%</code> – <code>150%</code> 实时调整窗口尺寸，自动夹紧防止越出屏幕</li>
        <li><strong>透明度</strong>可在 <code>10%</code> 到 <code>100%</code> 之间实时调整。开启鼠标穿透后，指针移到桌宠上时，透明度最高为 <code>50%</code></li>
        <li><strong>始终置顶</strong>：一键开关窗口置顶层级</li>
        <li><strong>在全屏应用上方显示</strong>（仅 macOS，默认关闭）：其他应用进入全屏时桌宠仍然可见；受系统限制，开启后会隐藏程序坞图标与 ⌘Tab 入口</li>
        <li>开启<strong>开机自启动</strong>后，登录系统时会启动桌宠。Windows 可选「以游戏模式自启动」</li>
        <li>Windows 的<strong>游戏模式</strong>会以管理员身份重启桌宠，可在使用以管理员身份运行的应用或游戏时继续同步键鼠</li>
        <li><strong>按键投影</strong>：一键开关立体光柱与浮起键帽投影（默认关闭）</li>
        <li><strong>键鼠方向</strong>：默认「正向」，选择「反向」可将键盘和鼠标转向一二或布布</li>
        <li><strong>键盘布局</strong>支持 87、98、104 和 108 键，默认 87 键</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <strong>📌 系统托盘 / macOS 菜单栏菜单（一二头像）</strong>
      <ul>
        <li><strong>设置</strong>：快速唤起独立设置窗口</li>
        <li><strong>隐藏 / 显示桌宠</strong>：随时收起或恢复桌宠画面</li>
        <li><strong>暂停 / 恢复键鼠响应</strong>：临时停止监听键鼠动作</li>
        <li><strong>开启 / 关闭鼠标穿透</strong>：穿透点击下方窗口，办公游戏零遮挡</li>
        <li><strong>重置位置 / 退出</strong>：一键归位主屏右下角，或播放「蹬桌下班」动画后退出</li>
      </ul>
    </td>
  </tr>
</table>

### 版本与更新

在「设置 → 版本与更新」可以查看版本并点击「检查更新」。切换到「自动更新」时会立即检查，之后每次启动时也会检查。发现新版本后，由你确认安装。自建安装包需配置更新公钥，发布时需提供签名和更新清单。[三平台发版指南](docs/release-guide.md)

> [!NOTE]
> **本地隐私与配置持久化**：其他窗口获得焦点时，所有键盘与鼠标输入仍由前台应用正常接收，桌宠仅在本机内存中使用动作事件驱动画面动画，不记录也不上传任何输入内容。所有偏好设置与窗口坐标自动保存在 Windows `%APPDATA%\local.yierbubu.app\desktop.json` 或 macOS `~/Library/Application Support/local.yierbubu.desktop/desktop.json`，或 Linux `~/.config/local.yierbubu.app/desktop.json`。

---

<a id="quickstart"></a>

## 🛠️ 本地运行与打包安装

前置环境：**Node.js 18+**、**Rust (`cargo`)**（仅桌面端构建需要；纯浏览器预览只需 Node.js）。

```bash
# 1. 安装依赖
npm install

# 2. 启动桌面透明桌宠（Tauri v2 开发模式，默认占用 1420 端口）
npm run tauri:dev

# 或：仅在浏览器中快速预览（与桌面开发模式共用 1420 端口）
npm run dev
```

### 打包 macOS 应用与 DMG 安装镜像

在 macOS 上执行：

```bash
npm run tauri:build
```

构建完成后，会在以下路径生成 macOS 应用包与 DMG 安装镜像：

```text
src-tauri/target/release/bundle/macos/YIERBUBU.app
src-tauri/target/release/bundle/dmg/YIERBUBU_<版本>_<架构>.dmg
```

其中 `<架构>` 在 Apple Silicon 上为 `aarch64`，在 Intel Mac 上为 `x64`。

- 将 `YIERBUBU.app` 拖入「应用程序」文件夹即可使用。
- GitHub Actions 的 macOS 构建会生成同时支持 Apple Silicon 与 Intel 的 `_universal.dmg`。
- 首次开启后台全局键鼠同步时，请从菜单栏或右键桌宠打开「设置…」，在「全局键鼠同步」中点击「请求授权」，并在系统设置的 **隐私与安全性 → 输入监控** 中允许 `YIERBUBU`（如系统提示请重新打开应用）。
- 本地构建使用临时（ad-hoc）签名且未经 Apple 公证，适合在本机使用；直接分发给其他 Mac 会被 Gatekeeper 拦截。
- 临时签名下，每次重新构建或升级后「输入监控」授权都会失效：请在系统设置中移除旧的 `YIERBUBU` 条目后重新授权，或执行 `tccutil reset ListenEvent local.yierbubu.desktop`。

### 打包 Windows 标准安装程序

```bash
npm run tauri:build
```

构建完成后，会在以下路径生成标准 **NSIS 安装包**：

```text
src-tauri/target/release/bundle/nsis/YIERBUBU_<版本>_x64-setup.exe
```

<details>
<summary>📦 <b>安装、卸载与跨版本覆盖升级说明</b></summary>

<br />

- 安装包会将程序安装至独立目录，自动创建快捷方式，并在 Windows「已安装的应用」中注册标准卸载项。
- 后续版本升级只需更新版本号并重新执行 `npm run tauri:build`，直接运行新版安装程序即可**覆盖升级并完整保留用户配置**（`%APPDATA%\local.yierbubu.app\desktop.json`）。
- 如需校验前端 TypeScript 与 Vite 产物，可单独执行 `npm run build`。

</details>

<a id="ubuntu"></a>

### Ubuntu 22.04 / 24.04 运行与打包

Ubuntu 移植包含 Linux 输入监听、托盘菜单和 `.deb` 打包配置，仍待 Ubuntu 实机验收。要使用全局键鼠同步，请登录 **Ubuntu on Xorg（X11）**。Wayland 下仅响应桌宠窗口内的键鼠输入，置顶和位置恢复可能受桌面环境限制。

推荐使用 Node.js 22。运行或构建桌面版前，请启用 Universe 软件源并安装 WebKitGTK 4.1 等系统依赖。需要兼容两个 Ubuntu 版本时，请在 **Ubuntu 22.04 amd64** 上构建。[Ubuntu 22.04 兼容说明](docs/ubuntu-22.04.md) · [依赖安装、构建和验收步骤](docs/ubuntu-24.04.md)

```bash
npm ci
npm run tauri:build -- --bundles deb -- --locked
sudo apt install ./src-tauri/target/release/bundle/deb/*.deb
```

安装后从应用列表启动 **YIERBUBU**，或执行 `yierbubu`。Linux 配置默认保存在 `~/.config/local.yierbubu.app/desktop.json`（可由 `XDG_CONFIG_HOME` 改变）。Ubuntu 构建工作流会在 22.04 上运行输入解码测试、Xvfb 原始按键事件测试并生成 `.deb`，随后分别在 22.04 / 24.04 上安装该包并检查动态库。两个版本的检查通过后，标签构建才会发布安装包；该流程需推送到 GitHub 后运行。

---

## 🎨 外置角色包（`.ybpack`）

桌面版支持离线导入符合 v1 矢量格式的双人外置角色包（`.ybpack`），可在设置页随时导入、切换成员、切回一二/布布或卸载，不影响原有内置动画与配置：

- **用户导入与作者制作教程**：[外置角色包用户与作者指南](docs/character-pack-guide.md)
- **v1 数据格式与错误码规范**：[外置角色包格式规范](docs/character-pack-format.md)
- **可复制样包目录**：[examples/character-packs/sprouts-starter/](examples/character-packs/sprouts-starter/)
- **离线校验与打包命令**：`node scripts/ybpack.mjs validate <目录或.ybpack>` / `node scripts/ybpack.mjs pack <目录> -o <输出.ybpack>`

---

## 📄 开源协议

本项目基于 [MIT License](./LICENSE) 开源。

---

## 赞赏作者

<p align="center">
  <a href="docs/wechat-appreciation.jpg">
    <img src="docs/wechat-appreciation.jpg" alt="微信赞赏码" width="360" />
  </a>
</p>
