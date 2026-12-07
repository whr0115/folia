<p align="center">
  <strong>Folia · Android maintenance fork</strong><br/>
  Immersive lyrics player · independently maintained at <a href="https://github.com/whr0115/folia">whr0115/folia</a>
</p>

<p align="center">
  <a href="https://github.com/whr0115/folia/releases"><img alt="release" src="https://img.shields.io/github/v/release/whr0115/folia?label=release"/></a>
  <a href="https://github.com/whr0115/folia/blob/main/LICENSE"><img alt="license" src="https://img.shields.io/github/license/whr0115/folia"/></a>
  <a href="https://github.com/whr0115/folia/stargazers"><img alt="stars" src="https://img.shields.io/github/stars/whr0115/folia?style=social"/></a>
</p>

> [!IMPORTANT]
> **Install and go — no self-hosted backend, no account of mine required.**
>
> Sign-in code for NetEase Cloud Music, QQ Music and KuGou ships inside the APK and is dispatched
> by the native Android bridge. After scanning the QR code, search, playlists, lyrics, artwork and
> stream URLs are fetched by the app itself from the official servers, **with no third-party relay**.
> Without an optional AI theme key, only AI theme generation and a few proxy features are unavailable;
> playback, lyrics, artwork and local music keep working.
>
> Version checks and downloads use **this repository's GitHub Releases**:
> <https://github.com/whr0115/folia/releases>. The in-app checker reads the same `latest` endpoint.

## Contents

- [What this is](#what-this-is)
- [What this fork maintains](#what-this-fork-maintains)
- [Features](#features)
- [Install and update](#install-and-update)
- [Permissions](#permissions)
- [Compatibility and limits](#compatibility-and-limits)
- [Troubleshooting](#troubleshooting)
- [Building from source](#building-from-source)
- [Feedback](#feedback)
- [Origins and license](#origins-and-license)
- [Legal and disclaimer](#legal-and-disclaimer)

## What this is

Folia is a music player built around **full-screen immersive lyrics**: search and play from NetEase
Cloud Music, QQ Music, KuGou, Spotify, YouTube Music, Apple Music, Navidrome and a local library, with smart lyric matching,
AI-generated color themes and a range of full-screen lyric animations.

This repository is the **Android (Capacitor) container** for that same web codebase, plus everything
a phone or live wallpaper needs on top: native sign-in bridges, a dynamic lyrics wallpaper, a
visualizer overlay, a music lock screen, status-bar lyrics, a foreground playback service and
older-device compatibility.

It is maintained independently. It is **not** an official Android client and does not represent any
mobile roadmap of the upstream project. Baseline: community build **0.7.29.2**,
package `top.izuna.foliamajor`.

| Item | Value |
| --- | --- |
| Repository | <https://github.com/whr0115/folia> |
| Releases / updates | [Releases](https://github.com/whr0115/folia/releases) |
| Default branch | `main` |
| License | [AGPL-3.0](LICENSE) |
| Stack | React + TypeScript + Vite / Capacitor / Kotlin |

## What this fork maintains

Instead of chasing new platforms, this branch focuses on four plain promises: it installs, it starts,
it renders, and it can be configured. The **Aurora Update** (December 2026) collects the work into
one release; the in-app **Settings → Help → Release notes** carries the full eight-section write-up.

1. **Identity and release sources** — the first-run QQ group dialog, the previous author's cloud-drive
   shortcuts, the project link, the update checker, AI help and diagnostic links all point at
   `whr0115/folia`. App name and package name stay untouched so a new build installs over an old one.
2. **Older WebViews are no longer blocked** — native code no longer rejects Chromium below 100;
   the front end targets es2018 and polyfills `Object.entries`, `AbortController`,
   `Promise.finally / any`, `Intl.*`, `ResizeObserver`, `randomUUID` and friends.
3. **Startup is observable** — the dropped `define` helper is restored, the splash is removed
   unconditionally after 600 ms, an error boundary shows the full stack with a reload button, and
   the diagnostic layer is static HTML that survives any script failure.
4. **Status-bar lyrics without root** — the Lyricon entry (a third-party root / Xposed module) is
   gone. The new status-bar lyrics use the app's own floating window docked to the top strip, with
   controls for the switch, font-size mode, custom size and width.
5. **A font market that only lists fonts you can actually get** — a built-in list of 12 OFL fonts
   served as direct links. No third-party HTML parsing, no multi-megabyte zip archives, no
   purchase / authorization endpoints. Browsing, search and paging happen locally.
6. **Retired AI channels are retired** — the stopped FOLIA free channel, its machine code, credits,
   check-in and contribute page are removed; only providers with your own API key remain.
7. **Sign-in platforms, sorted out again** — Spotify, YouTube Music and Apple Music are back;
   Qishui's upstream service has stopped, so it is removed from every platform picker. Data already
   on the device is untouched, so startup will not complain. Overseas platforms need network access
   and an account of their own.
8. **Logs step back** — after startup a single prompt asks whether the real page is visible;
   confirming hides the floating log button. Errors keep writing to localStorage, a fatal error brings
   the button back in red, and Help can open the log at any time.

## Features

| Module | Notes |
| --- | --- |
| Local sign-in | Built-in API code + native bridge; QR login for three platforms, no backend. |
| Online and local playback | Search, playlists, albums, lyrics, artwork, word-by-word lyrics; local audio with sidecar `.lrc` / `.ttml` / `.qrc` files. |
| Dynamic lyrics wallpaper | Runs as a live wallpaper; "follow" mode draws the same visualizer as the player. Blurred art, theme color, custom image or video backgrounds. |
| Visualizer overlay | A WebView above the wallpaper running the player's own renderer. |
| Music lock screen | The same overlay hosted on the lock screen, with dismiss, artwork, title, progress and transport controls. |
| Status-bar lyrics | The app's own floating window on the top strip, single-line lyrics like KuGou; **no root**, adjustable size and width. |
| Native lock-screen lyrics | Writes `MediaMetadata["lyricInfo"]` on ColorOS; the ROM decides whether to render it. |
| Safe area and cutouts | Native code publishes `--folia-safe-area-*`; immersive mode leaves no black bars. |
| Foreground playback | Foreground service + media notification; notification, lock screen and headset controls return to the app. |
| Native analysis models | Beat and stem models for smart motion run on onnxruntime; they survive screen-off and background track changes. |
| Font market | 12 OFL fonts, direct downloads, applicable to in-app and desktop lyrics. |
| Release notes | Settings → Help → Release notes, eight sections covering this build. |
| Runtime log | Settings → Help → View log; opens automatically on a fatal error, with copy-all for bug reports. |

## Install and update

**Install**

1. Download the newest `folia-*-release.apk` from [Releases](https://github.com/whr0115/folia/releases);
2. Allow installing apps from unknown sources, then install;
3. Sign in to a music provider, and grant overlay permission when guided if you want floating features.

**Update**

- In-app: **Settings → Help → Check for updates** reads this repository's `latest` release and shows
  download progress;
- Or download a new APK from Releases and install over it. The signature is consistent, so accounts
  and settings survive.

Keep the package `top.izuna.foliamajor` and the same signature. Do not mix builds signed by someone
else; if you previously installed one, uninstall it first.

## Permissions

| Permission | Used for | If denied |
| --- | --- | --- |
| Internet | Songs, lyrics, artwork, update checks | Online features stop; local music still plays. |
| Notifications | Foreground service and media notification | Background playback is more likely to be killed. |
| Display over other apps | Status-bar lyrics, floating lyrics, visualizer overlay | Those switches have no effect; tapping an entry asks first and rechecks when you return from system settings. |
| Accessibility settings | Some ROMs require it for stable overlays | A secondary entry is offered in the guide; the app declares no accessibility service. |
| Background pop-up / lock-screen display / autostart | Launching the music lock screen on ColorOS-like ROMs | The lock screen may be silently blocked; the settings page has ROM diagnostics. |
| Read local audio | Importing local music | The local library stays empty. |

**No root and no Xposed module is required.**

## Compatibility and limits

- **WebView**: Chromium **87 and above** is the supported target (covering the Redmi Note 8 on 87).
  80–86 no longer error but are unverified on real hardware; 61–79 parse modules and show the boot
  log; **below 60 stops at the diagnostic screen** because ESM and dynamic import are syntax-level
  requirements — full support would need a separate ES5 build.
- The music lock screen is a real lock-screen Activity; some ROMs block background Activity starts.
- Native lock-screen lyrics only work on certain ColorOS versions; elsewhere it is a no-op.
- The Capacitor container does **not** promise full-disk library scanning, Android Auto or store distribution.
- Qishui's upstream service has stopped; this branch no longer offers sign-in or playback for it.
- Copyright for online music, lyrics and artwork belongs to the respective rights holders.

## Troubleshooting

**Black screen or stuck on the boot log**
Tap the floating log button in the bottom-right corner and copy everything into an issue. If it was
hidden, use **Settings → Help → View log**. Once you confirm the real page is visible, the log steps
back into the background.

**Status-bar lyrics switch is on but nothing appears**
Check "Display over other apps". The switch now asks for permission first and rechecks when you come
back from system settings. Some ROMs also need accessibility / background pop-up permission; the guide
offers a secondary entry.

**A font fails to download**
Fonts are served by jsDelivr, so that CDN must be reachable; the dialog reports the concrete reason.
Every font in the list is OFL — there is no purchase or authorization step and no large archive.

**The UI stalls when returning from the background**
In the background, rAF and animations stop, videos pause and the log layer stops refreshing its DOM.
Pending callbacks are flushed in small batches across frames on return. If it still stalls, report the
device model, Android version and WebView version.

**Update check does nothing**
It reads `api.github.com/repos/whr0115/folia/releases/latest`, which may be unreachable on some
networks; download manually from Releases instead. Unauthenticated GitHub API calls are limited to
60 per hour per IP.

## Building from source

See [BUILD_README.md](BUILD_README.md) for the full environment, commands and signing notes. Short path:

```bash
npm ci
npm run cap:sync:android
cd android && ./gradlew assembleRelease
```

`cap:sync:android` is the repository's own pipeline (web build → model verification → `cap sync android`);
do not split it into hand-written steps. Output lands in `android/app/build/outputs/apk/release/`.

## Feedback

- Issues: <https://github.com/whr0115/folia/issues> — please include **device model, Android version,
  WebView version and reproduction steps**, plus the copied log if available (no root or logcat needed).
- Feature suggestions and PRs are welcome; check existing issues first to avoid duplicates.
- This repository is maintained by one person, so replies may be slow — but every report is read.

## Origins and license

This repository continues from the Folia community edition (AGPL-3.0) web / desktop code and its
Android container. Upstream and protocol references live in
`src/services/onlineMusic/UPSTREAMS.md` and in module comments. All project links, update sources and
feedback entries point here; the app no longer contains the previous author's groups, cloud-drive
distribution or stopped backend services.

Fonts in the market are distributed unmodified under **OFL 1.1**; see each font repository's
`OFL.txt`.

This project is licensed under [AGPL-3.0](LICENSE). Read the full license before using, modifying or
redistributing it; when you distribute a modified build, provide the corresponding source under AGPL-3.0.

## Legal and disclaimer

This project demonstrates playback animation, interface design and related engineering. It is for
personal study, technical exchange and non-commercial testing only — do not use it commercially.
It was developed with extensive AI assistance and may still contain subtle issues; sorry for any
inconvenience.

Respect digital copyright, follow local law and each music platform's terms of service, and support
official releases whenever you can.

## Support Me

If this little app helps you, you can support it by scanning a code below. Thank you!

<img src="public/sponsor/alipay.png" alt="Alipay" width="240" /> <img src="public/sponsor/wechat.png" alt="WeChat" width="240" />
