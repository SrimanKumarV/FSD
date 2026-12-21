# Alumnex Connect — Manual Calling & Presence Acceptance Test Plan

Verify these end-to-end scenarios against staging or production after Render env parity (`SOCKET_REDIS_URL` read-write + Twilio + LiveKit on all 3 backends) is confirmed:

| ID | Scenario | Steps | Expected Result |
|----|----------|-------|-----------------|
| MP-1 | Same-Instance 1:1 Voice Call | User A & User B both connected to `9y5t`; A clicks Voice Call | B receives incoming call ring immediately; answering connects bi-directional audio; ending logs `call-log` message |
| MP-2 | Cross-Instance 1:1 Video Call | User A connected to `9y5t`, User B connected to `-2` or `-backup` | `call:request` resolves via Redis (`redis-fetch-sockets` or `shared-presence-registry`), rings B cleanly, WebRTC + Twilio TURN connects video & audio |
| MP-3 | Offline Recipient | User A calls User C who has closed all tabs | Immediate actionable notification (`Recipient is currently offline.`), local ringtone & mic stop immediately, missed notification queued |
| MP-4 | Busy Peer Collision | User A & B are in active call; User C calls B | C receives `User is busy on another call` and returns cleanly to `idle` |
| MP-5 | Multi-Tab Presence Lifecycle | User A opens Tab 1 & Tab 2; minimizes Tab 1 (Away) while keeping Tab 2 active | Observers see User A as `Active now` (green); closing Tab 2 changes A to `Away` (amber); closing Tab 1 marks A `Offline` with `Last seen` |
| MP-6 | In-Call Indicator | User A & B enter a call; User C views Chat / Profile / Network | User A & B display `In a call` (indigo dot/pill); upon `call:end`, both revert to `Active now` and no ghost `'default'` session remains |
| MP-7 | JWT Silent Refresh | Let access token expire on idle tab while API call triggers `/auth/refresh` | `auth:token-refreshed` updates Socket.IO auth without dropping user offline or interrupting chat/calls |
| MP-8 | Admin Diagnostics Panel | Open `/admin` -> System Health as Admin vs direct API call as Student | Admin sees live Coordination Redis, Presence, TURN/LiveKit & CallFlow counts; Student receives `403 Forbidden` |
