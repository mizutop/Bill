<p align="center">
  <img src="assets/bill-icon.png" width="88" height="88" alt="Bill 应用图标">
</p>

<h1 align="center">Bill 本地账本</h1>

<p align="center">记录日常收支，查看预算和账户余额。<br>网页版和 Android 版均可离线使用。</p>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

<p align="center">
  <a href="https://github.com/mizutop/Bill/releases/download/v1.6.3/Bill-1.6.3.apk"><strong>下载 Android APK</strong></a>
  · <a href="#开始使用">开始使用</a>
  · <a href="https://github.com/mizutop/Bill/releases">版本记录</a>
</p>

## 界面预览

![Bill 英文桌面界面，左侧为月历，右侧为选中日期的账单明细](docs/screenshots/desktop-calendar.webp)

<table align="center">
  <tr>
    <th>移动端支出构成</th>
    <th>移动端主题与设置</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/mobile-spending.webp" width="264" alt="深色主题下的月度支出构成轮盘"></td>
    <td align="center"><img src="docs/screenshots/mobile-settings.webp" width="264" alt="青瓷主题下的色板、语言选项与数据备份入口"></td>
  </tr>
</table>

*截图为英文界面，使用演示账单。*

## 功能

- **账单与预算**　按年、月或日查账，按分类或标签筛选明细，查看支出走势和预算实余。
- **账户与共同支出**　在账户间转账或兑换币种，记录 AA、代垫及分次收回。
- **本地备份**　将账本导出为 JSON，在浏览器或 Android 端恢复。
- **主题与语言**　提供 24 套浅色和深色主题，支持自定义强调色，也可在设置里切换语言和地区格式。

## 开始使用

**Android**　下载安装 APK，支持 Android 8.0 及以上。[Bill 1.6.3](https://github.com/mizutop/Bill/releases/tag/v1.6.3)

**网页版**　下载或克隆仓库，用浏览器打开根目录的 `index.html`。账本保存在当前浏览器中。备份时在「设置 → 本地数据」选择「导出数据」。

## 开发

[Android 构建说明](android/README.md) · [产品说明](PRODUCT.md) · [设计说明](DESIGN.md) · [项目文档](docs/)

```sh
node --test tests/ledger.test.cjs tests/ledger-i18n.test.cjs
```
