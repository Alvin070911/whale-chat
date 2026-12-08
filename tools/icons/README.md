# 鲸聊 UI 图标 v1（重做版）

按《图标清单》第八节交付规格制作。24×24 画布，内容在 2px 安全区内，线宽 1.5，圆头圆角，单色可继承颜色。

## 目录
| 目录 / 文件 | 内容 |
|---|---|
| `svg/` | 一个图标一个 SVG（线宽 1.5），文件名 = 组件名风格（`chat.svg`、`heart.svg` / `heart-filled.svg`） |
| `svg-sm/` | 小尺寸版（线宽 1.75，给 12–14px 用） |
| `android/drawable/` | VectorDrawable `ic_*.xml` + `ic_notify.xml`（通知栏，纯 alpha 鲸鱼剪影） |
| `android/mipmap-*/` | 旧机型 `ic_launcher.png` / `ic_launcher_round.png`（5 档密度） |
| `android/mipmap-anydpi-v26/` | 自适应图标 xml（含 Android 13 单色主题图标） |
| `android/drawable-xxxhdpi/` | 自适应前景 / 背景 / 单色 432×432 PNG |
| `desktop/` | `Icons.tsx`（直接替换）、`icon.ico`、`icon-256.png`、`tray.ico` |
| `brand/` | 品牌源文件：`icon.svg`、`icon-round.svg`、`tray.svg`、自适应分层 svg、`icon-1024.png`、`icon-512-store.png` |
| `tools/build_icons.py` | 生成脚本：图标源都在里面，改一处，三端同步重新生成 |
| `INDEX.md` | 编号 ↔ 文件 ↔ 组件 ↔ 安卓 drawable 对照表 |
| `preview.png` | 全部图标总览 |

## 接入说明
- 桌面：`desktop/Icons.tsx` 导出的组件名沿用原名（`ChatIcon` 等）。`WhaleLogo` ≥32px 自动切换为大尺寸实心形；≤14px 自动线宽 1.75。点赞用 `HeartIcon`（空心）/ `HeartFilled`（实心），或 `HeartIconStateful filled`。
- 安卓：`ic_*.xml` 覆盖 `res/drawable/`；Canvas 版 `WhaleGlyphs.kt` 可以删掉，统一用 VectorDrawable。

## 说明
- 电话接听 / 挂断（`PhoneIcon`、`PhoneOffIcon`）通话功能已移除，没有重做，建议直接删除组件。
- 新增图标：`at`（替换文字 @）、`album`、设置页 6 个分区图标（`settings-appearance / decor / sticker / ai / notify / sync`）。
- `ThumbUpIcon` 与 `HeartIcon` 的语义重复问题（清单第七节第 5 条）属于产品决策，我两个都做了，你定好统一哪个再删。
- 图标几何是我按清单的语义原创的，不是对旧图标的逐笔复刻；品牌鲸鱼和 App 图标的配色（蓝青渐变）是我选的，可以在 `build_icons.py` 的 `GRAD` 里改。


## v2 精修说明
- 逐个放大到 8 倍检查并重绘了不够精细的图标，统一圆角、间距和视觉重心。
- 每个 SVG 加了 `<title>`（无障碍 / 悬停提示），路径数字已规范化（去尾零、无粘连）。
- 生成脚本和共享几何库 `tools/iconlib.py` 一起打包，可重新生成全部资源。
- 鲸鱼 mark 重画：双叶鱼尾、更大的喷水柱；App 图标、托盘、安卓自适应图标已同步更新。
- 重画：书本、二维码、通讯录、点赞、访客、相册。
