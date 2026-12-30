# yt-resume

Chrome extension (Manifest V3) that remembers where a YouTube video was stopped and, when the video is opened again, plays it from there. It works with YouTube's watch history turned off.

- **Override of the language rule in the global rules' `rules-documents.md`**: the documents are kept in English and Japanese, English first (`README.md` / `README.ja.md`, `docs/design.md` / `docs/design.ja.md`, `PRIVACY_POLICY.md` / `PRIVACY_POLICY_JA.md`), and a change to one of a pair is made to the other in the same change. This file is English only
- The specification and the design are in [docs/design.md](docs/design.md). Point to its sections instead of copying them here. It says what the extension does now, without dates, measurements or how a decision was reached
- What each file is for: `README.md`, "File layout", and `docs/design.md`, section 2

## Rules

- **A position is saved only for the video ID a `loadedmetadata` of the video tied it to.** The ID is not taken from the URL. Otherwise the position of the previous video or of an ad becomes the record of another video (section 4)
- **Nothing is saved until the saved position has been read.** Otherwise the 0 seconds right after opening deletes the earlier record (section 5)
- Only the video ID, the position and the time are stored. Do not add the title, the channel or the URL, and send nothing anywhere: for a person who turned the watch history off, the records are a list of the videos they watched
- The only permission is `storage`. Change the design first where another one is needed, and `PRIVACY_POLICY.md` with it
- No runtime dependency and no build step. The folder that holds `manifest.json` loads as it is
- A behaviour of YouTube or Chrome is measured before the code relies on it, and what the code relies on is written in the design
- Where the code has to differ from the design, the design changes first
- Fixtures, tests, documents, issues and pull requests carry made-up video IDs, never the ID of a real video

## Commands

```sh
# Load as an unpacked extension
# chrome://extensions → Developer mode → Load unpacked → select this folder

# Run the tests, and write coverage.lcov
bash tools/test.sh

# Run one suite
node --test --test-concurrency=4 test/content.test.mjs

# Draw the icons again (needs Pillow)
python3 gen_icons.py

# Draw the screenshots of the README and the store listing again (needs Pillow),
# or compare the committed ones with what the code draws, without writing
python3 gen_screenshots.py
python3 gen_screenshots.py --check

# List what the package holds, or make the zip
python3 pack.py --list
python3 pack.py
```

## Tests

- The levels T1 to T4 are in `docs/design.md`, section 8. `test/` holds T1 and T2. The page and the script of T3 are not in this repository
- `resume.js`, `content.js`, `page-bridge.js` and `popup.js` are classic scripts. The tests run them in a `node:vm` context with a stand-in page (`test/helpers/`), so their top-level names are read from there and no code in them exists for the tests
- A change to `manifest.json`, to which world a script runs in, or to what passes between the two worlds is also seen to work by hand in a real Chrome on YouTube (T4): reload the extension at `chrome://extensions`, then the YouTube tab
- `pack.py` names the files it packs. `test/package.test.mjs` fails where that list and what the manifest and the popup refer to differ
- `gen_screenshots.py` draws the popup from `_locales/` and `popup.css`. A change to either, or to the elements of `popup.html`, comes with the pictures drawn again: `test/screenshots.test.mjs` and CI fail where they differ. Look at them beside the real popup before committing them

## Conventions

- Commit messages follow Conventional Commits
- The version is in `manifest.json` alone. A version bump is a pull request of its own, and merging it is the release: when CI passes on `main`, `tag-release.yaml` tags the commit and starts `release.yaml`, which attaches the zip to a draft GitHub Release
- Every action a workflow uses is pinned to a commit SHA with a `# vX.Y.Z` comment. `workflow-checks.yml` fails a pull request that breaks this, and also one that changes `workflow-checks.yml` itself
- A required check is not taken out to pass a pull request. The one exception is a change to `workflow-checks.yml`, which always fails `action-pins`: the repository's owner lifts the required checks for that merge and restores them afterwards
