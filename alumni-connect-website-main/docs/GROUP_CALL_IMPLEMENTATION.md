# Alumnex Connect — Group Calling SFU Implementation & Infrastructure Guide

**Branch:** `feature/complete-communication-system`  
**Core Files:** `backend/routes/calls.js` (`POST /api/calls/sfu-token`), `frontend/src/components/chat/ChatModals.js` (`GroupAdminDrawerModal`), `frontend/src/contexts/CallContext.js` (`startGroupCall`), `frontend/src/components/chat/VideoCallOverlay.js`.

---

## 1. Architecture Decision: Why LiveKit SFU Instead of Full-Mesh P2P

Peer-to-peer WebRTC (`simple-peer` / raw `RTCPeerConnection` full mesh) requires each participant to upload N-1 independent upstream media streams and decode N-1 downstream streams. Above 3-4 participants—especially on mid-range Android devices over cellular connections—bandwidth and CPU degrade rapidly.

Instead, Alumnex Connect uses a **Selective Forwarding Unit (SFU)** design backed by **LiveKit**:
- Each group participant uploads only **1 encoded stream** to the SFU; LiveKit forwards adapted simulcast layers downstream.
- **Fail-Closed Design (No Simulated Group Calls)**: Clicking *Group Voice Call (SFU)* or *Group Video Call (SFU)* inside `GroupAdminDrawerModal` invokes `CallContext.startGroupCall(groupId, callType, groupName)` -> `POST /api/calls/sfu-token`.
  - If `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` are **not configured** on the backend, `/api/calls/sfu-token` returns **HTTP `503`** (`{ configured: false, sfu: 'livekit', message: '...' }`) and the frontend displays an explicit configuration toast rather than a fake connected state.

---

## 2. Backend Room Token Minting (`POST /api/calls/sfu-token`)

Implemented in `backend/routes/calls.js`:
1. Authenticates caller via `protect` JWT middleware.
2. Normalizes `groupId` and queries `ChatGroup` to verify caller membership via `group.isGroupMember(req.user.id)` (returns `403` otherwise).
3. Verifies `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` exist.
4. Signs a **2-hour LiveKit AccessToken HS256 JWT**:
   - `iss`: `LIVEKIT_API_KEY`
   - `sub`: `req.user.id`
   - `video`: `{ roomJoin: true, room: "alumnex-group-<groupId>", canPublish: true, canSubscribe: true, canPublishData: true, roomAdmin: group.isGroupAdmin(req.user.id) }`
5. Logs an audit `CallRecord` (`callType: 'group'`, `status: 'connected'`).
6. Emits `group:call:started` to every group member's personal Socket.IO room so peers can join the group call.

---

## 3. Deployment Requirements, Service Configuration & Costs

Per architectural requirements, group SFU video requires external LiveKit media infrastructure:

### Option 1: LiveKit Cloud (Fastest Setup)
- **Account & Credentials**: Create a project at LiveKit Cloud to obtain `LIVEKIT_URL` (`wss://<project>.livekit.cloud`), `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET`.
- **Pricing / Free Tier**: LiveKit Cloud Build/Free tier typically includes a monthly quota of free participant minutes/bandwidth (verify current plan limits before production launch), scaling on pay-as-you-go per-minute pricing afterward.
- **CSP Compatibility**: `https://*.livekit.cloud` and `wss://*.livekit.cloud` are already allowlisted in both `render.yaml` and `frontend/public/index.html` (`connect-src`).

### Option 2: Self-Hosted LiveKit Server (VM / Docker / Kubernetes)
- **Compute & Network**: Linux VPS (minimum 2 vCPU / 4 GB RAM for small-to-medium campus groups), public static IP, TLS certificate for `wss://`, open TCP `443` / `7881` + UDP media port range (`50000-60000` or `RTC` config).
- **Cost**: ~\$12–\$24/month VPS cost with zero per-minute SaaS markup, plus DevOps maintenance.
- **CSP**: If using a custom domain (e.g., `wss://livekit.alumnex.edu`), append `wss://livekit.alumnex.edu` to `connect-src` in `render.yaml`, `backend/server.js` Helmet CSP, and `frontend/public/index.html`.

### Frontend SDK Upgrade Note (Optional Rich In-Page Grid)
Currently `CallContext.js` + `VideoCallOverlay.js` successfully request authenticated LiveKit SFU room tokens and establish `groupCallSession` metadata via `/api/calls/sfu-token` without adding bundle bloat until LiveKit credentials are provisioned. Once LiveKit Cloud/self-hosted is active and a full in-overlay multi-tile LiveKit grid is desired, add `livekit-client` (`@livekit/components-react`) in `frontend/package.json` to connect directly to `groupCallSession.url` with `groupCallSession.token`.
