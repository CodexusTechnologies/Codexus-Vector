# Building and releasing Codexus Vector

This guide is for the Codexus Technologies engineering team. It explains how to run the project locally, how each platform package is produced, and how releases are published.

## Prerequisites

* Node.js 24 or newer
* For Windows installers: a Windows machine (or the GitHub Actions Windows runner)
* For macOS: a Mac with Xcode 16 or newer
* For Android: Android Studio with JDK 21
* For HarmonyOS: DevEco Studio 5 or newer
* Python 3 with Pillow if you want to regenerate icons, and Playwright if you want to regenerate screenshots

## Everyday development

```bash
npm install
npm run dev
```

Open the address that Vite prints. Changes reload instantly.

`npm run build` writes a single self contained `dist/index.html` plus the icon and manifest. The same build is used by every platform.

## Desktop (Windows, macOS, Linux)

The desktop shell lives in `desktop/`. `main.cjs` creates the window, the native menus and the file associations; `preload.cjs` exposes a small safe bridge to the editor.

```bash
npm run desktop      # run the desktop app from source
npm run dist:win     # Windows installer and portable app in release/
npm run dist:mac     # universal macOS disk image and zip in release/
npm run dist:linux   # AppImage and deb in release/
```

Installer settings are in the `build` section of `package.json`.

### Code signing (optional but recommended for sales)

Unsigned installers work, but Windows and macOS show a warning on first launch. To sign automatically in CI, add these repository secrets under **Settings, Secrets and variables, Actions**:

<table>
  <tr><th>Secret</th><th>Purpose</th></tr>
  <tr><td>WIN_CERTIFICATE_P12_BASE64</td><td>Windows code signing certificate (.p12 or .pfx) encoded as base64</td></tr>
  <tr><td>WIN_CERTIFICATE_PASSWORD</td><td>Password for the Windows certificate</td></tr>
  <tr><td>MAC_CERTIFICATE_P12_BASE64</td><td>Apple Developer ID Application certificate encoded as base64</td></tr>
  <tr><td>MAC_CERTIFICATE_PASSWORD</td><td>Password for the Apple certificate</td></tr>
  <tr><td>APPLE_ID</td><td>Apple ID used for notarization</td></tr>
  <tr><td>APPLE_APP_SPECIFIC_PASSWORD</td><td>App specific password for that Apple ID</td></tr>
  <tr><td>APPLE_TEAM_ID</td><td>Apple Developer team identifier</td></tr>
</table>

## Android

The Android Studio project is in `android/`.

```bash
npm run mobile:sync      # build the web app and copy it into android/ and ios/
npm run android:open     # open in Android Studio
```

From Android Studio choose **Build, Generate Signed App Bundle or APK**. On the command line:

```bash
cd android
./gradlew assembleRelease bundleRelease
```

Release signing reads these environment variables, which CI fills from secrets of the same names:

<table>
  <tr><th>Secret</th><th>Purpose</th></tr>
  <tr><td>ANDROID_KEYSTORE_BASE64</td><td>Upload keystore encoded as base64 (CI only)</td></tr>
  <tr><td>ANDROID_KEYSTORE_PASSWORD</td><td>Keystore password</td></tr>
  <tr><td>ANDROID_KEY_ALIAS</td><td>Key alias</td></tr>
  <tr><td>ANDROID_KEY_PASSWORD</td><td>Key password</td></tr>
</table>

Without them the release APK is signed with a debug key, which installs fine on devices but cannot be uploaded to Google Play.

## iOS and iPadOS

The Xcode project is in `ios/`.

```bash
npm run mobile:sync
npm run ios:open
```

In Xcode select the **App** target, set your team under **Signing and Capabilities**, then **Product, Archive** and upload to App Store Connect. CI produces an unsigned .ipa for testing and sideloading; App Store builds must be signed with the Codexus Technologies Apple Developer account.

## HarmonyOS

The DevEco Studio project is in `harmonyos/`. It hosts the editor in an ArkWeb component and adds a native save bridge (`entry/src/main/ets/pages/Index.ets`).

```bash
npm run harmony:prepare   # build and copy the editor into the rawfile folder
```

Then open `harmonyos/` in DevEco Studio, sign in, let it generate an automatic debug signature and press **Run**. For AppGallery, configure your release certificate in **File, Project Structure, Signing Configs** and choose **Build, Build Hap(s)/APP(s), Build APP(s)**.

HarmonyOS packages must be signed with a Huawei developer certificate, so CI publishes the ready to build project rather than a .hap file.

## Icons and screenshots

```bash
npm run icons          # regenerate every icon from assets/brand
npm run screenshots    # regenerate README screenshots (needs a running preview on port 4173)
```

To serve the build for screenshots:

```bash
npm run build
npm run preview
```

## Releasing

1. Update the version in `package.json`, `android/app/build.gradle` (versionName and versionCode), `ios/App/App.xcodeproj` (MARKETING_VERSION), `harmonyos/AppScope/app.json5` and `src/ui/appdialogs.js`.
2. Add the changes to `CHANGELOG.md` and `docs/RELEASE_NOTES.md`.
3. Commit and push to `main`. When the version in `package.json` changes, the **Build and Release** workflow creates the tag `v<version>` automatically. Pushing a tag yourself or running the workflow from the Actions tab works too.

The **Build and Release** workflow builds every package in parallel and publishes a GitHub Release with all files attached. The README download links always point to the newest release.

The **Deploy web app to GitHub Pages** workflow publishes the browser version on every push to `main`. If the first run fails, open **Settings, Pages** and set **Source** to **GitHub Actions**, then run the workflow again.
