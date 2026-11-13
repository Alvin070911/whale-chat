# 开发环境搭建记录（M0）

本机为 Windows 11（build 26300，26H2），无公网公网代理，GitHub 直连超时、pub.dev / dl.google.com / download.visualstudio.microsoft.com 可访问。

## 1. 工具链位置

| 组件 | 版本 | 位置 |
|---|---|---|
| Flutter | 3.50.0 stable（Dart 3.14.0） | `toolchain/flutter` |
| Android SDK | cmdline-tools 23.0 + platform 35/36 + build-tools 35/36 + platform-tools 37.0.1 | `toolchain/android-sdk` |
| JDK | Microsoft OpenJDK 17.0.21.0.2 | `C:\Program Files\Microsoft\jdk-17.0.21.21-hotspot` |
| Visual Studio | 2022 Community 17.14.45 + Desktop C++ 工作负载 + Windows SDK 10.0.26100.0 | `C:\Program Files\Microsoft Visual Studio\2022\Community` |
| Android NDK | 28.2.13676358（2.1 GB，Flutter 3.50 要求） | `toolchain/android-sdk/ndk/28.2.13676358` |

安装包留在 `toolchain/*.zip`、`toolchain/vs_Community.exe`（已 gitignore）。

## 2. 环境变量（用户级，已写入）

```powershell
ANDROID_HOME     = C:\Agent-Project\whale-chat\toolchain\android-sdk
ANDROID_SDK_ROOT = 同上
FLUTTER_ROOT     = C:\Agent-Project\whale-chat\toolchain\flutter
JAVA_HOME        = C:\Program Files\Microsoft\jdk-17.0.21.21-hotspot   （安装前已存在）

PATH 追加：
  toolchain\flutter\bin
  toolchain\flutter\bin\cache\dart-sdk\bin
  toolchain\android-sdk\platform-tools
  toolchain\android-sdk\cmdline-tools\latest\bin
```

## 3. Flutter 配置

```powershell
flutter config --no-analytics
flutter config --android-sdk C:\Agent-Project\whale-chat\toolchain\android-sdk
flutter config --jdk-dir "C:\Program Files\Microsoft\jdk-17.0.21.21-hotspot"
```

## 4. Android SDK 用的是新版 CLI

cmdline-tools 23.0 里 `sdkmanager` 已废弃，改用 `android sdk`：

```powershell
$bin = "C:\Agent-Project\whale-chat\toolchain\android-sdk\cmdline-tools\latest\bin\android.exe"
& $bin sdk install platform-tools
& $bin sdk install "platforms/android-36"
& $bin sdk install "build-tools/36.0.0"
```

注意包名是 `platforms/android-36`（斜杠），不是老的 `platforms;android-36`。

### NDK 必须手动装

Flutter 3.50 的 Gradle 插件仍然调用**已废弃的** `sdkmanager` 去自动装 NDK，在这套新工具链上会失败：

```text
Android sdkmanager did not install NDK 28.2.13676358 into ...\android-sdk
```

所以要提前用新 CLI 装好（约 2.1 GB）：

```powershell
& $bin sdk install "ndk/28.2.13676358"
```

`apps/mobile/android/app/build.gradle.kts` 里的 `ndkVersion = flutter.ndkVersion` 就是 28.2.13676358。

## 5. Visual Studio 静默安装

以管理员身份运行（UAC 需要本人点「是」）：

```powershell
Start-Process -FilePath "toolchain\vs_Community.exe" -Verb RunAs -Wait -ArgumentList @(
  '--quiet','--wait','--norestart','--nocache',
  '--add','Microsoft.VisualStudio.Workload.NativeDesktop',
  '--includeRecommended'
)
```

装完用 `flutter doctor -v` 的 “Visual Studio - develop Windows apps” 一项验证。

## 6. 已知网络问题

- `github.com` 直连超时：`flutter --version` 可能报 `fetch --tags` 失败，不影响构建；需要时给 git 配代理或改用镜像。
- `maven.google.com` 在当前网络下不可达（`curl` 15s 超时），因此 `flutter doctor` 的 “Network resources” 一项会红。
  但它**不影响构建**：AGP 的 `google()` 仓库实际走 `dl.google.com/dl/android/maven2`（实测 200，0.2s），
  `flutter build apk` 与后端依赖下载都正常。
- `CHROME_EXECUTABLE` 指向 Edge（Chromium），让 `flutter doctor` 的 Chrome 检查变绿；本项目本来也不做 web 端。
