# YT Resume

[![codecov](https://codecov.io/gh/semnil/yt-resume/graph/badge.svg)](https://codecov.io/gh/semnil/yt-resume)

Chrome extension (Manifest V3) that remembers where you stopped watching a YouTube video and plays it from there when you open it again. It works with YouTube's watch history turned off.

> 日本語版は [README.ja.md](README.ja.md) を参照してください.

## Features

- **Saves the position by itself**: While a video plays, its position is saved every 5 seconds, and when you pause, seek, go to another video or close the page
- **Goes back to it by itself**: Open the same video again and it plays from the saved position. A URL that names a start (`&t=60s`) comes first, and the earlier position stays until you have moved 10 seconds from there
- **Leaves ads and live streams alone**: The position of an ad is never taken for a position of the video, and a stream on air or a premiere being shown is not recorded. Their archives are
- **Starts over once you have watched it**: A video watched to within 20 seconds of its end plays from the start the next time
- **Keeps little, and only here**: The video ID, the position and the time it was saved stay in this Chrome. A record that has not been used for 180 days is no longer used, and is deleted when you open a video, at most once in 24 hours. The popup deletes the one of the video you are watching, or all of them
- **English / Japanese**: Follows the browser's language, and English for any other language
- **No external dependencies**: No npm packages, no CDN

## Screenshots

![The same video opened again, playing from the position where it was stopped](docs/screenshots/resume_en.png)

![The popup with 12 saved positions, the position of the video in this tab, and the buttons that delete that one or all of them](docs/screenshots/popup_en.png)

![The popup asking before it deletes the saved position of every video](docs/screenshots/delete_en.png)

## Setup

1. Install from the [Chrome Web Store](https://chromewebstore.google.com/detail/yt-resume/ahdemkgdepfdcebjkhoflmlbkggmmkim)
2. Reload the YouTube tabs that are already open

> **To run the development build**, in place of step 1: download this repository, then `chrome://extensions` → turn on Developer mode → **Load unpacked** and select this repository's folder

It needs Chrome 111 or later.

## Use

Watch videos as usual. There is nothing to set.

The popup shows how many videos have a saved position, and deletes them:

- **Delete the position of this video** is there when the video in the tab in front has a saved position. The video is not recorded again in that tab while it goes on playing. Reload the page to have it recorded again
- **Delete all** deletes every position after you confirm. A video that is playing in a tab is recorded again as it goes on

To watch a video from the start, press `0` on the YouTube player. Going back to the first 10 seconds deletes the saved position of the video, and it is saved again once you watch past them. Where a URL or YouTube started the video somewhere other than the beginning, the saved position stays until you have moved 10 seconds from there.

## How it works

```
page-bridge.js (the page's own world, document_start)
  → listens to the media events of the player's video element
  → reads the video ID, whether it is live and whether an ad is showing from the player
  → relays them to content.js as an event

content.js (the extension's world, document_start)
  → ties each position to the video the player named when it was loaded
  → reads the saved position and writes it to the video element
  → saves the position in chrome.storage.local
```

The whole design, with every state and event, is in [docs/design.md](docs/design.md).

## Build

There is no build step. The folder loads as it is.

```bash
# Run the tests (Node 26, Python 3 and Git)
bash tools/test.sh

# Draw the icons again (Python with Pillow)
python3 gen_icons.py

# Draw the screenshots again, or only compare them with what the code draws (Python with Pillow)
python3 gen_screenshots.py
python3 gen_screenshots.py --check

# Make the zip for the Chrome Web Store
python3 pack.py
# → yt-resume-<version>.zip
```

## File layout

```
yt-resume/
├── manifest.json         # Manifest V3 settings
├── page-bridge.js        # the page's own world — reads the player
├── resume.js             # constants and pure functions
├── content.js            # the extension's world — saves and restores
├── popup.html/css/js     # toolbar popup
├── _locales/             # strings (en, ja)
├── icons/                # extension icons
├── docs/design.md        # the design (en, ja)
├── docs/screenshots/     # screenshots for this page and the store listing (en, ja)
├── test/                 # test suites
├── tools/                # the test run, the scripts the release workflows run, and what CI installs
├── tools/fonts/          # M PLUS 1p (OFL), the font of the screenshots
├── gen_icons.py          # icon generation
├── gen_screenshots.py    # screenshot generation (writes into docs/screenshots/)
├── pack.py               # zip packaging
├── PRIVACY_POLICY.md     # privacy policy (EN)
├── PRIVACY_POLICY_JA.md  # privacy policy (JA)
├── README.md             # README (EN)
└── README.ja.md          # README (JA)
```

## Security and privacy

- It makes no network requests
- The only permission is `storage`, and it runs only on `https://www.youtube.com/`
- It does not run in incognito windows
- Every source file is published. There are no third-party dependencies
- See [PRIVACY_POLICY.md](PRIVACY_POLICY.md) for details

## Known limitations

- **Another computer**: Saved positions are not shared with another computer or another Chrome profile
- **Shorts and embedded players**: Shorts, previews in a list, YouTube Music and players embedded in other sites are not handled
- **A tab opened during a broadcast**: After the live stream or the premiere ends, the position of its archive is not saved in that tab until the page is reloaded or opened again
- **`&t=0s` and `&t=1s`**: A URL with one of these plays from the saved position, as one without a start does
- **The number of videos**: There is no limit of its own, and nothing to set. About 190,000 positions fit in the 10 MB Chrome gives an extension, and half as many in the 5 MB of Chrome 113 and earlier. Once that is full, new positions cannot be saved until some are deleted or expire. The positions already saved stay
- **After an update of the extension**: It does nothing in the tabs already open until each page is reloaded

The full list is in [docs/design.md](docs/design.md), "Limitations".

## License

MIT
