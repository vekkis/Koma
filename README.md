# Koma — Komga Comic & Manga Reader

**Koma** is a React Native / Expo mobile and tablet reader for [Komga](https://komga.org/) comic and manga servers.

## Features

- **Cross-device page-level sync** via Komga's `read-progress` API (`PATCH/DELETE /api/v1/books/{bookId}/read-progress`).
- **Offline downloads & sync queue:** download books for local-first reading, buffer page progress in `AsyncStorage` across network outages, coalesce updates per book, and show a conflict banner if another device progressed differently.
- **Reading directions & continuous scrolling:** Western (**LTR**), Manga (**RTL**), **Webtoon** (seamless vertical scroll), and optional continuous multi-book scrolling. Inherits Komga's per-series reading direction by default with per-series overrides.
- **Tablet two-page spread view:** automatic side-by-side spreads in landscape orientation, cover page separation, and automatic wide double-page detection.
- **Smart page prefetching:** sliding prefetch window into the `expo-image` cache (configurable separately for Wi-Fi and mobile data).
- **Authentication:** supports both **Komga API Key (`X-API-Key`)** and **email & password (`Basic Auth`)**, stored securely with `expo-secure-store`.
- **Browsing:** Home (*Keep Reading*, *On Deck*, *Recently Added*), Libraries & Series with filters, Collections & Read Lists, Downloads, and Search.
- **Responsive UI:** bottom tab bar on phones and left navigation rail on tablets.
- **In-app Android updates & CI/CD:** checks GitHub Releases for newer `.apk` builds and builds signed release APKs automatically via GitHub Actions.

## Getting Started (Expo Go)

```powershell
npm install
npx expo start
```

Scan the QR code on an Android or iOS device using **Expo Go** (or build a native development/release binary with `npx expo run:android`).

> **Note on local HTTP servers:** Local network `http://` addresses (for example `http://192.168.1.50:25600`) are allowed in the app configuration (`expo-build-properties` on Android and `NSAllowsLocalNetworking` on iOS).

## Tests & Typechecking

```powershell
npx tsc --noEmit
npm test -- --watchAll=false
```

## Creating a Komga API Key

Open the Komga web UI → **Account Settings** → **API Keys** → **Generate new API key**, then paste the key into Koma's login screen.
