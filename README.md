# Expand Sidebars Outward

Open the **left or right sidebar** without squeezing your note. Expand Sidebars Outward widens the desktop window as the sidebar opens and shrinks it back as it closes. With enough space on screen, your text stays in place and your lines keep the same breaks.

![Opening the left sidebar makes the paragraph wrap from two lines to four by default. With Expand Sidebars Outward, it stays on two lines.](./assets/sidebar-comparison.gif)

*Same note and starting window size, shown in slow motion. Watch the “Coastal trail” heading as the file explorer opens and closes.*

[中文说明](#中文说明)

## How it works

Try it with a note open in a non-maximized window. Leave some space on both sides of the window, then use the usual sidebar buttons, commands, or hotkeys. There’s nothing to configure.

- **Toggle the left sidebar** to open the file explorer. The left edge of the window moves left while the right edge stays put.
- **Toggle the right sidebar** to check the outline or backlinks. The right edge moves right while the left edge stays put.
- **Close either sidebar** and the same edge moves back. Both sidebars keep their native animation. On Windows, the window makes room once before the left sidebar opens and shrinks once after it closes to reduce flicker. A brief jump can still occur during that resize.

For example, opening a 300 px sidebar in a 900 px window makes the window 1,200 px wide when there’s room. The editor keeps its width throughout the animation. Drag a sidebar divider as usual to change its width. The next toggle uses the new width.

## Manual installation

Download the ZIP or the three plugin files from the [latest release](https://github.com/Wangjianhui2003/obsidian-expand-sidebars-outward/releases/latest).

1. Create `.obsidian/plugins/expand-sidebars-outward/` inside your vault. If you use a custom configuration folder, replace `.obsidian` with its name.
2. Copy `main.js`, `manifest.json`, and `styles.css` directly into that folder. If you have a ZIP containing the `expand-sidebars-outward` folder, extract it into `.obsidian/plugins/` instead.
3. Restart Obsidian and enable **Expand Sidebars Outward** under **Settings → Community plugins**. Allow community plugins if prompted.

The plugin doesn’t read or modify your notes or make network requests. Disabling it restores the default sidebar behavior and leaves the window at its current size.

## Window behavior and limitations

- **Desktop main window only.** Maximized, full-screen, and non-resizable windows keep Obsidian’s default behavior. If the window isn’t expanding, restore it to a normal window first.
- **Near a screen edge**, the window can shift sideways to keep the editor width. If the entire window still won’t fit, the editor narrows. Closing the sidebar tries to restore the original window position and size unless you’ve moved or resized it yourself.
- **Window managers and themes** can affect the result. Some tiling window managers and Wayland environments restrict window movement or resizing. Themes and plugins that replace or float the sidebars can also change how their width is measured.

## 中文说明

**让 Obsidian 左右侧栏向外展开，开关侧栏时尽量保持正文位置和宽度。** 打开文件列表、查看大纲或反向链接时，窗口会跟着侧栏变宽。收起侧栏，窗口随之缩回。只要屏幕空间足够，正在读的那一行就能留在原处，文字也不会因为侧栏开合而重新换行。

[查看上方慢放对比动图](./assets/sidebar-comparison.gif)。打开左侧栏后，默认模式下首段从两行变为四行。启用插件后，标题留在原位，首段仍是两行。

### 使用方法

在桌面版主窗口中退出最大化或全屏，给窗口两侧留一些空间。照常使用侧栏按钮、命令或快捷键即可，无需配置。

- 打开左侧栏，窗口左边缘向左移动。打开右侧栏，右边缘向右移动。关闭时对应的边缘移回，保留原生开合动画。Windows 下，窗口在左侧栏展开前一次性腾出空间，收起后再缩回，以减少闪烁。调整窗口时仍可能短暂跳动。
- 拖动分隔线可以照常调整侧栏宽度，下次开合会沿用新宽度。
- 靠近屏幕边缘时，窗口会平移以保留正文宽度。整块屏幕都放不下时，正文仍会变窄。如果没有手动移动或缩放窗口，收起侧栏时会尽量恢复原来的位置和尺寸。

### 手动安装

从 [最新发布页](https://github.com/Wangjianhui2003/obsidian-expand-sidebars-outward/releases/latest) 下载插件 ZIP 或下方提到的三个文件。

1. 在笔记库中创建 `.obsidian/plugins/expand-sidebars-outward/`，将 `main.js`、`manifest.json` 和 `styles.css` 直接放入其中。如果压缩包已包含 `expand-sidebars-outward` 文件夹，解压到 `.obsidian/plugins/` 即可。使用自定义配置目录时，请替换路径中的 `.obsidian`。
2. 重启 Obsidian，进入「设置 → 第三方插件」，按提示允许第三方插件并启用 **Expand Sidebars Outward**。

插件不读写笔记，不联网。停用后恢复原生侧栏行为，窗口保留当前尺寸。

仅支持桌面版主窗口。最大化、全屏或禁止调整大小时，侧栏沿用原生行为。部分平铺式窗口管理器和 Wayland 环境会限制窗口移动或缩放。改变侧栏布局的主题和浮动侧栏插件也可能影响效果。

## Development and testing

`main.js` is the CommonJS source. No build step is required. The desktop tests use Node.js and Playwright to launch Obsidian with a temporary profile and vault. They enable the plugin only in that vault and remove the temporary files on exit.

From the repository root, run `npm install --no-save playwright`, then use the command for your system with the path to your Obsidian executable.

**Linux**

```sh
OBSIDIAN_BIN=/path/to/obsidian node tests/desktop.cjs
```

**Windows PowerShell**

```powershell
$env:OBSIDIAN_BIN = "C:\Program Files\Obsidian\Obsidian.exe"
node tests/desktop.cjs
```

The tests cover sidebar buttons and commands, text position during animation, interrupted and simultaneous toggles, screen edges, 125% zoom, divider dragging, maximized windows, document full-screen mode, and plugin unload. To check system full-screen mode manually, toggle a sidebar in full screen and again after returning to a normal window.
