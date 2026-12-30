# YT Resume

[![codecov](https://codecov.io/gh/semnil/yt-resume/graph/badge.svg)](https://codecov.io/gh/semnil/yt-resume)

YouTube の動画を見るのをやめた位置を覚えておき、もう一度開いたときにそこから再生する Chrome 拡張機能 (Manifest V3)。YouTube の再生履歴をオフにしていても働く。

> For the English version, see [README.md](README.md).

## 特徴

- **位置を自動で保存**: 動画の再生中は 5 秒ごとに、そのほか一時停止・シーク (再生位置の移動)・ほかの動画への移動・ページを閉じるときに、位置を保存する
- **自動で続きから再生**: 同じ動画をもう一度開くと、保存した位置から再生する。開始位置を指定した URL (`&t=60s`) は、その指定を優先し、そこから 10 秒動くまでは前の位置を残す
- **広告とライブには触らない**: 広告の位置を、動画の位置として扱わない。配信中のライブと公開中のプレミア公開は記録しない。アーカイブは記録する
- **見終わった動画は始めから**: 終わりまで残り 20 秒以内まで見た動画は、次に開くと始めから再生する
- **残すものは少なく、このパソコンの中だけ**: 動画の ID・位置・保存した時刻だけを、この Chrome の中に置く。180 日使わなかった記録は復元に使わず、動画を開いたときに、24 時間に 1 回まで、まとめて消す。ポップアップで全部を消せる
- **日本語 / 英語**: ブラウザーの言語に合わせる。それ以外の言語では英語
- **外部依存なし**: npm パッケージも CDN も使わない

## セットアップ

1. このリポジトリをダウンロードする
2. `chrome://extensions` を開き、デベロッパーモードをオンにする
3. **パッケージ化されていない拡張機能を読み込む** を押し、このリポジトリのフォルダーを選ぶ
4. 開いてある YouTube のタブを読み込み直す

Chrome 111 以降で動く。

## 使い方

いつもどおり動画を見る。設定は無い。

ポップアップに、位置を保存している動画の数が出る。**すべて消す** は、確認の後に全部を消す。タブで再生中の動画は、再生が進むとまた記録される。

始めから見たいときは、YouTube のプレーヤーで `0` キーを押す。

## 仕組み

```
page-bridge.js (ページと同じ世界、document_start)
  → プレーヤーの video 要素の、再生のイベントを受ける
  → 動画の ID・ライブかどうか・広告が出ているかを、プレーヤーから読む
  → content.js へイベントで送る

content.js (拡張機能の世界、document_start)
  → 位置を、読み込みのときにプレーヤーが名指した動画と結び付ける
  → 保存した位置を読み、video 要素に書く
  → 位置を chrome.storage.local に保存する
```

全部の状態とイベントを含む設計は [docs/design.ja.md](docs/design.ja.md) にある。

## ビルド

ビルドの手順は無い。フォルダーをそのまま読み込める。

```bash
# テストを走らせる (Node 26・Python 3・Git)
bash tools/test.sh

# アイコンを描き直す (Python と Pillow)
python3 gen_icons.py

# Chrome ウェブストア用の zip を作る
python3 pack.py
# → yt-resume-<version>.zip
```

## ファイル構成

```
yt-resume/
├── manifest.json         # Manifest V3 の設定
├── page-bridge.js        # ページと同じ世界 — プレーヤーを読む
├── resume.js             # 定数と、入力だけで答えが決まる関数
├── content.js            # 拡張機能の世界 — 保存と復元
├── popup.html/css/js     # ツールバーのポップアップ
├── _locales/             # 文言 (en, ja)
├── icons/                # 拡張機能のアイコン
├── docs/design.md        # 設計 (en, ja)
├── test/                 # テスト
├── tools/                # テストの実行と、リリースのワークフローが使うスクリプト
├── gen_icons.py          # アイコンの生成
├── pack.py               # zip の作成
├── PRIVACY_POLICY.md     # プライバシーポリシー (EN)
├── PRIVACY_POLICY_JA.md  # プライバシーポリシー (JA)
├── README.md             # README (EN)
└── README.ja.md          # README (JA)
```

## セキュリティとプライバシー

- 通信をしない
- 権限は `storage` だけで、`https://www.youtube.com/` でだけ動く
- シークレット ウィンドウでは動かない
- 全部のソースファイルを公開している。第三者のライブラリは使わない
- 詳しくは [PRIVACY_POLICY_JA.md](PRIVACY_POLICY_JA.md) を参照

## 既知の制限

- **別のパソコン**: 保存した位置は、別のパソコンや、別の Chrome プロファイルとは共有しない
- **ショート動画と埋め込み**: ショート動画、一覧の上でのプレビュー、YouTube Music、ほかのサイトへの埋め込みは対象外
- **放送中に開いたタブ**: ライブやプレミア公開が終わった後も、ページを読み込み直すか、開き直すまで、そのアーカイブの位置を保存しない
- **拡張機能の更新の後**: 開いてあるタブでは、ページを読み込み直すまで働かない

全部の一覧は [docs/design.ja.md](docs/design.ja.md) の「制限」にある。

## ライセンス

MIT
