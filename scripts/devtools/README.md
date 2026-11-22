# 调试脚本（Windows）

这些是开发时用的"远程手"，只在本机跑着的鲸聊窗口上操作，不参与打包，也不影响用户。
全部依赖 Windows 的 user32（鼠标/键盘注入 + PrintWindow），需要在有桌面的会话里跑。

| 脚本 | 干什么 | 例子 |
|---|---|---|
| `shot-window.ps1` | 用 PrintWindow 抓鲸聊主窗口（不受遮挡影响） | `-Out build\shot.png` |
| `click-at.ps1` | 窗口内坐标左键单击 | `-X 143 -Y 397` |
| `right-click.ps1` | 窗口内坐标右键（用来测引用回复） | `-X 492 -Y 178` |
| `long-press.ps1` | 按住不放（测长按进多选） | `-X 492 -Y 333 -Ms 800` |
| `shift-click.ps1` | 按住 Shift 点击（测连选） | `-X 1017 -Y 257 -Shift` |
| `move-to.ps1` | 只移动鼠标（触发 hover 才出现的按钮） | `-X 600 -Y 536` |
| `scroll-top.ps1` | 反复向下滑直到画面稳定（把列表滑到顶） | — |
| `winfo.ps1` | 打印主窗口矩形/是否可用 + 当前前台窗口 | — |

## 踩过的坑

- **前台窗口不是鲸聊时，点击会落到别的窗口上**。典型是保存文件后 `showItemInFolder` 打开了资源管理器；
  先关掉资源管理器窗口，再跑 `SetForegroundWindow`。
- 截图用 `PrintWindow(hwnd, hdc, 2)`，这样即使窗口被挡住也能拿到画面。
- 手机端坐标以 `adb shell uiautomator dump` 的 bounds 为准，别凭截图目测。

## 手机端常用命令

```powershell
adb shell uiautomator dump /sdcard/ui.xml; adb pull /sdcard/ui.xml build\ui.xml
adb shell input tap <x> <y>
adb shell input swipe <x1> <y1> <x2> <y2> <durationMs>   # 原地按住 = 长按
adb shell input text "ascii only"
adb shell screencap -p /sdcard/s.png; adb pull /sdcard/s.png build\phone.png
```
