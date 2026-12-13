# Bill Android

当前源码构建版本为 1.10.0，构建输出为 `dist/Bill-1.10.0.apk`。支持 Android 8.0 及以上版本，使用设备的 Android System WebView。样式、翻译、图表库、农历库和账本逻辑内嵌在 APK 的离线页面。同签名的旧版本可覆盖升级。将网页账本迁入 App 时，在网页设置导出 JSON，再到 App 设置中恢复。旧版游戏账单的 JSON 文件也可通过「恢复数据」导入。

在「设置 → 语言和地区」可搜索并选择简体中文、繁體中文、English、日本語、Español、Français 及各地区格式。新建账户时可按币种名称、代码或地区查找。自定义主题在「设置 → 主题」的预设列表下方。

跨币种转账使用随版本内置的参考汇率，界面显示来源、日期和上下 20% 的可调整范围。账本保存每笔兑换的扣款、到账金额和参考汇率，便于离线恢复。

1.9.0 兼容旧数据。大账本会在保存时启用紧凑快照，旧版无法直接读取，降级前请先导出 JSON。详见[大账本测试](../docs/performance-1.9.0.md)。

## 重新打包

安装 JDK 17、Android SDK Platform 35 和 Build Tools 35.0.0。在项目根目录用 Windows PowerShell 5.1 或 PowerShell 7 执行：

```powershell
./android/build.ps1 -JavaHome 'C:/path/to/jdk-17' -SdkRoot 'C:/path/to/Android/Sdk'
```

首轮构建会生成本地签名。保管 `android/.signing/`，后续使用同一签名和包名升级时递增 `AndroidManifest.xml` 的 `versionCode`。安装包输出到 `dist/`。
