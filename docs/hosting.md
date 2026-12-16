# ローカル配信と GitHub Pages

## PCのローカル起動

ビルド済みの dist は Node.js 24 だけで配信できます。

~~~powershell
node scripts/serve.mjs
~~~

[http://127.0.0.1:4173/](http://127.0.0.1:4173/) を開きます。ポート番号は --port で変更できます。本番ビルドを作り直す場合は npm ci と npm run build を実行してください。npmキャッシュは .npm-cache に置きます。ローカルホストは主要ブラウザでセキュアコンテキストとして扱われます。 [MDN getUserMedia のセキュリティ要件](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia#security)

## 同じ Wi-Fi で iPhone に配信する

主催者用の手順です。iPhone側の操作だけを行う方には[実機検証ガイド](iphone-validation.md)とURLを渡します。

1. PCとiPhoneを、参加者を確認できる同じWi-Fiに接続します。PCのIPv4アドレスを ipconfig で確認します。以下では 192.168.1.50 を例とします。
2. iPhoneが信頼する開発用サーバー証明書と秘密鍵を準備します。無料のmkcertを使う場合、PCで導入後、次の例でプロジェクト内の .tls に専用開発CAと証明書を用意できます。信頼設定には主催者とテスト端末の利用者自身の操作が必要です。 [mkcert の導入・iOS 手順](https://github.com/FiloSottile/mkcert#mobile-devices)
3. mkcertの場合は、発行元の公開ルート証明書 .tls/ca/rootCA.pem のみを安全にiPhoneへ渡します。iPhoneへプロファイルをインストールし、「設定 → 一般 → 情報 → 証明書信頼設定」でテスト用のルート証明書の完全な信頼を有効にします。rootCA-key.pem と server-key.pem はPC内に置きます。 [Appleの証明書信頼設定](https://support.apple.com/en-us/102390)
4. PCで次のように配信します。接続できないときは同一Wi-Fi、PCのIP、ファイアウォールのプライベートネットワーク設定、Wi-Fiの端末間隔離を確認します。アクセス範囲を絞るため、ルーターのポート転送は設定しません。
5. iPhoneで [https://192.168.1.50:8443/](https://192.168.1.50:8443/) の例を実際のPCのIPに置き換えます。Safariで証明書に関する警告が消えてからカメラ起動を試します。検証終了後は配信を停止し、テスト用証明書とプロファイルをiPhoneから外します。

~~~powershell
New-Item -ItemType Directory -Force .tls | Out-Null
$env:CAROOT = Join-Path (Get-Location) '.tls/ca'
mkcert -cert-file .tls/server.pem -key-file .tls/server-key.pem 192.168.1.50
node scripts/serve.mjs --host 192.168.1.50 --port 8443 --cert .tls/server.pem --key .tls/server-key.pem
~~~

## GitHub Pages

この候補版は相対ベースURLでビルドするため、ユーザーサイトのルートとプロジェクトサイトの /LightMeter/ のどちらでも配信できます。Service Worker・マニフェストのスコープも同じ配信パスです。普通の公開PagesはURLを限られた人に送ってもアクセス制限になりません。リポジトリが非公開でも、通常の設定ではサイト自体が公開になる場合があります。GitHub Pagesの非公開アクセス機能には、対象となるEnterprise Cloudの組織・プラン・リポジトリ等の条件があります。知り合い限定の検証はローカルHTTPS、または認証で対象者だけに制限したHTTPSサイトで行います。 [GitHub Pages公開元の設定](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [Pagesサイトの公開範囲](https://docs.github.com/en/enterprise-cloud@latest/pages/getting-started-with-github-pages/changing-the-visibility-of-your-github-pages-site)

### 予定URLと公開範囲

- 公開のプロジェクトサイトでリポジトリ名を LightMeter とした場合の予定URLは `https://<OWNER>.github.io/LightMeter/`。OWNERは採用する個人アカウントまたは組織名で、現在未指定です。GitHub上で同名リポジトリが作成できるかも所有者確定後に確認します。 [GitHub Pagesのサイト種別とURL](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#types-of-github-pages-sites)
- 限定公開のGitHub Pagesは、条件を満たすEnterprise Cloud組織が所有する非公開または内部のプロジェクトリポジトリが対象です。閲覧者にはリポジトリの読み取り権限が必要です。Enterprise Managed Users環境では閲覧対象に追加制限があります。ホストは割り当てられる `*.pages.github.io` で、確定URLは Settings → Pages に表示されます。 [非公開Pagesのアクセス制御とURL](https://docs.github.com/en/enterprise-cloud@latest/pages/getting-started-with-github-pages/about-privately-published-github-pages-sites)

### 承認後の操作

1. 所有者、リポジトリ名、リポジトリの公開範囲、サイトの公開範囲、限定時の対象閲覧者を決めます。対象ユーザーだけに配る要件でEnterprise Cloudの条件を満たせない場合は、認証付きHTTPSまたは上記の同一Wi-Fi配信を使います。
2. GitHubの **New repository** で、承認された所有者・名前・公開範囲を指定します。既存のソースを入れる場合はGitHub上で README 等を初期生成せず、ローカルのプロジェクトを初期化してコミットし、GitHubで案内されたリモートURLの main に送ります。コミット前に `git status --short` または `git diff --cached --name-only` で対象ファイルを確認します。dist は通常のソース登録対象から除外し、CIで生成します。 [リポジトリの作成](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-new-repository)
3. 通常CIの成功を確認します。Settings → Pages → Build and deployment の Source を **GitHub Actions** に設定し、選んだ公開範囲を確認します。公開には[手動デプロイ用ワークフロー](../.github/workflows/pages.yml)を使います。限定公開では対象者に必要なアクセス権を付与します。 [Pagesカスタムワークフロー](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
4. GitHub Actionsでワークフローを手動実行し、承認入力を有効にします。ブランチを直接公開する構成を選ぶ場合は、dist の**中身**を専用ブランチのルートに置き、そのブランチとルートを公開元に指定します。
5. Settings → Pages に表示された確定URLを確認し、公開サイトで Enforce HTTPS を使用します。限定公開の場合は、許可ユーザーがアクセスでき、未許可ユーザーがアクセスできないことを別々に確認してからURLを共有します。Safariとホーム画面起動のカメラ権限、オフライン再起動も確認します。変更後は「更新して再読み込み」を押して、新しいアセットへ切り替えます。 [GitHub PagesのHTTPS](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https)

通常のCIはテストとビルドを行います。配信ワークフローは手動で起動し、公開承認を入力した場合に実行します。

