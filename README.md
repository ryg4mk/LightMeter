# LightMeter v0.6.0 Beta

Roo’s Workshop のフィルムカメラ向け露出計・露出計算アプリです。iPhone の Safari とホーム画面から起動する Web アプリとして試せます。Beta版の測光精度は実機検証待ちです。

[LightMeter v0.6.0 Beta を開く](https://ryg4mk.github.io/LightMeter/) · [iPhoneでの検証手順](docs/iphone-validation.md)

## PCで起動

PowerShellでプロジェクトフォルダを開きます。ビルド済みの [dist](dist/) を試す場合は Node.js 24 で次のコマンドを実行し、ブラウザで [http://127.0.0.1:4173/](http://127.0.0.1:4173/) を開きます。ビルド済みファイルの配信には npm 依存パッケージは不要です。

~~~powershell
node scripts/serve.mjs
~~~

ソースを変更して確認する場合は、依存関係をインストールして開発サーバーを起動します。オフライン機能の確認には本番ビルドを使用します。

~~~powershell
npm ci
npm run dev
npm run build
npm run preview
~~~

## iPhoneで試す

主催者が用意した、iPhoneで信頼済みのHTTPSアドレスをSafariで開きます。公開せず同じWi‑Fiで試す場合は、[ローカルHTTPSの準備手順](docs/hosting.md#同じwi-fiでiphoneに配信する)を使います。別の場所から試す場合は、主催者が対象者だけにアクセスを許可したHTTPS配信先が必要です。

カメラを使えない場合も、上部の「露出計算」で EV100 または既知の露出設定を入力して利用できます。カメラの仕様や撮影条件により EV100 を表示できない場面があります。

## 成果物

| 成果物 | 場所 |
| --- | --- |
| アプリのソース | [src](src/) · [index.html](index.html) · [public](public/) |
| 本番ビルド | [dist](dist/) |
| ローカルHTTPS・GitHub Pages公開手順 | [配信手順](docs/hosting.md) |
| 技術調査・公式資料 | [調査報告書](docs/research.md) |
| 実装機能・制限事項・完了報告 | [開発完了報告書](docs/completion.md) |
| 自動テスト結果 | [テスト報告書](docs/tests.md) |
| 公開前の最終確認・iPhone相当9画面 | [公開前確認報告](docs/preflight.md) |
| UIスクリーンショット | [PC](docs/screenshots/desktop.png) · [iPhone相当](docs/screenshots/iphone.png) · [スポット・合成映像](docs/screenshots/iphone-mock-spot.png) · [RB67](docs/screenshots/desktop-rb67.png) |
| iPhone実機検証手順 | [検証ガイド](docs/iphone-validation.md) |
| ±0.3 EVの比較記録 | [比較用CSV](docs/accuracy-comparison.csv) |

カメラ画像とEXIFは端末内で処理します。診断のコピー・JSON保存は利用者の操作で行います。アプリには広告・アクセス解析を組み込んでいません。

