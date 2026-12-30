# Privacy Policy — YT Resume

[日本語版はこちら (Japanese)](PRIVACY_POLICY_JA.md)

Last updated: 2026-12-30

## Overview

YT Resume is a Chrome extension that remembers where you stopped watching a YouTube video and plays it from there when you open it again. This policy explains what data the extension handles, how it is used and where it is stored.

## Data Stored and Purpose

### Saved positions

- **What**: For each video you watch past its first 10 seconds and stop more than 20 seconds before its end: the YouTube video ID, the position in seconds, and the time it was saved. The time old records were last deleted is stored as well.
- **Purpose**: To play the video from that position when you open it again.
- **Storage**: In `chrome.storage.local`, on your device only.
- **Effect**: The records show which videos were watched on this computer and when, even where YouTube's watch history is turned off. Anyone who can use your Chrome profile can read them.

### Read, but not stored

- **What**: From the YouTube player: the length of the video, an identifier YouTube gives each playback, whether the video is live, and whether an ad is showing.
- **Purpose**: To tell the video from an ad, a live stream and another playback, and to know how close the position is to the end of the video.
- **Storage**: Held in memory while the page is open, and gone when it is closed.

The title, the channel and the URL of a video are not stored.

## How Long It Is Kept

- The record of a video is deleted when you watch it to within 20 seconds of its end, or go back to its first 10 seconds. Where a URL or YouTube started the video somewhere other than the beginning, this applies once you have moved 10 seconds from there.
- A record older than 180 days is no longer used. It is deleted when you open a video on YouTube, at most once in 24 hours.
- **Delete the position of this video** in the popup deletes the record of the video in the tab in front at once. That video is not recorded again until it is loaded again, or played in another tab.
- **Delete all** in the popup deletes every record at once. A video still playing in a tab is recorded again as it goes on.
- Uninstalling the extension removes all of its data.

## Incognito Windows

The extension does not run in incognito windows, and records nothing there.

## Where Data Is Sent

Nowhere. The extension makes no network requests. The developer does not receive, store or have access to any of your data. No data is sold, shared with third parties or used for advertising, and there are no analytics or telemetry.

The use of the data complies with the Chrome Web Store User Data Policy, including the Limited Use requirements.

## Permissions

| Permission | Reason |
|---|---|
| **storage** | Save the positions on your device |
| **Content scripts on `https://www.youtube.com/`** | Read the state of the YouTube player and move the video to the saved position |

## Remote Code

The extension does not use remote code. All JavaScript is inside the extension package. `page-bridge.js` runs in the page's own world (`"world": "MAIN"`) to read the state of the YouTube player.

## Single Purpose

The extension has one purpose: to play a YouTube video from where you stopped watching it.

## Third-Party Dependencies

None.

## Changes to This Policy

Updates are posted to this page with a revised date.

## Contact

If you have questions about this policy, please open an [issue](https://github.com/semnil/yt-resume/issues) on the GitHub repository.
