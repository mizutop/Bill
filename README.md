<p align="center">
  <img src="assets/bill-icon.png" width="88" height="88" alt="Bill app icon">
</p>

<h1 align="center">Bill</h1>

<p align="center">An offline ledger for everyday spending, budgets, and account balances.<br>Available on Android and in your browser.</p>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center">
  <a href="https://github.com/mizutop/Bill/releases/download/v1.6.3/Bill-1.6.3.apk"><strong>Download for Android</strong></a>
  · <a href="#getting-started">Getting started</a>
  · <a href="https://github.com/mizutop/Bill/releases">Releases</a>
</p>

## Screenshots

![Bill on desktop showing a monthly calendar alongside transactions for the selected day](docs/screenshots/desktop-calendar.webp)

<table align="center">
  <tr>
    <th>Mobile spending breakdown</th>
    <th>Mobile themes and settings</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/mobile-spending.webp" width="264" alt="Monthly spending by category in the dark theme"></td>
    <td align="center"><img src="docs/screenshots/mobile-settings.webp" width="264" alt="Theme palette, language options, and backup controls in the Celadon theme"></td>
  </tr>
</table>

*Screenshots use sample data.*

## Features

- **Calendar and reports.** Browse transactions by year, month, or day. Filter by category or tag, see spending trends, and check how much of your budget is left.
- **Accounts and shared expenses.** Transfer money between accounts, exchange currencies, split bills, and track partial repayments.
- **Local backups.** Export your ledger as JSON and restore it in the browser or Android app.
- **Themes and languages.** Choose from 24 light and dark palettes or set a custom accent. Select a language and regional format in Settings.

## Getting started

**Android.** Download and install the APK on Android 8.0 or later. [Bill 1.6.3](https://github.com/mizutop/Bill/releases/tag/v1.6.3)

**Web.** Download or clone this repository, then open `index.html` in your browser. Bill stores your ledger in that browser. To make a backup, open **Settings → Local data** and choose **Export data**.

## Development

[Android build instructions](android/README.md) · [Product notes](PRODUCT.md) · [Design notes](DESIGN.md) · [Project docs](docs/)

```sh
node --test tests/ledger.test.cjs tests/ledger-i18n.test.cjs
```
