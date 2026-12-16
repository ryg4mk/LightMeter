# LightMeter 0.6.0 公開前確認報告

確認日 2026-12-16。Beta公開前の確認記録です。アプリ上部の「初回検証ガイド」に、カメラ起動から診断コピー、比較用露出計との差の記録までを5〜10分で試せる6項目をまとめました。測光アルゴリズムと方式の切替条件は0.6.0の仕様どおりです。

## 測光とブラウザの確認

| 項目 | 結果 |
| --- | --- |
| EV・ISO・Av/Tv | EV100 = log₂(N²/t × 100/ISO)。同じEV100・絞りでISOを100から400にすると、丸め前の露光時間は1/4になる。Avは指定絞りから時間を求め、Tvは指定時間から絞りを求める。 |
| 露出補正 | 撮影目標EV = EV100 + log₂(撮影ISO/100) − 補正EV − ND損失EV − 蛇腹損失EV。+2 EVはAvの丸め前の時間を4倍にし、TvではF値を半分にして露光量を増やす。RB67の相反則不軌とシャッター目盛の丸めも単体テストで確認。 |
| A・ライブ露出情報 | ISO・露光時間・F値が有効で、連続AE、安定した露出メタデータと画質条件を確認した場合に推定EVを表示。F値の手動指定は配信中の固定絞りレンズを利用者が確認した場合に限る。補正未登録では「推定値 · 未校正」。 |
| B・校正した固定露出 | カメラの露出固定を設定し、ISO・時間・F値が読戻しで一致することを確認。カメラと範囲の校正が揃った場合にEVを表示する。基準未登録、変動、不適合、基準の±2 EVを超えた場合は保留。無視された固定要求からBへは遷移しなかった。 |
| C・静止画EXIF | 利用者が撮影または写真を選択し、有効な露出メタデータがあると静止画の推定EVを表示。欠損・解析失敗・フラッシュ記録ではEVを保留。未校正は静止画用の状態表示で識別できる。 |
| D・露出計算と取得できない場合 | A/B/Cの条件を満たさない場合はEVを「—」とし、取得不可の理由を表示。カメラ非対応・権限拒否でも手動計算へ移動できる。手入力のEVは「手動入力値」。測光値の表示固定は、保持した時点の値であることを明示。 |
| 自動露出だけの映像 | 連続AEを報告する合成カメラで、ISO・露光時間・F値を取得できない状態のままフレーム輝度を変更した。ヒストグラムと相対輝度は変化し、EV100は「—」のまま。方式Aが使える条件でも、暗すぎるフレームではEVを保留し、復帰後に再表示した。校正のないスポットも相対輝度だけを表示した。 |
| iPhone・ホーム画面のカメラ | 相対パス、再生設定、セキュアコンテキスト、権限拒否の案内を確認。Safari 18.4で追加された静止画APIでも、露出メタデータと固定制約の有無はトラックごとに判定する。Windows版Playwright WebKitはカメラAPIを模擬したため、iPhoneのSafariとホーム画面で実際に許可・起動できるかは実機で確認する。 [WebKit Safari 18.4](https://webkit.org/blog/16574/) · [MDN カメラ権限](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia#security) · [Apple ホーム画面に追加](https://support.apple.com/ja-jp/guide/iphone/iph42ab2f3a7/ios) |
| オフライン・サブパス・更新 | ChromiumとWebKitで /LightMeter/ を使用。WebKitの初回インストール直後に更新ボタンが出る場合を修正し、制御中とは別の、待機中の新版があるときだけ表示するようにした。初回キャッシュ後のオフライン再読込と計算を確認。同じ版番号で内容を変えた配信を模擬し、新しいService WorkerとHTMLに切替、旧スコープ内キャッシュを削除。他スコープのキャッシュと設定は保持し、新版のオフライン再起動にも成功。 |
| HTTPS | ローカルTLS配信で、検証用証明書を信頼したクライアントからサブパスのHTML、マニフェスト、Service WorkerがすべてHTTP 200。iPhoneには配信先に対応する信頼済み証明書が必要。 |
| 画像と個人情報 | カメラフレーム、静止画、EXIFを端末内で解析。診断出力は許可したフィールドに限定し、画像、端末ID、GPS、ファイル名を収録しない。合成カメラの起動、静止画、診断コピーの経路では同一オリジンの静的GETのみを観測し、外部リクエスト・送信ボディ・WebSocketはゼロ。資料リンクは利用者が明示的に開く。 |

単体テスト16件、ブラウザテスト28件が成功しました。ブラウザテストはChromium 14件と440×956 CSS pxのPlaywright WebKit 14件です。詳細と再現方法は[自動テスト報告](tests.md)に記載しました。

## iPhone相当のスクリーンショット

幅440 CSS pxのPlaywright WebKitで撮影した画面です。カメラのプレビューには合成フレームを使いました。絞り優先とシャッター優先は同じ手入力のEV100・ISOで比較しています。RB67設定ではレンズ名を読めるよう選択欄を全幅にし、幅320pxでも英語のヘッダーが収まるようナビゲーションを2段にしました。

| 画面 | PNG |
| --- | --- |
| メイン・ライト | [01](screenshots/preflight/01-main-light.png) |
| メイン・ダーク | [02](screenshots/preflight/02-main-dark.png) |
| 絞り優先 | [03](screenshots/preflight/03-aperture-priority.png) |
| シャッター優先 | [04](screenshots/preflight/04-shutter-priority.png) |
| スポット測光 | [05](screenshots/preflight/05-spot-metering.png) |
| RB67設定 | [06](screenshots/preflight/06-rb67-settings.png) |
| キャリブレーション | [07](screenshots/preflight/07-calibration.png) |
| 技術診断 | [08](screenshots/preflight/08-diagnostics.png) |
| カメラ非対応 | [09](screenshots/preflight/09-camera-unavailable.png) |

## 公開準備

- CIは push、pull request、手動実行でテスト・ビルド・成果物保存を行い、権限は contents: read。Pagesのひな型は手動起動と承認入力が必要で、配信対象はdistのみです。GitHub Actions用アクションのバージョンを現行の資料に照らして更新し、YAMLと上記の条件をローカルで確認しました。GitHub上での実行は承認後の確認項目です。 [GitHub Pagesカスタムワークフロー](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) · [GitHub ActionsのNode.js移行](https://blog.github.com/changelog/2026-09-23-deprecation-of-node-20-on-github-actions-runners/)
- dist を点検し、HTML、CSS、JS、マニフェスト、Service Worker、アイコン、.nojekyll の10ファイルを確認しました。公開候補のソースとdistに対する代表的な秘密鍵・トークン形式の検索は一致ゼロ。依存関係の実体、キャッシュ、テストログ、TLS用ファイル、環境変数ファイル、診断JSONはGit除外対象です。distはローカルに保持し、公開時はCIで再生成します。
- **公開サイトの予定URLは `https://<OWNER>.github.io/LightMeter/`** です。リポジトリ名をLightMeterとした場合の形式で、所有者も確定URLも未定です。公開PagesはURLを知り合いにだけ渡してもアクセス制限がかかりません。非公開Pagesは該当のEnterprise Cloud組織とリポジトリが必要で、リポジトリの読み取り権限を持つ利用者だけが専用の `*.pages.github.io` で閲覧できます。条件を満たせない場合、知り合い限定の実機検証には同一Wi-FiのHTTPS配信または認証付きHTTPS配信を使います。 [公開PagesのURL](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#types-of-github-pages-sites) · [非公開Pagesの条件とURL](https://docs.github.com/en/enterprise-cloud@latest/pages/getting-started-with-github-pages/about-privately-published-github-pages-sites)
- 公開前に利用者が決める事項は、配信先、GitHubの所有者・リポジトリ名、サイトの公開範囲、限定時の対象閲覧者です。リポジトリ作成、CI確認、Pages設定、手動実行、HTTPSとアクセス権の確認は[承認後の操作](hosting.md#承認後の操作)にまとめました。リモートリポジトリの作成、ソースの送信、外部公開、デプロイは未実施です。

## 残存する確認事項

ローカル検証でリリースを妨げる不具合は見つかりませんでした。iPhone実機でのカメラの権限・ホーム画面からの起動・方式A/B/Cの取得可否・PWAのオフラインと更新、露出計との精度比較は未検証です。±0.3 EVは実機での判定目標です。SafariでA/Bの情報が不足する端末では、取得可能な静止画EXIFと手動計算を使います。 [実機検証ガイド](iphone-validation.md) · [比較記録用CSV](accuracy-comparison.csv)
