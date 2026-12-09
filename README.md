# Autonomi `ant://` support for Chromium

A Chromium extension (Chrome, Edge, Brave, and other Chromium browsers) that
reads files straight from Autonomi storage nodes over WebRTC. There is no
gateway, bridge, local daemon, or web app in between. It is built on
[`@withautonomi/ant-browser-sdk`](https://www.npmjs.com/package/@withautonomi/ant-browser-sdk),
which bundles the shared Rust client as WebAssembly and verifies every record
it fetches.

- **Address bar:** type `ant://<address>` or `ant://manifest/…`, or use the
  `ant` keyword (`ant`, space, then the address). The file opens as any other
  file would: images, video, audio, PDFs, and text in the browser's own viewer
  and player; anything else as a download.
- **Web pages:** `<img src="ant://…">`, `<video>`, `<audio>`, `<source>`,
  `srcset`, `poster`, `<track>`, `<iframe>`, and icon or stylesheet `<link>`s
  load their content from the network. Clicking an `<a href="ant://…">` link
  opens the file the same way.

> [!WARNING]
> Experimental, like the SDK and the direct-browser protocol it uses. It reads
> files only; it has no wallet and cannot upload.

## Install

Requires Chrome or another Chromium browser, version 148 or newer, and
Node.js 20.19 or newer to build.

```bash
npm ci
npm run build
```

Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**,
and select the `dist/` folder.

## Example site

[`examples/gallery/`](examples/gallery/index.html) is a demo page in the
Autonomi brand: an ordinary static page with no scripts, whose video, photo,
audio, document, and download links are all `ant://` links to files on
mainnet, the same files and manifests as try.autonomi.com's demo. Its video
streams with seeking. It styles its loading placeholders, and its "extension
active" status, with `data-ant-state` alone.

Its links are manifest links, which carry each file's DataMap and name. A plain
`ant://<address>` first has to look up the DataMap on the network; with a
connected client that made Lucky's photo take 4.9 to 8.9 s, against 2.9 to
6.4 s by manifest link.

```bash
npm run dev -- --example   # build, open a browser with the extension, and load the page
npm run example            # or only serve it at http://127.0.0.1:8080 (PORT to change)
```

Open it over HTTP rather than as a file: content scripts run on `file://` pages
only after **Allow access to file URLs** is turned on for the extension.

## Link forms

| Form | Meaning |
| --- | --- |
| `ant://<64 hex characters>` | A public file, by the address of its DataMap |
| `ant://manifest/<base64url>` | A manifest of one or more files. Each file is a public address or an embedded DataMap, which is how a private file's DataMap bytes travel in a link |
| `ant://manifest/…#<path>` | One file of a manifest, chosen by path or name |
| `ant://<hex DataMap bytes>` | A raw DataMap written as hex. Longer than an address; supported for convenience. Prefer manifest links, which the ant CLI and SDK create (`ant manifest link`, `createManifest()`) |

The SDK's core parses addresses and manifest links, so the extension accepts the
same links as other Autonomi tools. A manifest with several files opens as a list.

## How it works

```
 address bar ──► search redirect / omnibox ──► chrome-extension://<id>/ant/…
                                                   │ the file, shown or downloaded
 web page ──► content script ──┐                   ▼
                               ├──► background service worker
 link form ────────────────────┘     (relay, Range responses for /ant/…)
                                          │ runtime messages
                                          ▼
                              offscreen document: one AutonomiClient
                                          │ WebRTC Direct
                                          ▼
                                 Autonomi storage nodes
```

- **One network client.** Service workers have no `RTCPeerConnection`, so the
  client lives in an [offscreen document](https://developer.chrome.com/docs/extensions/reference/api/offscreen)
  (reason `WEB_RTC`). Every tab shares it, along with its open readers and
  verified records. It connects to mainnet with the SDK's certificate-pinned
  seeds as the browser starts, and stays connected: a client that has just
  connected is still reaching the rest of the network, and its first lookup
  took 4 to 7 s in testing against about 2 s a few seconds later. Turn off
  **Stay connected** in the popup to connect on first use instead and
  disconnect after 10 minutes without work.
- **Open files.** A file is open only while it is used. Images, text, PDFs,
  downloads, and page resources close 3 seconds after their last read (one
  load makes several requests in quick succession). Video and audio opened in
  a tab stay open while that tab shows them, so the player can pause, seek,
  and resume without the file being looked up again; the extension checks
  every 15 seconds which of those tabs are still open. Loading a file again
  later opens it afresh. The SDK's own chunk cache (32 MiB, shared by the
  client) still serves recently fetched chunks; reload the extension to empty
  it.
- **Streaming with byte ranges.** The service worker answers
  `chrome-extension://<id>/ant/<link>` requests with HTTP range responses built
  from random-access reads. Opened in a tab, that URL is the file itself:
  Chrome's own player seeks in video and audio, and files Chrome cannot show
  go to its download manager, which writes large files to disk without holding
  them in memory. Text of any kind is shown as plain text. A manifest with
  several files opens a list of them instead; the extension's `viewer.html`
  page is only for that list, the link form, and links that cannot be opened.
  Media files have their first 1 MiB and last 64 KiB read ahead as soon as they
  open, as the SDK's own media sources do.
- **Address bar.** Chromium does not let extensions register new URL schemes, so
  `ant://…` typed into the address bar becomes a search. A
  `declarativeNetRequest` rule recognises that search on common engines (Google,
  Bing, DuckDuckGo, Yahoo, Startpage, Yandex, Baidu, and others using `q`,
  `query`, `p`, `text`, or `wd`) and redirects it to the file's URL before the
  request leaves the browser. The `ant` keyword skips the search engine
  entirely.
- **Page resources.** A content script watches the DOM for `ant://` URLs in
  resource attributes, fetches each file through the shared client, and
  replaces the URL with a `blob:` URL of the verified content. Files are fetched
  once per page and shared between elements. All of a file's records are
  requested at once, and its type is detected from the bytes as they arrive.
  Smaller files go first: while they load, a large file gets one read at a
  time, so a video does not hold up the images around it.
- **Messaging.** The extension opts into structured-clone message serialization
  (`"message_serialization": "structured_clone"`, Chrome 148), so file bytes
  cross between contexts as byte arrays rather than JSON.

## For page authors

```html
<img src="ant://134e4537ad1b2e29f0dc48f8e025a560989e91055ebf1c66bca2208ca8bba889" alt="…">
<video controls src="ant://manifest/…#clip.mp4"></video>
<a href="ant://manifest/…">Download the dataset</a>
```

- Each element the extension handles gets `data-ant-state="loading"`, then
  `"loaded"` or `"error"`. Failures also set `data-ant-error`. An element with
  several `ant://` attributes, such as `<video src poster>`, is loading until
  all of them are done, and failed if any of them failed. Use them to
  style placeholders or fall back to another source. Do not rely on the
  element's `error` event: the browser can report the original `ant://` URL
  as failed before the extension replaces it.
- Your Content Security Policy must allow `blob:` for the relevant directive
  (`img-src`, `media-src`, ...), as for any client-generated media.
- `<iframe src="ant://…">` gets a `sandbox` attribute if it has none, because a
  `blob:` URL would otherwise give network content your page's origin.
- `<video src="ant://…">`, or a `<video>` whose `<source>` is an `ant://` link,
  streams with seeking, like a video on try.autonomi.com, at any size. A web
  page cannot stream from an extension (Chrome passes only the extension's own
  pages to its service worker), so the extension plays the video in a frame of
  its player page, `iframe[data-ant-player]`, inserted where the video was. The
  frame takes the video's `class`, `style`, `width`, `height`, and playback
  attributes (`controls`, `autoplay`, `muted`, `loop`, `playsinline`,
  `preload`, `poster`, `controlslist`), fills its container's width, and takes
  the video's own aspect ratio. Style it through a class: CSS written for the
  `video` element does not reach it. The `<video>` stays in the page, hidden,
  so references to it still work, but it does not play; scripts that control
  playback do not reach the frame.
- Other page resources, `<audio>` included, are fetched whole, up to a limit
  set in the popup (256 MB by default). Larger files fail with
  `data-ant-error`; link to them instead, and they stream when opened.
- Text in an `<iframe>`, such as Markdown, is shown as plain text; HTML
  renders in the frame's sandbox.
- Scripts (`<script src="ant://…">`), CSS `url(ant://…)`, and `fetch("ant://…")`
  are not supported.

## Security model

- The extension uses the SDK's mainnet profile: seeds whose WebRTC
  certificates and ML-DSA node identities are pinned. Records are verified
  against their content addresses before use.
- Network content never runs as extension code. Responses under `/ant/` carry
  a `sandbox` Content Security Policy, with two exceptions that run no page
  script: PDFs, which Chrome's viewer will not render sandboxed, and audio and
  video, whose built-in player must keep the extension's origin to request
  byte ranges (they get a policy that loads only media). HTML, XML, SVG, and
  script types are served as plain text when opened as documents, so they
  never reach those exceptions. Requests from script or worker destinations
  are refused.
- Settings can point the extension at a custom network through one bootstrap
  multiaddress. Use only an address from a source you trust: it pins the node's
  certificate and identity.
- `viewer.html` and `/ant/*` are web-accessible, so the search redirect and
  links on pages can open them.
- Permissions: `<all_urls>` for the content script and the search redirect,
  `offscreen` for the network host, `storage` for settings, and
  `declarativeNetRequestWithHostAccess` for the redirect.

## Limitations

- When you type `ant://…`, Chrome may send the text to your search engine's
  suggestion service before you press Enter. The page request itself is
  redirected before it is sent. Use the `ant` keyword to avoid suggestions.
- Page `<audio>` elements receive the whole file before playback, within the
  size limit. Page videos stream in a player frame, which page scripts cannot
  control.
- Sites whose Content Security Policy blocks `blob:` URLs cannot show
  `ant://` resources.
- The address bar shows the file's `chrome-extension://<id>/ant/…` URL, not
  the `ant://` link that opened it.
- A file opened by its address has no name, so the SDK names it
  `public-file-<address>.bin`; downloads replace `.bin` with the extension of
  the detected type. Manifest links carry the real name.
- Manifest entries' recorded SHA-256 is not checked, because the extension
  reads through range readers. Records are still verified by the core.

## Development

```bash
npm run dev        # Build, watch, and open a browser that reloads the extension on every change
npm run build      # Bundle into dist/
npm run watch      # Rebuild on change only; reload the extension yourself
npm run typecheck  # Pages (DOM) and the service worker (WebWorker)
npm test           # Unit tests
npm run check      # Typecheck, unit tests, and build
npm run e2e        # Build, then test in a real browser against mainnet
```

`npm run dev` opens a browser with the extension loaded and the link form in
the first tab; `npm run dev -- ant://<address>` opens that file instead. After each
change to `src/` or `static/` it rebuilds, reloads the extension, reopens the
extension's tabs (Chrome closes them on reload), and refreshes open web pages so
they get the new content script. A build error leaves the running version in
place. The browser profile is kept in `.dev-profile/` between runs; delete it
for a clean start, or set `ANT_DEV_PROFILE` to use another folder.

`npm run dev` and `npm run e2e` load the extension through the DevTools
Protocol, because branded Chrome ignores `--load-extension`. They use Chrome for
Testing when Playwright has installed it (`npx playwright install chromium`),
otherwise your installed Google Chrome, or the browser at `CHROME_PATH`. For
`e2e`, set `ANT_E2E_ADDRESS` to test another public file, `ANT_E2E_IMAGE` for
another small public image, and `HEADED=1` to watch.

```
src/
  background/  service worker: offscreen lifecycle, request relay, /ant/ range responses, omnibox, redirect rule
  offscreen/   the network host: one AutonomiClient, reader cache, type detection
  content/     page resources and link clicks
  viewer/      the link form, manifest file lists, and link errors
  popup/       network status and settings
  player/      streams a page's ant:// video inside an extension frame
  shared/      link grammar, message protocol, ranges, content types, settings
static/        manifest, HTML/CSS, Autonomi icons, and bundled fonts
scripts/       build, dev loop, browser launcher, example server, icon rendering, end-to-end test
examples/      an example site built from ant:// resources
```

## License

Dual-licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE), like
the SDK. The bundled WebAssembly's third-party notices are shipped in
`dist/wasm/`.

The pages use the Autonomi brand as try.autonomi.com does. The Autonomi logo
and mark (`static/icons/`) are Autonomi's trademarks and are not covered by
the licenses above; `npm run icons` renders the extension icons from the mark.
Inter and IBM Plex Mono are bundled under the SIL Open Font License 1.1; their
licenses are in `static/fonts/` (and the example's in
`examples/gallery/assets/fonts/`). The brand's display faces, Method and FK
Roman Standard, are proprietary and are not bundled.
