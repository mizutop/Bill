# Bill 本地账本

Bill 是一个离线记账本，支持收支、账户、预算和多币种转账。网页端的数据保存在浏览器中，Android 版可在本机使用。两端之间可通过设置中的 JSON 导出和恢复迁移账本。

- 网页端下载或克隆仓库后，在浏览器中打开根目录的 `index.html`。
- [下载 Android 1.6.3](dist/Bill-1.6.3.apk) · [构建说明](android/README.md)
- [产品说明](PRODUCT.md) · [设计说明](DESIGN.md) · [项目文档](docs/) · [开发记录](docs/progress.txt)

运行单元测试：

```powershell
node --test tests/ledger.test.cjs tests/ledger-i18n.test.cjs
```

本机历史安装包在 `dist/archive/`，历次验收资料和目录迁移记录在 `archive/`。
