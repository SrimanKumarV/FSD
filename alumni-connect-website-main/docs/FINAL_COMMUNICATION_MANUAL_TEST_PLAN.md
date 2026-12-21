# Alumnex Connect — Final Real-World Communication Manual Test Plan

**Purpose:** Validate 1:1 WebRTC calling, Twilio TURN forced relay, LiveKit multi-participant group calls, Android WebView calling, and 3-backend Redis coordination on real devices and separate networks.  
**Rule:** Do **NOT** mark any test `PASS` until real execution evidence is recorded below.

---

## Device & Network Matrix Setup
- **Device A:** Desktop Browser (Chrome/Edge Latest) or Android Phone on **Network A (Wi-Fi)**
- **Device B:** Separate Android Phone (Chrome or Capacitor APK) / Desktop on **Network B (Cellular 4G/5G Mobile Data or Hotspot)**
- **Precondition:** All 3 Render backends deployed with healthy `SOCKET_REDIS_URL`, `TWILIO_*`, and `LIVEKIT_*` verified on `/api/health`.

---

## Real-World Acceptance Checklist (17 Mandatory Tests)

| # | Test Scenario | Device / Browser / OS | Network | Expected Behavior | Actual Behavior | Result | Evidence / Defect Notes |
|---|---|---|---|---|---|---|---|
| 1 | **1:1 Voice Call Over Different Networks** | `<fill>` | Wi-Fi <-> Mobile Data | Ring, accept, clear bi-directional audio, timer runs, server `call-log` saved | `<pending>` | **BLOCKED (Requires Live Infra & Devices)** | Pending provisioning |
| 2 | **1:1 Video Call Over Different Networks** | `<fill>` | Wi-Fi <-> Mobile Data | Video renders both sides, camera switch works, mute/cam toggles work | `<pending>` | **BLOCKED (Requires Live Infra & Devices)** | Pending provisioning |
| 3 | **Twilio TURN Forced Relay (`?forceRelay=1`)** | `<fill>` | `?forceRelay=1` on client | `VideoCallOverlay` HUD displays `TURN` + candidate type **`relay`** & RTT; no silent STUN fallback | `<pending>` | **BLOCKED (Requires `TWILIO_*`)** | Capture HUD screenshot |
| 4 | **Mid-Call Network Switch (Wi-Fi -> 4G)** | Android Chrome/APK | Wi-Fi -> Cellular switch | Overlay shows `reconnecting`, `restartIce()` recovers audio/video automatically | `<pending>` | **BLOCKED** | Record ICE recovery logs |
| 5 | **Camera Permission Denied** | Desktop / Android | Wi-Fi | Graceful warning, falls back cleanly to audio-only call (no crash) | `<pending>` | **PENDING** | Verified in unit tests only |
| 6 | **Microphone Permission Denied** | Desktop / Android | Wi-Fi | Clear permission error notification, call resets cleanly to `idle` | `<pending>` | **PENDING** | Verified in unit tests only |
| 7 | **Incoming Call While Chat Page Inactive** | Desktop (`/dashboard` or `/settings`) | Wi-Fi | `VideoCallOverlay` pops over current page with caller name/photo & ringtone; Accept connects | `<pending>` | **PENDING** | Verified in code/global mount |
| 8 | **1:1 Call Rejection** | Device A + B | Any | Callee clicks Decline -> Caller notified, `CallRecord.status === 'rejected'`, ringtone stops | `<pending>` | **PENDING** | Loopback tested in Jest |
| 9 | **Missed Call Flow** | Device A -> Offline/Unanswered Device B | Any | 45s timeout / offline emits missed call record, missed badge in Call History, push notification sent | `<pending>` | **PENDING** | Loopback tested in Jest |
| 10 | **Disconnection & Reconnection Recovery** | Desktop / Mobile | Brief airplane mode toggle | Socket reconnects, LiveKit / WebRTC ICE restarts without duplicate rings | `<pending>` | **BLOCKED** | Pending staging test |
| 11 | **3-Person LiveKit Group Call** | 3 Separate Accounts | Mixed Wi-Fi / 4G | Creator starts call -> 2 peers receive incoming Join/Decline modal -> 3 tiles + active speaker glow | `<pending>` | **BLOCKED (Requires `LIVEKIT_*`)** | Pending LiveKit keys |
| 12 | **5-Person LiveKit Group Call** | 5 Separate Accounts | Mixed Networks | 3-col responsive grid, audio/video/screen share smooth, participant drawer shows 5 | `<pending>` | **BLOCKED (Requires `LIVEKIT_*`)** | Render unit tested |
| 13 | **Group Participant Joining Late** | 2 active + 1 joins from chat banner | Mixed | Active Call banner displays in Chat -> clicking Join connects with live participant count updated | `<pending>` | **BLOCKED (Requires `LIVEKIT_*`)** | Loopback tested |
| 14 | **Group Participant Leaving / Kicked** | 3 active -> 1 leaves / 1 kicked by admin | Mixed | Leaving updates count & ends room at `0`; kicked member is evicted immediately from LiveKit & modal closes | `<pending>` | **BLOCKED (Requires `LIVEKIT_*`)** | Server eviction mocked |
| 15 | **Android App Background Behavior** | Capacitor Android APK | Cellular | Active call screen wake lock & `MODE_IN_COMMUNICATION` keep audio stable across brief backgrounding | `<pending>` | **PENDING (Device Test)** | Verify `MainActivity.java` bridge |
| 16 | **Android Screen Locked Incoming Behavior** | Capacitor Android APK (Locked / Killed) | Cellular | **Known Limitation:** FCM push notification appears on lock screen to tap/open app; native ConnectionService dialer ringtone UI is NOT implemented | `<pending>` | **NOT IMPLEMENTED (Native CallKeep)** | Documented honestly |
| 17 | **3-Backend Cross-Instance Calling** | User A on `backend-backup`, User B on `backend-9y5t` | Render Cloud | DM, `call:request`, `group:call:started`, presence survive across different Render backend nodes | `<pending>` | **BLOCKED (Requires Read-Write `SOCKET_REDIS_URL`)** | 3-node bus tested in Jest |
