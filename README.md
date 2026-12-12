# Taste

Taste is an installable phone app for rating reference images. Swipe right for 좋아, left for 별로, or up for 최고. Use 라운드 and the subsection chips to narrow the deck. 검토 opens past ratings for editing.

## Set up Drive and install Taste

1. **Drive** — Wait for Google Drive to sync `G:\My Drive\LifeAgent\taste-app-images\`. In Drive, right-click **taste-app-images** → **공유** → **링크가 있는 모든 사용자(뷰어)**. Open the folder and copy its ID from the address after `/folders/`. Share the folder of resized copies and keep `taste-archive` private. [Drive sharing instructions](https://support.google.com/drive/answer/7166529?hl=ko)
2. **Apps Script** — Create a new standalone Apps Script project and paste the contents of `sheet-script.gs` into the editor. Under **Project Settings → Script properties**, set `SHEET_ID` to the ID of your Taste spreadsheet (between `/d/` and `/edit` in its address) and `IMAGES_FOLDER_ID` to the folder ID from step 1. Choose **Deploy → New deployment → Web app**, set **Execute as** to **Me** and **Who has access** to **Anyone**, deploy, grant the requested permissions, and copy the web app URL ending in `/exec`. [Apps Script web app deployment](https://developers.google.com/apps-script/guides/web)
3. **GitHub** — Create the public repository `Jooo-Shin/taste`. Put the app shell from `taste\app\` at its root. The shell includes `index.html`, `manifest.webmanifest`, `sw.js`, and the two app icons, `icon-192.png` and `icon-512.png`. Keep reference images, catalog JSON, vote exports, and your configured Drive and Apps Script URLs out of the repository. Under **Settings → Pages**, select **Deploy from a branch → main → / (root)** and save. [GitHub Pages publishing instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
4. **Phone** — Open `https://jooo-shin.github.io/taste/#setup?sheet=<url>` in Safari on iPhone or Chrome on Android. Replace `<url>` with the copied web app URL, encoded as one query value. Confirm **Google Drive 폴더** and tap **설정 저장**. On iPhone, choose **Share → Add to Home Screen**, enable **Open as Web App** if offered, and tap **Add**. On Android, choose **More → Install and create shortcut → Install** or **Install app**. Open the Taste icon. If it opens to an empty settings screen, paste the same web app URL into **Apps Script 웹 앱 주소** and save. [iPhone installation](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27) · [Android installation](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid)
5. **Old votes** — In the installed app, open **설정 → JSON 가져오기** and select your old vote export. The app accepts the five-column archive format and database exports with entries shaped as `{id, data}`. Imports merge by `round_n` and keep the newest timestamp. Older rows without a timestamp fill gaps. Use **JSON 내보내기** for a portable backup.

To build the phone setup link from your own URL, replace the placeholder and run this in a browser console.

```js
const app = new URL("https://jooo-shin.github.io/taste/");
app.hash = "setup?" + new URLSearchParams({
  sheet: "https://script.google.com/macros/s/DEPLOYMENT/exec",
});
app.href;
```

## Optional vote sync

The plain web app URL loads the catalog and image IDs. Votes stay on the device. To sync votes with your Taste spreadsheet, run `connectTasteSheet` once in the Apps Script editor to generate `TASTE_SYNC_KEY` under **Project Settings → Script properties**. Add `?key=<TASTE_SYNC_KEY>` to your copied `/exec` URL, encode that complete URL in the phone setup link, and save it on each device. Keep the keyed URL private. The first sync creates a **Taste votes** tab. The app saves locally first, retries queued changes while open, and pulls on startup, reconnect, or **시트 동기화**. The latest timestamp wins, including for undo and review cancellation.

## Refresh the Drive images

From the workspace, run the exporter after building a new round’s pack.

```powershell
powershell.exe -NoProfile -File .\pipeline\export-app-images.ps1 -Round '<round id>' -Out 'G:\My Drive\LifeAgent\taste-app-images'
```

Omit `-Round` for the full catalog. The exporter writes flat `<round>_<n>.jpg` copies with a maximum 900 px long side and quality 70. It skips existing JPEGs and updates `items.app.json`. It uses the source copy in `swipe` when available and the pack as a fallback. A changed Drive manifest is backed up in the workspace’s `_backup` folder.

After Drive finishes syncing, reopen or reload Taste to fetch the latest catalog. The server caches the filename-to-ID map for up to five minutes. The app saves the map locally and refreshes it on startup, reconnect, and return to the app after five minutes. Downloaded catalog data and up to 300 recently viewed images can be used offline, subject to browser storage limits.

## Existing source modes

Existing installs can still use Packs (`items` with `mode=packs`), Base (`items` and `base`), or a catalog with Drive IDs (`items` with `mode=drive`). Catalog and pack hosts must allow cross-origin reads if hosted separately from the app. For older thumbnail-tier packs, review uses a restored pack image if available. Use the review request button and export `restore.json` from **설정** to request full-size replacements.

## Local checks

Run `node app/_test/check.cjs` with Node 22.2 or newer and an installed Chromium browser. Set `TASTE_BROWSER` if the browser is in a custom location. The runner uses loopback, synthetic fixtures, an isolated headless profile under `_test`, and mocked Apps Script and Drive responses.
