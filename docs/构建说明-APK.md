# 打 Android APK

## 环境

- JDK 21（`JAVA_HOME`）
- Android SDK（platform 37 / build-tools）写在 `apps/android-kotlin/local.properties` 的 `sdk.dir`
- release 签名用仓库根的 `keystore.properties` + `.jks`（不入库）；没有则自动退回 debug 签名

## 打包

```bash
cd apps/android-kotlin
./gradlew assembleRelease            # 联网拉依赖
./gradlew assembleRelease --offline  # 离线（依赖都缓存过时）
# 产物：app/build/outputs/apk/release/app-release.apk
```

发版时 CI 会把它复制成 `dist/whalechat-kotlin-<version>.apk` 并挂 Release。

## 曾经踩过的坑

| 问题 | 处理 |
|---|---|
| AGP 联网拉 SDK 清单卡很久 | `gradle.properties` 里 `android.builder.sdkDownload=false` |
| 依赖下载慢 | 本机 gradle 缓存 + 镜像；离线构建用 `--offline` |
| 签名 | `keystore.properties` 存在才用 release 签名，否则 debug（本地调试够用） |

## 版本号

`apps/android-kotlin/app/build.gradle.kts` 的 `versionName` / `versionCode`，发版时和桌面一起改。
