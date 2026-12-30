# yt-resume の設計

[English](design.md)

YouTube の動画を見るのをやめた位置を覚えておき、同じ動画をもう一度開いたときに、その位置から再生する Chrome 拡張機能 (Manifest V3)。YouTube の再生履歴をオフにしていても働く。

## 1. 仕様

### 1.1 すること

- 動画を見ている間、再生位置をこの Chrome の中に保存する
- 同じ動画をもう一度開くと、保存した位置へ自動で移り、続きから再生する
- ポップアップで、位置を保存している動画の数を見て、全部を消せる

### 1.2 対象

| 種類 | 保存と復元 |
|---|---|
| 動画ページ (`/watch` と、`/live/` で始まる URL)、再生リスト、ミニプレーヤー | する |
| 配信のアーカイブ (終わった直後の、処理が済む前のものを含む)、公開が済んだプレミア公開 | する |
| 配信中のライブ、公開中のプレミア公開、始まる前の待機ページ | しない |
| 広告 | しない (広告の位置を、本編の位置として扱わない) |
| ショート動画、一覧の上でのプレビュー、ほかのサイトへの埋め込み、YouTube Music | しない |
| シークレット ウィンドウ | しない (拡張機能を動かさない) |

### 1.3 復元しない場合

- 保存した位置が、始まりから 10 秒未満か、終わりまで 20 秒以下 (この範囲の位置は、保存もしない。前の記録があれば消す)
- 最後に見てから 180 日を過ぎた
- YouTube か URL が、始まりとは別の位置から再生を始めた (`&t=60s` の付いた URL など)。その位置を優先する

### 1.4 制限

- 位置は 5 秒ごとと、一時停止・シーク (再生位置の移動)・動画の切り替え・ページを閉じるときに保存する。Chrome やパソコンが落ちたときは、最後の 5 秒ほどが失われる
- `&t=0` と `&t=1` は、開始位置の指定が無い場合と区別しない
- 別のパソコンや、別の Chrome プロファイルとは共有しない
- 同じ動画を 2 つのタブで再生すると、後から動いたほうの位置が残る
- 配信中やプレミア公開中に開いたタブでは、放送が終わった後も、ページを読み込み直すか、開き直すまで、そのアーカイブの位置を保存しない。放送中に見ていた位置は、アーカイブに引き継がない
- 180 日を過ぎた記録は復元に使わないが、すぐには消えない。消すのは、対象の動画を開いたときで、24 時間に 1 回まで。それまでは保存領域に残り、ポップアップの数にも入る
- 拡張機能を更新するか読み込み直すと、開いてあるタブでは、ページを読み込み直すまで働かない

## 2. 構成

| ファイル | 動く場所 | 役割 |
|---|---|---|
| `manifest.json` | – | 権限は `storage` だけ。content script の対象は `https://www.youtube.com/*`。`incognito` は `not_allowed`。`minimum_chrome_version` は 111 (`"world": "MAIN"` を使える最初の版) |
| `page-bridge.js` | ページと同じ世界 (`"world": "MAIN"`)、`document_start` | プレーヤーの状態を読み、`content.js` へ送る。判断も保存もしない |
| `resume.js` | 拡張機能の世界、`document_start` | 定数と、入力だけで答えが決まる関数 (保存するか・復元するか・期限切れか)。Chrome と DOM に触らない |
| `content.js` | 拡張機能の世界、`resume.js` の後 | 状態を持ち、保存・復元・期限切れの削除をする |
| `popup.html`・`popup.css`・`popup.js` | ポップアップ | 位置を保存している動画の数と、全消去。キーの形を使うために `resume.js` を読み込む |

service worker は持たない。ビルドの手順も、外部のライブラリも持たない。

```mermaid
flowchart LR
  subgraph PAGE["YouTube のページ"]
    P["#movie_player<br>getVideoData()"]
    V["video 要素"]
    B["page-bridge.js"]
  end
  subgraph EXT["拡張機能"]
    C["content.js"]
    R["resume.js"]
    S[("chrome.storage.local")]
    U["popup"]
  end
  V -->|"再生のイベント"| B
  P -->|"動画の ID など"| B
  B -->|"yt-resume:player"| C
  C -->|"判断を聞く"| R
  C <-->|"位置の読み書き"| S
  C -->|"currentTime を書く"| V
  U <-->|"数える・消す"| S
```

### 2.1 2 つの世界に分ける理由

再生中の動画の ID は、プレーヤーの `getVideoData()` からしか正しく取れない。URL は、動画が切り替わる少し前に変わり、ミニプレーヤーでは動画を指さない。`getVideoData()` は、ページと同じ世界からしか呼べない。`chrome.storage` は、拡張機能の世界からしか使えない。

## 3. `page-bridge.js` が送るもの

`document` で、`video` の次のイベントをキャプチャの段階で受ける: `emptied`・`loadedmetadata`・`timeupdate`・`seeking`・`seeked`・`pause`・`ended`。`#movie_player` の中の `video` のものだけを扱う。

イベントのたびに、`document` へ `CustomEvent` の `yt-resume:player` を送る。`detail` は、次の項目の JSON の文字列。受け手は、同じイベントの処理の中で動く。

| 項目 | 中身 |
|---|---|
| `type` | 元のイベントの名前 |
| `videoId` | `getVideoData().video_id` |
| `playbackId` | `getVideoData().cpn`。再生 1 回ごとに変わる番号。再生前の広告をはさんでも変わらない。途中の広告の前後で変わっても変わらなくても、4.1 節と 5 節の表が成り立つ |
| `live` | `getVideoData().isLive`。配信中・プレミア公開中・始まる前の待機ページで真。アーカイブでは、配信が終わった直後でも偽 |
| `ad` | `#movie_player` に `ad-showing` クラスがあるか |
| `position` | `video.currentTime` |
| `duration` | `video.duration`。有限の数でないときは `null` |

`videoId`・`playbackId`・`live` は、読めないときは `null`。`loadedmetadata` でそうなったときは、`console.error` に、ページごとに 1 回だけ出す。YouTube の変更で動かなくなったことに気づくため。

`content.js` は、届いた文字列を項目ごとに確かめる。ページのほかのスクリプトも、同じ名前のイベントを送れるため。形の合わないものは捨てる。

- `type` は、上の 7 つのどれか
- `videoId` は、`[A-Za-z0-9_-]` の 11 文字か `null`
- `playbackId` は、空でない文字列か `null`
- `live` は真偽値か `null`
- `ad` は真偽値
- `position` は、0 以上の有限の数
- `duration` は、0 以上の有限の数か `null`

## 4. 状態

`content.js` は、タブごとに 1 つの状態を持つ。

| 状態 | 意味 | 持つもの |
|---|---|---|
| `idle` | 追っている動画が無い | 追わないと決めた再生の `playbackId` (無ければ `null`) |
| `restoring` | 保存した位置を読んでいる。この間は保存しない | `videoId`・`playbackId`・`duration` |
| `tracking` | 位置を追い、保存している | `videoId`・`playbackId`・`duration`・`position`・`handledPosition`・`savedAt`・`saveFailed` |
| `suspended` | 追っている動画は同じだが、`video` には広告などが入っている | `tracking` と同じ |

- `duration`: `loadedmetadata` のときの長さ。その後は変えない
- `handledPosition`: 保存の手順 (6 節) を最後に済ませた位置。`position` がこれと同じなら、このタブは、その後に動いていない。書き込みに失敗しても、戻さない
- `savedAt`: 保存の手順を最後に済ませた時刻
- `saveFailed`: 書き込みの失敗を、この再生で出したか

下の図は、いつもの順序で起きる移り方だけを描く。全部の場合は 4.1 節の表にある。

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> restoring: 本編の loadedmetadata<br>(新しい再生)
  restoring --> tracking: 読み取りが済んだ
  restoring --> idle: 読み取りの失敗・<br>広告・emptied
  tracking --> suspended: 広告・emptied<br>(保存してから)
  suspended --> tracking: 本編の loadedmetadata<br>(同じ再生)
  suspended --> restoring: 本編の loadedmetadata<br>(新しい再生)
  suspended --> idle: ライブの loadedmetadata
```

### 4.1 イベントと状態

「本編」は `ad` が偽のもの。「同じ再生」は、`playbackId` が、状態の持つ `playbackId` と等しいもの (`null` どうしは、等しいと数えない)。表は上の行から順に当て、最初に当たった行だけを行う。

| イベント | `idle` | `restoring` | `tracking` | `suspended` |
|---|---|---|---|---|
| `emptied`、または `ad` が真のイベント | 何もしない | `idle` (`null`) へ | 保存して `suspended` へ | 何もしない |
| 本編の `loadedmetadata`、同じ再生 | 何もしない | 何もしない | 何もしない | `savedAt` を今にして `tracking` へ |
| 本編の `loadedmetadata`、`live` が偽でない、または `videoId`・`playbackId`・`duration` のどれかが `null` | `idle` (その番号) へ | `idle` (その番号) へ | 保存して `idle` (その番号) へ | `idle` (その番号) へ |
| 本編の `loadedmetadata`、そのほか | `restoring` へ | 新しい `restoring` へ | 保存して `restoring` へ | `restoring` へ |
| 本編の `timeupdate`・`seeking`、同じ再生 | 何もしない | 何もしない | 位置を更新。`savedAt` から 5 秒たっていれば保存 | 何もしない |
| 本編の `pause`・`ended`・`seeked`、同じ再生 | 何もしない | 何もしない | 位置を更新して保存 | 何もしない |
| 本編の `timeupdate`・`seeking`・`pause`・`ended`・`seeked`、別の再生 | 何もしない | 何もしない | 何もしない | 何もしない |
| `window` の `pagehide` | 何もしない | 何もしない | 保存 | 何もしない |

- 位置と動画の ID は、`loadedmetadata` で結び付けた組でだけ保存する。URL は使わない
- `tracking` から出るときの保存は、持っている位置で行う。届いたイベントの位置は、もう次のもののため
- 広告の後は、本編の `loadedmetadata` が来るまで位置を受け取らない。`ad-showing` は、`video` の中身が本編に替わる前に外れるため
- 同じ再生の `loadedmetadata` がもう一度来たときは、復元しない。続きの位置へは YouTube が戻す。広告の後のほかに、YouTube が広告なしで読み込み直すときにも起きる
- `suspended` から `tracking` へ戻るとき、`position` は変えない。次のイベントで更新する
- `seeked` で保存するのは、一時停止中のシークの後には、位置を知らせるイベントがもう来ないため
- `seeking` で位置を更新するのは、Chrome がシーク先のデータを待つ間、行き先を知らせるイベントがほかに無いため。`seeked` の前に、ページを閉じる・動画が替わる・広告が始まると、シーク先の位置を保存する

## 5. 復元

`restoring` に入るときに、その動画の記録と `prunedAt` を `chrome.storage.local.get` の 1 回で読み、返ったら上から順に当てる。

| 順 | 条件 | すること |
|---|---|---|
| 1 | 呼んだときの `restoring` が、もう今の状態でない | 何もしない |
| 2 | 読み取りが失敗した | `idle` (その番号) へ。`console.error` に出す。前の記録を、新しい位置で上書きしないため |
| 3 | `#movie_player video` が無い、その `readyState` が 0、または `#movie_player` に `ad-showing` がある | `idle` (`null`) へ。次の本編の `loadedmetadata` でやり直す |
| 4 | `video.currentTime` が 1 秒より大きい | 移さずに `tracking` へ |
| 5 | 記録が無い・形が合わない・180 日を過ぎた・保存できる範囲 (6 節) に無い | 移さずに `tracking` へ |
| 6 | そのほか | `video.currentTime` に記録の位置を書き、`tracking` へ |

- 5 の範囲は、`restoring` の `duration` で判定する
- `tracking` に入るときは、`videoId`・`playbackId`・`duration` を `restoring` から引き継ぐ。`position` と `handledPosition` は、どちらも `video.currentTime` (6 で移したときは、移した後に読んだ値)、`savedAt` は今
- 3 で `readyState` が 0 なのは、プレーヤーが `video` の中身を差し替え、`emptied` がまだ届いていないとき。このときに位置を書くと、次の動画の開始位置になる
- 4 の開始位置は、YouTube が `loadedmetadata` の処理の中で書く。読み取りの結果が届くのはその後なので、`video.currentTime` で見分けられる
- 読み取りに時間がかかり、その間に再生が 1 秒を超えて進むと、4 に当たって復元しない
- 復元に使わなかった記録は、再生が進んだ後の保存 (6 節) で、上書きされるか消える
- 再生は始めも止めもしない。自動再生が止められた動画では、止まったまま位置だけが移る

```mermaid
sequenceDiagram
  participant V as video 要素
  participant B as page-bridge.js
  participant C as content.js
  participant S as chrome.storage.local
  V->>B: loadedmetadata (位置は 0)
  B->>C: yt-resume:player
  C->>S: get("v:動画の ID", "prunedAt")
  Note over C: restoring の間は保存しない
  S-->>C: 記録
  C->>V: currentTime に記録の位置を書く
  V->>B: timeupdate (記録の位置から)
  B->>C: yt-resume:player
  C->>S: 5 秒ごとに set
```

## 6. 保存

保存できる範囲は、`position >= 10` かつ `duration - position > 20`。

保存は、次の順で行う。

1. `position` が `handledPosition` と同じなら、何もしない
2. `handledPosition` を `position` に、`savedAt` を今にする。`position` が範囲の中なら `chrome.storage.local.set`、外なら `remove` を呼ぶ
3. 失敗したら、`console.error` に、再生 1 回につき 1 回だけ出す。同じ位置では、やり直さない。次に位置が動いたときの保存で、新しい位置を書く

1 は、動いていないタブに何も書かせないための決まり。止まったままのタブが、ほかのタブの新しい位置を上書きすることも、ポップアップで消した記録を作り直すことも無い。動いたタブは、保存領域に何があるかによらず、書くか消すかする。

`set` か `remove` に失敗したまま、位置を動かさずに閉じると、このタブの最後の位置は反映されない。前の記録があれば、そのまま残る。`remove` の失敗では、始まりへ戻した動画や見終わった動画が、次に開いたときに、前の位置から再開することがある。

`ended` のときの位置は長さと同じなので、範囲の外になり、`remove` に成功すれば記録は消える。次に開くと始めから再生する。

### 6.1 形式

`chrome.storage.local` に置く。動画ごとに 1 つのキーを使い、一覧のキーは作らない。別々のタブが、互いの記録を上書きしないため。

| キー | 値 |
|---|---|
| `v:<動画の ID>` | `{ "t": 位置 (秒), "u": 保存した時刻 (1970 年からのミリ秒) }` |
| `prunedAt` | 期限切れの削除を最後にした時刻 (ミリ秒) |

- 動画の題名・チャンネル・URL は保存しない
- 読んだ値は、`t` と `u` がどちらも 0 以上の有限の数のときだけ使う

### 6.2 期限切れの削除

復元の手順 (5 節) で `tracking` に入るたびに、そこで読んだ `prunedAt` を見る。無いか、24 時間より前なら、次の順で削除する。

1. 全部のキーを読む
2. `v:` で始まるキーのうち、`u` が 180 日より前の記録と、形の合わない記録を消す
3. `prunedAt` を今にする

途中で失敗したら `console.error` に出し、そこでやめる。`prunedAt` は変わらないので、次の機会にやり直す。

1 で読んでから 2 で消えるまでの間に、消す対象の動画の新しい位置が保存されると、それも消える。この間に何回保存しても同じ。消えた後に位置が動けば、また保存する。

### 6.3 拡張機能が読み込み直されたとき

`chrome.runtime?.id` が読めなくなった `content.js` は、保存も復元もできない。イベントを受けたとき、5 節の読み取りの返事が届いたとき、ほかの読み書きが失敗したときにこれを確かめ、読めなければ受け取りをやめて `idle` で止まる。エラーは出さない。

## 7. ポップアップ

| 要素 | 動き |
|---|---|
| 数 | `v:` で始まるキーの数。`chrome.storage.onChanged` で更新する。読めなければ、数の代わりに読めなかったことを出す |
| `すべて消す` | 押すと、同じ場所に `消す` と `やめる` を出す。`消す` で、`v:` で始まるキーを全部消す。数が 0 か、読めていない間は押せない。消せなかったときは、消せなかったことを出す |

- 再生中のタブの動画は、消した後の次の保存で、また記録される。一時停止したままのタブは、動かすまで記録しない
- 表示は日本語と英語 (`_locales`)。`default_locale` は `en`
- 押せる部品は 36×36 px 以上、キーボードだけで使えるようにする

## 8. テスト

| 段階 | 道具 | 確かめること |
|---|---|---|
| T1 | `node:test` | `resume.js` の関数。範囲の境目 (9.9・10 秒、残り 20・20.1 秒)、期限の境目、形の合わない記録とメッセージ |
| T2 | `node:test` と、偽の `video`・`document`・`chrome.storage` | 4.1 節の表の全部のます目、5 節の表の全部の行、6 節と 6.2 節の手順 (24 時間の境目を含む)、ポップアップ。読み取りの遅れと失敗、`set` と `remove` の失敗。同じ動画の 2 つのタブで、最後に動いたほうの位置が残り、動いていないタブは書かないこと。`すべて消す` の後に、止まったタブを閉じても記録が戻らないこと。この 2 つは、前の書き込みが失敗していた場合も含める。広告なしで `emptied` と `loadedmetadata` がもう一度来る場合と、途中の広告の前後で `playbackId` が変わる場合と変わらない場合 |
| T3 | 専用のプロファイルの本物の Chrome と、YouTube の代わりをする手元のページ | 2 つの世界の受け渡し、一時停止中のシークの保存、ページを閉じるときの保存、開き直したときの復元、ポップアップ、シークレット ウィンドウで動かないこと |
| T4 | 本物の Chrome と YouTube。手で行う | 下の表 |

| T4 の項目 | 期待すること |
|---|---|
| 300 秒の記録がある動画を、新しく開いたページと、ページ内の移動の両方で開く | どちらも 300 秒から再生する |
| 同じ動画を `&t=60s` 付きで開く | 60 秒から再生する |
| 途中の広告が出る動画 | 広告の後に、広告の前の位置から続く。その後も保存が続き、記録が途中で消えない |
| 数分前に終わった配信のアーカイブ。60 秒より先の記録がある | 記録の位置から再生し、プレーヤーが動画を読み込み直しても、その位置が残る |
| 終わって 1 日以上たったプレミア公開 | 位置が保存され、復元される |
| `/live/` で始まる URL で開いたアーカイブ | 位置が保存され、復元される |
| 配信中のライブ | 記録ができない |
| 再生リストで次の動画へ進む | それぞれの動画の記録に、その動画の位置が入る |
| 検索結果とチャンネルの一覧の上でのプレビュー | 記録ができない |
| ミニプレーヤー | 続きが保存され、もう一度開くと復元される |

テストの固定データには、作り物の動画の ID を使う。実在の動画の ID は使わない。
