# 开发环境

## 需要的工具

| 工具 | 版本 / 位置 | 用途 |
|---|---|---|
| Node.js | 22+ | 主机、界面构建、插件 |
| npm | 随 Node | 依赖管理 |
| JDK | 21（`JAVA_HOME`） | 安卓构建 |
| Android SDK | platform 37 + build-tools | 安卓构建 |
| Inno Setup | 6.x（ISCC.exe） | 打 Windows 安装包 |
| DSH Desktop | 最新版 | 跑 AI 插件、调试对话 |
| Python | 3.10+（可选） | 本地语音转写（faster-whisper） |

## 本机路径（示例）

- Android SDK：`apps/android-kotlin/local.properties` 里 `sdk.dir=...`
- Inno Setup：`%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe`
- ASR：`~/.whale-asr`（`node plugins/dsh-whale-chat-plugin/asr/setup.mjs` 自动装）
- DSH profile：`~/.dsh/profiles/desktop`（鲸聊插件装在这里）

## 常用命令

```bash
npm ci
npm run verify            # 类型检查 + 单元测试 + 界面构建
npm run test:smoke        # 冒烟（先启动主机）
npm run package           # 打 Windows 安装包（dist/）
cd apps/android-kotlin && ./gradlew assembleRelease --offline
```
