# 打 Android 包的坑与解决办法（已修好）

## 根因：AGP 联网拉 SDK 清单

`flutter build apk` 卡十几分钟、日志刷 `Still waiting for package manifests to be fetched remotely`，
是 AGP 在访问 `dl.google.com` 拉 SDK 包清单（这台机器直连只有 ~2KB/s）。

**解决办法**（已写进 `apps/mobile/android/gradle.properties`）：

```properties
android.builder.sdkDownload=false
```

关掉之后构建从"卡 15 分钟"变成 6 分钟出包。

## 其他几处（也都改了）

| 问题 | 处理 |
|---|---|
| 插件工程 buildscript 拉 AGP 8.0.1 超时 | `%USERPROFILE%\.gradle\init.gradle` 里给 buildscript 加阿里云镜像（阿里云 10MB/1.3s，google 2KB/s） |
| `sqlite3_flutter_libs 0.5.20` 要 android-32 | 升到 `0.5.42`，compileSdk 要求跟现在的 37 匹配 |
| `sqlite3 3.x` 从 GitHub 下 .so 失败 | 手机端锁 `sqlite3 2.4.0` |
| `record` / `audioplayers` 插件拖 AGP 依赖 | 手机端先不用（电脑端照常用），语音在手机上是播放+下载 |

## 现在怎么打

```powershell
cd apps/mobile
flutter build apk --release
# 产物：build/app/outputs/flutter-apk/app-release.apk（约 74MB）
Copy-Item build/app/outputs/flutter-apk/app-release.apk ../../dist/whalechat-0.1.0.apk -Force
```

## 当前交付

- `dist/WhaleChatSetup-0.1.0.exe` — 电脑端安装包
- `dist/whalechat-0.1.0.apk` — 手机端（2026-11-13 22:29 构建，含会话拆分/思考过程/待发送区/视频/下载）
