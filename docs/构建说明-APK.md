# 打 Android 包时踩到的网络坑（记录）

这台机器直连 `dl.google.com` / `github.com` 经常读超时，Gradle 打 APK 时会卡在这些地方：

1. 插件工程（file_picker、audioplayers 等）的 buildscript 会自己拉 AGP（8.0.1、9.2.1 这种大 jar），
   `record`/`audioplayers` 每次都触发，所以这两个插件已经从手机端移除。
2. `sqlite3` 3.x 的 native assets hook 会从 GitHub 下载 `libsqlite3.<abi>.android.so`；
   GitHub 不通就构建失败。手机端已改用 `sqlite3 2.4.0 + sqlite3_flutter_libs 0.5.20`（随插件打包，不联网）。
3. 镜像：`android/build.gradle.kts` 和 `settings.gradle.kts` 里已经加了阿里云 Maven 镜像，
   但仍有部分 AGP 工件超时。

## 网络恢复后怎么补 APK

```powershell
cd apps/mobile
flutter build apk --release
# 产物：build/app/outputs/flutter-apk/app-release.apk
Copy-Item build/app/outputs/flutter-apk/app-release.apk ../../dist/whalechat-0.1.0.apk -Force
```

如果 Gradle 还是卡在下载：

- 先 `flutter clean`，再重试；
- 确认 `%USERPROFILE%\.gradle\caches\modules-2` 能正常增长（增长说明在下载，不动就是真卡住）；
- 必要时挂代理（Gradle 认 `HTTPS_PROXY` 环境变量）。

## 手机端功能现状

代码里已经有的：待发送区（附件先攒后发）、图片查看器、视频播放、文件/图片/视频下载、
按 mime 把「文件」渲染成图片/视频、长按菜单下载。

**还没打进 APK**：上面这些改动还没成功出包（网络原因），`dist/whalechat-0.1.0.apk` 还是上一版（MVP）。
