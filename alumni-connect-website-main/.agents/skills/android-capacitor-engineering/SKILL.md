---
name: android-capacitor-engineering
description: >-
  Capacitor 8.7 Android mobile wrapper engineering guide for Alumnex Connect
  covering mobile-wrapper/, com.alumnex.connect, FCM push notifications,
  mobile OAuth deep links, in-app updates, and GitHub Actions APK builds. Use
  when touching mobile-wrapper/, push notifications, or mobile-specific UI.
---

# Android & Capacitor Engineering

Maintain parity between the web app and the native Android wrapper (`com.alumnex.connect`).

## Verified Mobile Architecture (`82e782e`)

- **Framework**: **Capacitor 8.7** (`@capacitor/core`, `@capacitor/android`, `@capacitor/cli` `^8.7.1`, `@capacitor/app` `^8.1.2`, `@capacitor/browser` `^8.0.5`, `@capacitor/push-notifications` `^8.1.3`). Note: `README.md` still references "Capacitor 6".
- **Config**: `mobile-wrapper/capacitor.config.json` loads `https://alumnex-connect.onrender.com` with `webDir: "www"`.
- **Sync & Build**: `mobile-wrapper/build-and-sync.js` and `.github/workflows/build-apk.yml` (Java 17 Temurin, Gradle `assembleRelease`, injects `google-services.json` from GitHub Secrets, verifies `:capacitor-push-notifications` link).
- **Push Notifications**: Android FCM (`frontend/src/utils/mobilePushManager.js`, `backend/services/fcmService.js`, `firebaseAdmin.js` `^14.6.0`, `notificationDispatcher.js`, `models/NotificationDevice.js`) alongside Web Push (`web-push`).
- **Auth & Updates**: Bearer token storage in `mobileTokenStore` (`api.js`), `x-mobile-app: capacitor` header, deep-link OAuth callbacks, and `frontend/src/services/updateService.js`.

## Engineering Rules

1. **Never overwrite native Android configs blindly**: Review `mobile-wrapper/android/` before regenerating or modifying.
2. **Protect Firebase credentials**: Never read, print, commit, or copy `google-services.json`, `*-firebase-adminsdk-*.json`, or `service-account.json` into tracked paths.
3. **Mobile-safe networking & layout**: Use `isCapacitor` checks in `frontend/src/utils/api.js`, respect safe areas, and preserve the 2-column mobile stats grid on Dashboard/DevPulse.
4. **Permissions & audio bridge**: Handle notification/camera/mic permission denials gracefully and preserve Android audio/wake behavior during calls.
5. **Local tooling awareness**: Check installed Java/Android SDK versions before running local Gradle commands (CI uses Java 17; local machines may differ).
