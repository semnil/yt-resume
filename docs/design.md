# Design of yt-resume

[日本語](design.ja.md)

A Chrome extension (Manifest V3) that remembers where you stopped watching a YouTube video and, when you open the same video again, plays it from there. It works with YouTube's watch history turned off.

## 1. Specification

### 1.1 What it does

- While a video plays, its position is saved in this Chrome
- When the same video is opened again, playback moves to the saved position by itself and goes on from there
- The popup shows how many videos have a saved position and how long a position is kept. It deletes the position of the video in the tab in front, or all of them

### 1.2 What it covers

| Kind | Saved and restored |
|---|---|
| The watch page (`/watch`, and URLs starting with `/live/`), playlists, the mini player | Yes |
| The archive of a live stream (right after the stream ends as well, before it is processed), a premiere that is over | Yes |
| A live stream on air, a premiere being shown, the waiting page before either starts | No |
| Ads | No (the position of an ad is never taken for a position of the video) |
| Shorts, previews in a list, players embedded in other sites, YouTube Music | No |
| Incognito windows | No (the extension does not run there) |

### 1.3 When it does not restore

- The saved position is less than 10 seconds from the start, or 20 seconds or less from the end. A position in these ranges is not saved either, and an earlier record of the video is deleted
- More than 180 days have passed since the video was last watched
- YouTube or the URL starts playback somewhere other than the beginning (a URL with `&t=60s`, for example). That position comes first, and the earlier record stays until the video is 10 seconds or more away from it

### 1.4 Limitations

- The position is saved every 5 seconds, and on a pause, a seek, a change of video and the closing of the page. When Chrome or the computer crashes, about the last 5 seconds are lost
- `&t=0` and `&t=1` are not told apart from a URL that names no start
- Where YouTube or the URL started the video somewhere other than the beginning, nothing is saved until the position is 10 seconds or more away from that start. A video closed, or watched to its end, before that keeps its earlier record
- The extension sets no limit on the number of records. Where the space Chrome gives `chrome.storage.local` is full, saves fail (section 6): a video without a record gets none, and one with a record can stay at its earlier position. No record is deleted to make room
- The archive of a stream that has just ended can play from up to about 5 seconds before the saved position. Until YouTube has processed the archive, its player takes a move to a part it has not loaded back to the start of a 5-second segment
- Positions are not shared with another computer or another Chrome profile
- Where two tabs play the same video, the position of the tab that moved last is kept
- A tab opened during a live stream or a premiere does not save the position of its archive after the broadcast ends, until the page is reloaded or opened again. The position watched during the broadcast is not carried over to the archive
- A record older than 180 days is not used, but it is not deleted at once. It is deleted when a covered video is opened, at most once in 24 hours. Until then it stays in the storage and in the number the popup shows
- After the extension is updated or reloaded, it does nothing in the tabs already open until each page is reloaded

## 2. Structure

| File | Where it runs | Role |
|---|---|---|
| `manifest.json` | – | The only permission is `storage`. The content scripts match `https://www.youtube.com/*`. `incognito` is `not_allowed`. `minimum_chrome_version` is 111, the first version that takes `"world": "MAIN"` |
| `page-bridge.js` | The page's own world (`"world": "MAIN"`), `document_start` | Reads the state of the player and sends it to `content.js`. Decides nothing and saves nothing |
| `resume.js` | The extension's world, `document_start` | The constants, and the functions whose answer depends on their arguments alone (whether to save, whether to restore, whether a record is too old). Touches neither Chrome's APIs nor the DOM |
| `content.js` | The extension's world, after `resume.js` | Holds the state; saves, restores and deletes old records. Answers the popup (section 7.1) |
| `popup.html`, `popup.css`, `popup.js` | The popup | The number of videos with a saved position, and deleting the one of the video in the tab in front or all of them. Loads `resume.js` for the form of the records and their lifetime |

There is no service worker, no build step and no external library.

```mermaid
flowchart LR
  subgraph PAGE["The YouTube page"]
    P["#movie_player<br>getVideoData()"]
    V["video element"]
    B["page-bridge.js"]
  end
  subgraph EXT["The extension"]
    C["content.js"]
    R["resume.js"]
    S[("chrome.storage.local")]
    U["popup"]
  end
  V -->|"media events"| B
  P -->|"video ID and so on"| B
  B -->|"yt-resume:player"| C
  C -->|"asks for a decision"| R
  C <-->|"reads and writes positions"| S
  C -->|"writes currentTime"| V
  U <-->|"counts and deletes"| S
  U <-->|"asks for the video of the tab,<br>has its record deleted"| C
```

### 2.1 Why there are two worlds

Only the player's `getVideoData()` names the video that is playing. The URL changes a little before the video does, and with the mini player it does not name the video at all. `getVideoData()` can be called only from the page's own world, and `chrome.storage` only from the extension's.

## 3. What `page-bridge.js` sends

It listens on `document`, in the capture phase, for these events of a `video`: `emptied`, `loadedmetadata`, `timeupdate`, `seeking`, `seeked`, `pause` and `ended`. Only a `video` inside `#movie_player` counts.

For each event it dispatches a `CustomEvent` named `yt-resume:player` on `document`. Its `detail` is a JSON string of the items below. The receiver runs within the handling of the same media event.

| Item | Content |
|---|---|
| `type` | The name of the media event |
| `videoId` | `getVideoData().video_id` |
| `playbackId` | `getVideoData().cpn`, a value that changes with each playback. An ad before the video does not change it. The tables of 4.1 and 5 and the viewing of 4.2 hold whether or not an ad in the middle of the video changes it |
| `live` | `getVideoData().isLive`. True during a live stream, during a premiere and on the waiting page before either; false for an archive, right after the stream ends as well |
| `ad` | Whether `#movie_player` has the class `ad-showing` |
| `position` | `video.currentTime` |
| `duration` | `video.duration`, or `null` where it is not a finite number |

`videoId`, `playbackId` and `live` are `null` where they cannot be read. When that happens on a `loadedmetadata`, `console.error` says so once per page, so that a change on YouTube's side that stops the extension can be noticed.

`content.js` checks what it receives item by item, since any script of the page can dispatch an event of the same name. A message of another form is dropped.

- `type` is one of the seven above
- `videoId` is 11 characters of `[A-Za-z0-9_-]`, or `null`
- `playbackId` is a string that is not empty, or `null`
- `live` is a boolean or `null`
- `ad` is a boolean
- `position` is a finite number of 0 or more
- `duration` is a finite number of 0 or more, or `null`

## 4. State

`content.js` holds one state for each tab, and the viewing of section 4.2.

| State | Meaning | What it holds |
|---|---|---|
| `idle` | No video is followed | The `playbackId` of the playback it decided not to follow (`null` if there is none) |
| `restoring` | The saved position is being read. Nothing is saved meanwhile | `videoId`, `playbackId`, `duration` |
| `tracking` | The position is followed and saved | `videoId`, `playbackId`, `duration`, `position`, `moved`, `savedAt`, `saveFailed` |
| `suspended` | The video followed is the same, but the `video` element holds something else, such as an ad | The same as `tracking` |

- `duration`: the length at the `loadedmetadata`. It does not change afterwards
- `moved`: whether `position` has changed since the procedure of section 6 was last gone through. It stays true where the tab went elsewhere and came back to the same position. It is not put back when a write fails
- `savedAt`: when that procedure was last gone through
- `saveFailed`: whether a failed write has been reported for this playback

The diagram shows only the moves of the usual order. Every case is in the table of 4.1.

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> restoring: loadedmetadata of the video<br>(new playback)
  restoring --> tracking: the read is done
  restoring --> idle: the read failed,<br>an ad, emptied
  tracking --> suspended: an ad, emptied<br>(after saving)
  suspended --> tracking: loadedmetadata of the video<br>(same playback)
  suspended --> restoring: loadedmetadata of the video<br>(new playback)
  suspended --> idle: loadedmetadata of a live stream
```

### 4.1 Events and states

"Of the video" means that `ad` is false. "Same playback" means that `playbackId` equals the one the state holds (two `null`s are not equal). The rows are tried from the top, and only the first that matches is carried out.

| Event | `idle` | `restoring` | `tracking` | `suspended` |
|---|---|---|---|---|
| `emptied`, or any event with `ad` true | Nothing | To `idle` (`null`) | Save, then to `suspended` | Nothing |
| `loadedmetadata` of the video, same playback | Nothing | Nothing | Nothing | Set `savedAt` to now, then to `tracking` |
| `loadedmetadata` of the video, where `live` is not false, or `videoId`, `playbackId` or `duration` is `null` | To `idle` (that `playbackId`) | To `idle` (that `playbackId`) | Save, then to `idle` (that `playbackId`) | To `idle` (that `playbackId`) |
| `loadedmetadata` of the video, otherwise | To `restoring` | To a new `restoring` | Save, then to `restoring` | To `restoring` |
| `timeupdate` or `seeking` of the video, same playback | Nothing | Nothing | Update the position. Save if 5 seconds have passed since `savedAt` | Nothing |
| `pause`, `ended` or `seeked` of the video, same playback | Nothing | Nothing | Update the position and save | Nothing |
| `timeupdate`, `seeking`, `pause`, `ended` or `seeked` of the video, another playback | Nothing | Nothing | Nothing | Nothing |
| `pagehide` of `window` | Nothing | Nothing | Save | Nothing |
| The popup has the record of the video of the viewing deleted (section 7.1) | Set `forgotten` | Set `forgotten` | Set `forgotten`, without saving | Set `forgotten` |

- A position is saved only for the video ID a `loadedmetadata` tied it to. The URL is not used
- The save on leaving `tracking` uses the position already held, since the position of the event that arrived belongs to what comes next
- After an ad, no position is taken until the `loadedmetadata` of the video. `ad-showing` goes away before the `video` element holds the video again
- A second `loadedmetadata` of the same playback restores nothing. YouTube itself goes back to where the video was. It happens after an ad, and also where YouTube loads the video again without one
- `position` does not change on the way from `suspended` to `tracking`. The next event updates it
- `seeked` saves because no event tells the position after a seek made while paused
- `seeking` updates the position because no other event tells the target of a seek while Chrome waits for the data there. Where the page is closed, the video changes or an ad starts before `seeked`, the target is what is saved

### 4.2 The viewing

The viewing is what has been decided about saving the video that is followed. An ad in the middle does not end it, also where the ad changes `playbackId`.

| Item | Content |
|---|---|
| `videoId` | The video |
| `heldFrom` | The position the video was started at by YouTube or the URL (row 4 of section 5). It becomes `null` at the first event of `tracking` whose position is 10 seconds or more away from it. It is `null` from the start where the video was not started that way |
| `forgotten` | Whether the popup has had the record deleted (section 7.1) |
| `leftAt` | The `position` at which an ad came in, infinite where the state held none. `null` from each entry into `tracking` until the next ad |

- A new viewing begins with each change to `restoring`, unless the viewing is of the same video and its `leftAt` is not `null`: the video then comes back from an ad
- There is no viewing before the first `restoring`, nor after a `loadedmetadata` that led to `idle`
- A video opened again within the page, with an ad before it, cannot be told from one that comes back from an ad in the middle. Its viewing goes on. The position it starts at still counts (row 4 of section 5), and a record that was deleted is not made again until the page is reloaded or another video has been played

## 5. Restoring

On entering `restoring`, the record of the video and `prunedAt` are read with one `chrome.storage.local.get`. When it returns, the rows below are tried from the top.

| Order | Condition | What is done |
|---|---|---|
| 1 | The `restoring` that asked is no longer the state | Nothing |
| 2 | The read failed | To `idle` (that `playbackId`), and a `console.error`. A new position would overwrite the earlier record otherwise |
| 3 | There is no `#movie_player video`, its `readyState` is 0, or `#movie_player` has `ad-showing` | To `idle` (`null`). The next `loadedmetadata` of the video starts over |
| 4 | `video.currentTime` is more than 1 second | To `tracking` without moving. `heldFrom` becomes that position, except where it is less than 10 seconds away from `leftAt`: the video is back from an ad, and `heldFrom` stays as it is |
| 5 | `forgotten` is true, or there is no record, or it has another form, is older than 180 days or lies outside the range that is saved (section 6) | To `tracking` without moving |
| 6 | Otherwise | Write the recorded position to `video.currentTime`, then to `tracking` |

- The range in row 5 is worked out with the `duration` of `restoring`
- `tracking` takes `videoId`, `playbackId` and `duration` over from `restoring`. `position` is `video.currentTime` (read after the move in row 6), `moved` is false, and `savedAt` is now
- `readyState` is 0 in row 3 where the player has changed the source of the `video` and `emptied` is still to come. A position written then becomes the start of the next video
- YouTube writes the start position of row 4 while it handles `loadedmetadata`. The answer to the read arrives after that, so `video.currentTime` tells whether there is one
- Where the read takes so long that playback has gone past 1 second, row 4 matches and nothing is restored
- A record that was not used is overwritten or deleted by the saves (section 6) once playback has moved on. After row 4, that is once `heldFrom` is `null`
- Playback is neither started nor stopped. Where autoplay is blocked, the position moves and the video stays paused

```mermaid
sequenceDiagram
  participant V as video element
  participant B as page-bridge.js
  participant C as content.js
  participant S as chrome.storage.local
  V->>B: loadedmetadata (at 0)
  B->>C: yt-resume:player
  C->>S: get("v:<video ID>", "prunedAt")
  Note over C: nothing is saved while restoring
  S-->>C: the record
  C->>V: writes the recorded position to currentTime
  V->>B: timeupdate (from the recorded position)
  B->>C: yt-resume:player
  C->>S: set every 5 seconds
```

## 6. Saving

The range that is saved is `position >= 10` and `duration - position > 20`.

A save goes through these steps.

1. Where `moved` is false, do nothing
2. Where `heldFrom` is not `null` or `forgotten` is true, do nothing. `moved` and `savedAt` stay as they are
3. Set `moved` to false and `savedAt` to now. Call `chrome.storage.local.set` where `position` is inside the range, and `remove` where it is outside
4. Where the call fails, say so with `console.error`, once per playback. It is not tried again at the same position. The save after the next move writes the new position

Step 1 keeps a tab that has not moved from writing anything. A tab left still neither overwrites the newer position of another tab nor brings back a record deleted in the popup. A tab that has moved writes or deletes, unless step 2 applies, whatever the storage holds, also where it is back at the position it saved last.

Step 2 keeps the earlier record of a video that is opened at another position and closed again soon. Once the video is 10 seconds or more away from that start, the next save writes or deletes as for any other.

Where a `set` or `remove` failed and the tab is closed without moving again, its last position is lost, and an earlier record stays as it was. After a failed `remove`, a video that was taken back to the start or watched to the end can start from the earlier position the next time it is opened.

At `ended` the position equals the length, which is outside the range, so the record is deleted if the `remove` succeeds. The next time, the video plays from the start.

### 6.1 Format

The records are in `chrome.storage.local`. Each video has a key of its own and there is no key that lists them, so that two tabs do not overwrite each other's records.

| Key | Value |
|---|---|
| `v:<video ID>` | `{ "t": position (seconds), "u": when it was saved (milliseconds since 1970) }` |
| `prunedAt` | When old records were last deleted (milliseconds) |

- The title, the channel and the URL of a video are not saved
- A value that was read is used only where `t` and `u` are both finite numbers of 0 or more

### 6.2 Deleting old records

Each time the procedure of section 5 enters `tracking`, it looks at the `prunedAt` it read. Where there is none, or it is more than 24 hours old, old records are deleted in these steps.

1. Read every key
2. Among the keys starting with `v:`, delete the records whose `u` is more than 180 days old and the records of another form
3. Set `prunedAt` to now

A failure on the way is reported with `console.error` and ends the deletion there. `prunedAt` does not change, so the next opportunity tries again.

A new position of one of those videos that is saved between steps 1 and 2 is deleted with it, however many times it is saved in between. The position is saved again once it moves after that.

### 6.3 When the extension is reloaded

A `content.js` that can no longer read `chrome.runtime?.id` can neither save nor restore. It checks this when an event arrives, when the read of section 5 returns, and when any other read or write fails. Where it cannot be read, it stops listening and stays in `idle`, and reports no error.

## 7. The popup

From the top:

| Element | Behaviour |
|---|---|
| The number | The number of keys starting with `v:`, updated on `chrome.storage.onChanged`. Where it cannot be read, the popup says so in its place |
| The video in this tab | The saved position of the video the tab in front follows (section 7.1), with `Delete the position of this video` below it. Not shown where the tab follows no video or the video has no record. Updated on `chrome.storage.onChanged` and once a second, except while `Delete all` is asking |
| `Delete the position of this video` | Has the tab delete that record (section 7.1). The playback in the tab is not recorded from then on |
| That the video is not recorded | Says, in place of the video in this tab, that the video is not recorded in this tab until the page is reloaded. Shown while `forgotten` (section 4.2) is true in the tab in front, and updated together with the video in this tab |
| `Delete all` | Asks in its place whether to delete the position of every video, which cannot be undone, with `Delete` and `Cancel` below the question. `Delete` deletes every key starting with `v:`. `Delete all` is disabled while the number is 0 or has not been read |
| The expiry | How many days after its last save a position expires |

- The question covers the whole area of `Delete all`, so a second press at the same place presses nothing
- `Delete the position of this video` takes the question of `Delete all` back
- Where a deletion fails, the popup says so above the expiry. That text and the one for a number that cannot be read say what to do next
- After `Delete all`, a video playing in a tab is recorded again at its next save. A tab left paused records nothing until it is moved
- The strings are in English and Japanese (`_locales`), with `en` as `default_locale`
- What can be pressed is at least 36×36 px and can be used with the keyboard alone. Where the part that has the focus goes away, the focus moves to the number or to `Delete all`

### 7.1 What the popup asks of the tab

The popup finds the tab in front with `chrome.tabs.query` and asks its `content.js` with `chrome.tabs.sendMessage`. Neither needs a permission, and the popup is given neither the URL nor the title of the tab.

| Message | What `content.js` does |
|---|---|
| `{ "type": "current" }` | Answers `{ videoId, forgotten }`: the `videoId` of its state, `null` in `idle`, and the `forgotten` of the viewing, false where there is none |
| `{ "type": "forget", "videoId": … }` | Where the viewing is of that `videoId`, sets `forgotten` without saving. Then deletes the record of that `videoId`, and answers whether it succeeded |

- A tab without `content.js` gives no answer, and the popup shows no video for it
- The popup asks `current` again once a second while it is open. The tab can go on to another video without a change in the storage
- `forget` names the video the popup shows. Where the tab has gone on to another video, the record of the one shown is deleted and the viewing stays as it is
- After `forget`, nothing is saved for the rest of the viewing, ads in the middle included. The video is recorded again in a new viewing, by reloading the page for example, or when another tab plays it
- Where the deletion fails, that is reported with `console.error`, and `forgotten` goes back to false

## 8. Tests

| Level | Tool | What is checked |
|---|---|---|
| T1 | `node:test` | The functions of `resume.js`: the edges of the range (9.9 and 10 seconds, 20 and 20.1 seconds left), the edges of the expiry, records and messages of another form |
| T2 | `node:test` with a stand-in `video`, `document` and `chrome.storage` | Every cell of the table of 4.1, every row of the table of 5, the steps of 6 and 6.2 (the edge of 10 seconds from a start in the URL and the 24-hour edge included), and the popup with both messages of 7.1. Slow and failed reads, failed `set` and `remove`. That of two tabs on one video the one that moved last keeps its position and a still tab writes nothing, and that closing a still tab after `Delete all` brings no record back, also where an earlier write had failed. A second `emptied` and `loadedmetadata` without an ad, and an ad in the middle that changes `playbackId` or does not, with the saves going on, held or stopped as before it |
| T3 | A real Chrome with a private profile, and a local page that stands in for YouTube | The hand-over between the two worlds, the save of a seek made while paused, the save on closing the page, the restore on opening it again, the popup with its question to the tab, that a second press on `Delete all` deletes nothing, and that nothing runs in an incognito window |
| T4 | A real Chrome and YouTube, by hand | The table below |

| T4 item | Expected |
|---|---|
| Open a video that has a record at 300 seconds, in a new page and by moving within the page | It plays from 300 seconds both times |
| Open it with `&t=60s`, close it within 10 seconds, and open it without `&t` | It plays from 60 seconds, and then from 300 seconds |
| Press `Delete the position of this video` in the popup while it plays, let it play on, and open it again | The popup says that the video is not recorded in this tab until the page is reloaded, and the video then plays from the start |
| A video with an ad in the middle | After the ad it goes on from where it was, the saves go on, and the record does not disappear on the way |
| The archive of a stream that ended a few minutes ago, with a record past 60 seconds | It plays from the recorded position, or up to about 5 seconds before it, and stays there when the player loads the video again |
| A premiere that was over at least a day ago | Its position is saved and restored |
| An archive opened by a URL starting with `/live/` | Its position is saved and restored |
| A live stream on air | It leaves no record |
| A playlist going on to its next video | The record of each video holds its own position |
| Previews in the search results and in a channel's list | They leave no record |
| The mini player | The position goes on being saved, and is restored when the video is opened again |

Fixtures use made-up video IDs, never the ID of a real video.
