# 自動テスト結果

実行日 2026-12-16。Windows上でNode.js 24.16.0、Playwright 1.66.0、Chromium 160.0.8195.19、Playwright WebKit 27.2 を使用。ブラウザテストの表示幅はPC 1440px、iPhone相当 440px。端末写真や物理カメラは使用していない。

| 確認 | 結果 |
| --- | --- |
| npm test | 16件成功 |
| npm run build | TypeScript型チェック、Vite本番ビルド、Service Workerとマニフェスト生成に成功 |
| npm run test:e2e | Chromium 14件、iPhone相当WebKit 14件成功 |
| ローカルHTTPS | 検証用証明書を指定したクライアントで /LightMeter/、マニフェスト、Service Worker が HTTP 200 |
| GitHub ActionsとGitHub Pages | CIと承認後用のデプロイひな型を収録。GitHub上での起動・デプロイは未実施。 |
| 実機確認 | iPhone Safari、ホーム画面、Android、撮影カメラ・フィルムとの比較は未実施。 |

## テスト範囲

- **単体**。EV100、ISO変換、Av/Tv、露出補正、刻み・機械シャッター、ND、蛇腹、メーカー式と手動の相反則不軌、補正の組合せ、設定保存・破損フォールバック、トラック値の単位と欠損、暗部・飽和・時間変動、スポットと校正スコープ、合成EXIF。
- **ブラウザ**。露出計算、設定保存と言語・テーマ、タイマー、レスポンシブ、API非対応と権限拒否、A/表示固定/相対スポット、カメラ固定の読戻しとBの校正/解除、無視された制約の拒否、写真ファイルと合成のtakePhotoからのC、フラッシュ写真、露出補正・pointsOfInterestの読戻し、診断コピーとJSONダウンロード、カメラ・診断操作時の通信の確認、RB67/フィルム保存、明暗でEVを保留する条件、サブパスでのオフライン再起動とService Workerの更新、画面撮影。
- **モックの区分**。Chromiumでは Canvas の captureStream を使い、合成フレームを video に渡した。Windows版Playwright WebKitは MediaStream、getUserMedia、canvas.captureStream の機能を持たないため、同じ合成フレームを video の寸法・時刻を模擬して解析へ渡した。双方とも露出メタデータ・制約・許可応答・EXIFはテスト用。Service Worker、キャッシュ、レイアウト、ファイル選択、ダウンロードは実際のブラウザ機能で確認した。

## 再現コマンド

~~~powershell
npm ci
npm test
npm run build
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path (Get-Location) '.playwright-browsers'
npx playwright install chromium webkit
npm run test:e2e
~~~

Playwrightは test-results/playwright.json と docs/screenshots/ に結果を出力します。GitHub Actionsはテスト結果と dist を成果物に保存する構成です。

指定されたiPhone相当の9画面は[公開前確認報告](preflight.md#iphone相当のスクリーンショット)にまとめました。

| 画面 | 用途 |
| --- | --- |
| [PC・測光](screenshots/desktop.png) | カメラ停止時のメイン画面 |
| [iPhone相当・測光](screenshots/iphone.png) | 440px幅でカメラ起動前のメイン画面 |
| [iPhone相当・スポット](screenshots/iphone-mock-spot.png) | 合成フレーム、円形選択範囲、相対ヒストグラム |
| [PC・RB67計算](screenshots/desktop-rb67.png) | 手入力から算出したT露光 |

