# Kiến trúc

Tài liệu cho người bảo trì: các lớp, luồng dữ liệu, giao thức realtime, giới hạn và cách mở rộng.

## Các lớp

```
Discord (bot token, chỉ ở server)
   │  src/lib/discord/fetchGuild.ts  → DiscordSnapshot (JSON)
   ▼
Next.js API  /api/discord, /api/event          (src/app/api)
   │
   ├─► Trình duyệt
   │     src/game/world.ts     snapshot → bản đồ ô (cánh, phòng, nội thất, chỗ ngồi)
   │     src/game/layouts.ts   10 kiểu bố cục phòng (registry)
   │     src/game/render.ts    vẽ sàn/tường/nội thất theo chunk 16×16 ô, cache LRU
   │     src/game/engine.ts    vòng lặp canvas: camera, di chuyển, tìm đường, avatar, nhãn, minimap
   │     src/components/*      giao diện React (sidebar, chat, toolbar, bảng quản trị)
   │
   └─► server.mjs  (một tiến trình Node: Next + WebSocket /ws)
         realtime/hub.mjs      người online, vị trí, chat, voice signaling, quyền
         realtime/roles.mjs    role ADMIN/MOD/USER, quyền theo tên Discord, luật kênh
         realtime/layouts.mjs  id bố cục server chấp nhận (khớp với layouts.ts, có test)
         data/*.json           chat, thành viên, luật kênh, sự kiện, phiếu bầu
```

Nguyên tắc:

- **Server quyết định quyền.** Kênh ẩn, chỉ đọc, slowmode, role tối thiểu, giới hạn phòng voice đều được kiểm tra trong `hub.mjs`. Giao diện chỉ ẩn nút cho đẹp.
- **`src/game` không phụ thuộc React.** Có thể test bằng Node (`npm test`) và dùng lại cho bản khác.
- **Một nguồn sự thật cho mỗi thứ.** Kiểu dữ liệu realtime ở `src/lib/realtime/types.ts`, lịch sự kiện ở `src/lib/event/types.ts` + `schedule.ts`, bố cục ở `src/game/layouts.ts`.

## Giao thức realtime (WebSocket `/ws`, JSON)

Client → server: `hello`, `profile`, `move`, `emote`, `chat.history|send|edit|delete|react|pin`, `typing`, `voice.join|leave|state`, `rtc.signal`, `admin.claim`, `role.toggle`, `members.list`, `channel.rules`.

Server → client (rút gọn):

| Tin | Khi nào | Ghi chú cho quy mô lớn |
|---|---|---|
| `welcome` | vừa vào | danh sách người online (không kèm vị trí mới nhất) + quyền của mình |
| `moves` `{m:[[n,x,y,zone]…], o:[n…]}` | mỗi 100 ms | **chỉ người ở gần** (lưới 720 px, ô của mình + 8 ô quanh). Ô của mình 10 Hz, ô bên cạnh 5 Hz. Tối đa 200 người/lần. `o` = ra khỏi tầm nhìn |
| `peer.join/update/leave` | vào/đổi tên/role/ra | gửi mọi người |
| `voice.state` `{id, from, to, peer}` | ai đó vào/ra phòng voice | delta, không gửi lại toàn bộ |
| `chat.message/updated/deleted`, `typing` | | **chỉ người đang mở kênh** (40 kênh mở gần nhất) |
| `chat.ping` `{channelId, at}` | tin mới ở kênh mình không mở | chỉ để hiện chấm chưa đọc |
| `channel.rules` | ADMIN/MOD đổi luật/bố cục | delta; chỉ gửi lại toàn bộ quyền khi đổi ai thấy kênh |
| `me.update`, `notice`, `error` | | |

Mỗi tin broadcast được mã hoá một lần (`textFrame`) rồi ghi cho nhiều socket. Client chậm (hàng đợi > 512 KB) bị bỏ qua lượt `moves` để không kéo cả server.

## Giới hạn và hằng số

| Hằng số | Giá trị | Ở đâu |
|---|---|---|
| Người online thử tải | 1000 | `npm run loadtest` |
| Kênh thử | 520 (bản đồ ~443×398 ô, dựng ~20 ms) | `tests/world.test.mjs` |
| Kiểu bố cục phòng | tối đa 10 (`LAYOUT_LIMIT`), đang có 9 | `src/game/layouts.ts` |
| Phiên trong lịch sự kiện | tối đa 120 (`MAX_SCHEDULE`) | `src/lib/event/types.ts` |
| Hàng mỗi cánh | 7 (`MAX_ROWS_PER_WING`) | `src/game/world.ts` |
| Người mỗi phòng voice (mesh) | min(userLimit, `VOICE_MESH_MAX`=12) | `realtime/hub.mjs` |
| Tin lưu mỗi kênh | 5000 | `realtime/hub.mjs` |
| Bộ nhớ cache bản đồ | 24 M pixel (10 M trên màn hình hẹp) | `StaticLayer` trong `render.ts` |

Kết quả load test (máy cloud 1 nhân, trường hợp xấu nhất: 1000 người cùng đi liên tục, 10 tin chat/giây):
CPU hub ~50% một nhân, event loop p99 ~50 ms, RAM ~150 MB, mỗi người nhận ~10 KB/s. Khi mọi người đứng yên phần lớn thời gian (thực tế), băng thông thấp hơn nhiều.

## Hiệu năng phía trình duyệt

- Bản đồ tĩnh vẽ theo chunk 16×16 ô, chỉ chunk trong màn hình, mỗi khung hình vẽ thêm tối đa 4 chunk mới (không giật khi dịch chuyển). Zoom ≥ 1.5 dùng chunk độ phân giải 2×.
- Avatar, nhãn phòng, nhãn cánh ngoài màn hình không vẽ. Độ rộng chữ được cache.
- Vị trí người khác được cập nhật thẳng vào engine, không qua React state (không re-render 10 lần/giây).
- Minimap vẽ lại ~10 lần/giây.
- Danh sách dài (500 kênh, 1000 người, 120 phiên) dùng `content-visibility: auto` để trình duyệt bỏ qua phần ngoài màn hình.

## Thêm một kiểu bố cục phòng

1. Viết `LayoutDef` mới trong `src/game/layouts.ts` (dùng `Placer`: `desk`, `table`, `sofa`, `board`… đã kiểm tra va chạm và biên).
2. Thêm id vào `LayoutId` và `LAYOUTS`, thêm cùng id vào `realtime/layouts.mjs`.
3. `npm test` (test kiểm tra hai danh sách khớp và không quá 10).

## Đổi backend voice

`src/lib/realtime/voice.ts` có interface `VoiceBackend` và `createVoice()`. Mesh WebRTC là mặc định (tốt cho phòng ≤ 12 người). Để dùng SFU (LiveKit) cho stage đông người: viết class mới implement `VoiceBackend`, chọn nó trong `createVoice` theo `NEXT_PUBLIC_VOICE=livekit`. Giao diện không cần sửa.

## Kiểm thử

- `npm test`: biên dịch phần không phụ thuộc React sang `.test-build/` rồi chạy `node --test`: lịch sự kiện, dựng bản đồ 520 kênh (không phòng nào chồng nhau), bố cục, hub realtime qua WebSocket thật (AOI, chat theo kênh mở, quyền, giới hạn voice).
- `npm run loadtest [người] [giây]`: tải 1000 người.
- `npm run typecheck`, `npm run build`.
