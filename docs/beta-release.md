# LightMeter v0.6.0 Beta 公開報告

Roo’s Workshop · 2026-12-16

- [公開アプリ](https://ryg4mk.github.io/LightMeter/)
- [GitHubリポジトリ](https://github.com/ryg4mk/LightMeter) · [v0.6.0-beta タグ](https://github.com/ryg4mk/LightMeter/tree/v0.6.0-beta)
- [GitHub ActionsでのPagesデプロイ](https://github.com/ryg4mk/LightMeter/actions/runs/49732109973)
- [知り合いに送る案内文](iphone-beta-message.md) · [iPhone実機検証手順](iphone-validation.md) · [比較記録CSV](accuracy-comparison.csv)

## 公開環境での確認

| 確認項目 | 結果 |
| --- | --- |
| HTTPS・サブパス | HTTPと末尾スラッシュなしのURLから、HTTPSの /LightMeter/ へ転送。公開ページの応答は200。 |
| Beta・ブランド・検索掲載抑制 | タイトルと画面にBetaとRoo’s Workshopを表示。公開HTMLに robots の noindex を確認。 |
| PWA | Manifest、アイコン、Service Workerが取得でき、スコープは /LightMeter/。ChromiumとiPhone相当サイズのPlaywright WebKitで、読み込み後にオフライン再起動して手動計算できた。 |
| カメラ | Chromiumの初期権限は確認待ちで、カメラ起動操作からブラウザの実APIを呼び出した。カメラ権限を許可した合成デバイスでは、映像の表示・停止・再起動と診断コピーを確認。必要な露出情報がない場合はEVの表示を保留。 |
| 画像・診断の扱い | 同じオリジンの静的ファイル取得のみを観測。カメラ・診断操作の外部通信および送信ボディはゼロ。広告やアクセス解析のコードを含まない。 |

iPhone実機のSafariおよびホーム画面からのカメラ権限、A/B/C方式の取得可否、入射光を含む測光精度は検証待ちです。±0.3 EVは達成を確認するための目標値です。
