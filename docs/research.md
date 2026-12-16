# カメラ測光とフィルム仕様の調査

調査日 2026-12-16。公開資料から読み取れる仕様と、アプリが実行時に確認する条件を整理した。iPhone 18 Pro Max 上の実測結果は未収集。

## SafariのカメラAPI

| 項目 | 公開資料から確認した内容 | LightMeterの判定 |
| --- | --- | --- |
| MediaDevices.getUserMedia | セキュアコンテキストと利用者の許可が必要。背面指定を優先条件として要求できる。 | 許可を得て初めてストリームを開く。facingMode を読み、背面・前面・レンズ未確認を表示する。 |
| MediaDevices.getSupportedConstraints | UAが認識する制約名を返す。 | 認識名を診断に保存。個別レンズでの有効性は Capabilities・Settings・読戻しで判定する。 |
| MediaStreamTrack.getCapabilities | 現在の入力に対してサポートされる値や範囲を返す。 | 許可後のトラックを照会。対応・未返却・実行エラーを診断のAPI欄と値欄で確認する。 |
| MediaStreamTrack.getSettings | 現在の設定値を返す。値の収録範囲は実装に依存する。 | 有限値、範囲、組合せ、時間的な変動、露出モードを確認する。 |
| MediaStreamTrack.applyConstraints | 制約を指定できる。認識外や適用できない optional/advanced 条件が無視される場合がある。 | カメラ固定は manual・ISO・露光時間・絞りを検査。設定後に約0.6秒で3回読戻し、その後も監視する。 |
| ISO | Image Captureの拡張項目。ブラウザ・機器ごとに値の露出有無が異なる。 | 正の数として返された値だけを使用する。 |
| ExposureTime | W3C Image Captureでは100 µs単位。Exifの露光時間は秒。 | ライブ値を10,000で割って秒に変換。EXIF値は秒として扱う。 |
| 絞り | W3C Image Captureのトラック設定にF値の標準フィールドは定義されていない。 | 任意の実装拡張 aperture / fNumber が有効なら使用。固定F値を指定する場合はレンズ名・仕様HTTPS URL・現在の配信で当該レンズだと利用者が確認する操作が必要。 |
| 露出モード・補正・固定 | Draft に manual / single-shot / continuous などのモードがある。露出補正は自動露出用。 | ライブAは continuous を確認した場合のみ。非ゼロのカメラ補正が読める場合はAを保留。診断でカメラ補正を一時変更して読戻す。カメラ固定操作と計算側 ±5 EV、表示固定を個別に扱う。 |
| pointsOfInterest | 正規化された座標で、露出・AF・AWBなどの中心点として使われうる。 | 診断から読戻しを試し元の制約へ戻す。アプリのスポットは映像上の円形範囲で定義する。 |
| ImageCapture / takePhoto | WebKitはSafari 18.4でImage Captureの追加を告知。Safari 27のリリースノートには takePhoto と applyConstraints の同時処理の修正がある。 | 実行時に実メソッドを調べ、呼び出しの成否・タイムアウト・EXIFの有無を個別判定。アプリ側でも撮影と制約操作を直列化する。 |
| 静止画のEXIF | CIPA Exifのタグで露光時間、F値、ISO等を格納できる。撮影アプリ、HDR合成、共有・変換で撮影情報が変わる場合がある。 | 静止画APIまたはファイル選択を用意。有効な3項目が揃った場合のみ方式C。フラッシュ発光の記録がある画像は環境光EVを保留。 |

- 標準とAPIの使い分け。 [W3C Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/) · [W3C MediaStream Image Capture](https://www.w3.org/TR/image-capture/) · [MDN Constraints](https://developer.mozilla.org/en-US/docs/Web/API/Media_Capture_and_Streams_API/Constraints) · [MDN getUserMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
- Safariのリリース資料と実装確認。WebKit公開ソースで確認した RealtimeMediaSourceSettings のフラグにはF値・ISO・露光時間・露出モードが列挙されていない。公開ソースの一ファイルとAPI追加の告知から、iOS実機で利用できる全機能までは確定できない。iPhoneではまず診断を取得する。 [WebKit Safari 18.4](https://webkit.org/blog/16574/) · [Apple Safari 18.4](https://developer.apple.com/documentation/safari-release-notes/safari-18_4-release-notes) · [Apple Safari 27](https://developer.apple.com/documentation/safari-release-notes/safari-27-release-notes) · [WebKit公開ソース](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/mediastream/RealtimeMediaSourceSettings.h) · [W3C実装状況](https://github.com/w3c/mediacapture-image/blob/main/implementation-status.md)
- iPhone 18 Pro MaxのFusionメインは ƒ/1.48、ƒ/1.8、ƒ/2.8、ƒ/4.0 の可変絞り。最開放値を固定F値として設定すると測光がずれる。実機検証は固定F値を指定せずに始める。 [Apple iPhone 18 Pro Max 技術仕様](https://support.apple.com/en-asia/148591)
- 写真メタデータ。アプリの依存パッケージ exifr はJPEG、TIFF、HEIF系のコンテナ等を扱うが、iPhoneから受け取るファイルの形式とEXIF残存は入力経路によって変わる。 [CIPA Exif 3.1](https://www.cipa.jp/e/std/std-sec.html) · [exifr](https://github.com/MikeKovarik/exifr)

## EVと信頼性

| 方式 | EV100の扱い |
| --- | --- |
| A · ライブ露出情報 | 撮影条件の実測報告値から EV100 = log₂(N²/t × 100/ISO) を算出。カメラAEの測光・感度定義の影響を受けるため画面では推定値。露出一式が揃い continuous を確認できたときだけ、直近4〜5フレームの中央値を使う。露出のばらつきが 0.28 EV 超、または選択範囲が極端な暗部・白飛びの場合は保留する。方式Aは全画面向けだが、カメラAE内部が単純平均の重みを使うかは確認できない。 |
| B · 固定露出と輝度 | 同じトラック構成・固定条件・測光範囲で基準を登録したときだけ、基準EV + log₂(対象相対輝度 / 基準相対輝度) を推定する。平均、選択したスポット位置、入射光を個別に登録する。±2 EVの外では推定を保留する。これは候補版の暫定ガード幅。 |
| C · 静止画EXIF | 写真撮影時の露出条件から得た別時点の推定値。符号付き露出バイアスが記録されていれば加えてAE基準へ戻す。EXIFにバイアスがなければ補正の有無は未知。撮影時の画角、測光パターンと処理の影響があり、スポットの校正値には使わない。 |
| D · 露出計算 | 手動で入力したEV100、または入力したISO・F値・露光時間をEV100に換算。ユーザーによる値と表示する。 |

フレームは最長辺160pxでサンプリングし、Rec.709係数で8bitの表示輝度ヒストグラムを計算する。BはRGBをsRGB逆変換してから同じ係数で加重した相対値を用いる。スポットは短辺の14%を直径とする円で、映像の黒帯部分は対象外。最小サンプル数12、黒35%以上・平均6.5%未満、いずれかのRGBが250以上の画素が18%以上・平均94%超を暫定ガードとした。Bは相対輝度の時間変動が0.28 EVを超えた場合も保留する。これらは画質判定の閾値で、測光精度の保証値はない。 [MDN Canvas getImageData](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/getImageData)

HDR・局所トーンマッピング・自動露出、ゲイン・ノイズ低減、フレーム合成、LED照明のちらつき、レンズ切替は推定に影響する。Canvasの画素は映像処理後のデータで、光量との比例関係は校正条件と実測で評価する。夜間は安定した照明と定常被写体で検証し、黒つぶれ、白飛び、不安定時は比較記録に範囲外と記す。AVFoundationの資料はiPhoneのカメラ処理の背景情報であり、Safariから同じ設定を制御できる根拠には使用していない。 [Apple AVFoundation カメラの色とHDR](https://developer.apple.com/documentation/avfoundation/capture-device-color) · [Apple トーンマッピング](https://developer.apple.com/documentation/avfoundation/avcapturedevice/isglobaltonemappingenabled) · [WWDC HDR](https://developer.apple.com/videos/play/wwdc2024/10177/)

## RB67とフィルム

- Mamiya RB67 Professional、Pro-S、Pro-SD 向けに、一般的なSeiko機械式レンズシャッターの 1、1/2、1/4、1/8、1/15、1/30、1/60、1/125、1/250、1/400秒と T を扱う。ボディ名は設定と表示に使用。登録済みレンズは K/L 127 mm f/3.5 L（f/3.5–32）。使用レンズの目盛とボディ適合性は手元の説明書で確認する。 [Mamiya Professional説明書](https://www.cameramanuals.org/mamiya_pdf/mamiya_rb67_professional.pdf) · [Mamiya Pro-S説明書](https://ianbfoto.com/downloads/Mamiya%20RB67/Mamiya%20RB67%20ProS%20Manual%20v7.pdf#page=3) · [Mamiya Pro-SD説明書](https://ianbfoto.com/downloads/Mamiya%20RB67/Mamiya%20RB67%20Pro%20SD%20Instructions.pdf#page=23) · [Mamiya UK K/L 127仕様](https://dogfish-porcupine-pt8s.squarespace.com/shop/p/mamiya-kl-127mm-3-5-l)
- 蛇腹補正は実機の補正目盛（EV）か、無限遠からの追加繰り出し d と焦点距離 f から 2 log₂(1 + d/f) を選択する。後者は薄レンズの近似。目盛が読める場合は装着レンズの目盛を使う。1秒超のRB67露光にはTの時間を表示する。 [Mamiya Pro-S 近接撮影](https://ianbfoto.com/downloads/Mamiya%20RB67/Mamiya%20RB67%20ProS%20Manual%20v7.pdf#page=26) · [Mamiya Pro-SD T露光](https://ianbfoto.com/downloads/Mamiya%20RB67/Mamiya%20RB67%20Pro%20SD%20Instructions.pdf#page=30)
- ND・蛇腹・利用者露出補正の正方向は露光量を増やす。Tvでは、選んだ最終シャッター時間で得られる等価時間から絞りを逆算し、最終の残差を表示する。手動相反則補正には指定秒を超えたときのプラスEVを使用する。
- HARMANの2023年12月資料に従い、11本のILFORD・Kentmereフィルムを収録。補正前の時間が1秒を超えるとき t' = t^P を適用する。HP5 Plusで10秒は約20.4秒。フィルムの銘柄違いには撮影者がメーカー資料に基づいて個別設定する。 [ILFORD / HARMAN 技術資料](https://www.ilfordphoto.com/amfile/file/download/file/1964/product/2246/)

