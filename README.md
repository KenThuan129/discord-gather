# Discord Gather: văn phòng ảo pixel 2D theo cấu trúc Discord

Website Next.js mô phỏng văn phòng ảo kiểu Gather 2.0 (top-down, pixel art), nhưng **bố cục được sinh tự động từ server Discord**: mỗi category là một khu, mỗi kênh là một phòng, thành viên xuất hiện đúng phòng/kênh họ đang ở.

## Chạy thử

```bash
npm install
npm run dev          # Next.js + máy chủ realtime (chat, voice) trên cùng cổng
# mở http://localhost:3000 ở 2 cửa sổ trình duyệt để thử nhiều người
```

Bản production: `npm run build` rồi `npm start`.

## Chat và voice (realtime)

`server.mjs` chạy Next.js cùng một máy chủ WebSocket (`realtime/`) trên cùng cổng:

- Thấy người khác di chuyển trên bản đồ, biểu cảm.
- Bước vào phòng nào là mở chat của kênh đó (bảng bên phải, giống Discord). Bước vào phòng voice là tự kết nối thoại.
- Chat: trả lời, sửa (phím ↑), xoá, reaction, ghim, @mention, markdown, gửi ảnh, đang gõ, chưa đọc, tìm trong kênh.
- Voice: mic, deafen, camera, chia sẻ màn hình, viền xanh khi đang nói.
- Tin nhắn lưu ở `data/chat/`.

Mic và camera chỉ dùng được trên `localhost` hoặc `https`. Để người khác trong mạng LAN vào được voice, cần chạy sau HTTPS (ví dụ Caddy, ngrok, Cloudflare Tunnel).

Danh sách tính năng Discord đã làm và sắp làm: [ROADMAP.md](ROADMAP.md).

Không cần token: nếu chưa cấu hình Discord, app tự dùng dữ liệu mẫu (`src/lib/discord/mock.ts`).

## Kết nối server Discord thật

1. Vào https://discord.com/developers/applications → New Application → **Bot** → Reset Token, copy token.
2. Ở tab **Bot**, bật **Server Members Intent** và **Presence Intent** (để biết ai online). Không bật vẫn chạy được, chỉ thiếu trạng thái online.
3. Mời bot vào server (OAuth2 → URL Generator → scope `bot`, quyền `View Channels`).
4. Bật Developer Mode trong Discord, chuột phải server → Copy Server ID.
5. Tạo `.env.local`:

```env
DISCORD_BOT_TOKEN=...
DISCORD_GUILD_ID=...
DISCORD_CACHE_SECONDS=60
```

Token chỉ dùng ở server (`/api/discord`), không bao giờ gửi xuống trình duyệt.

## Discord được ánh xạ thế nào

| Discord | Trong văn phòng |
|---|---|
| Kênh không thuộc category | Khu **sảnh** trên cùng (tên server), nơi bạn xuất hiện |
| Category | Một khu có tường, tên category in hoa trên tường (`⌄ DỰ ÁN`) |
| Kênh text `#` | Khu làm việc mở: thảm màu, 2 dãy bàn |
| Kênh thông báo 📢 | Bảng tin + bục nói |
| Kênh forum 💬 | Thư viện: kệ sách, bàn đọc |
| Kênh voice 🔊 | Phòng họp kín có cửa, số ghế = giới hạn người của kênh |
| Kênh stage 🎙 | Hội trường: sân khấu + dãy ghế |
| Thành viên đang ở voice | Ngồi trong phòng họp tương ứng (mute/deafen/LIVE hiện trên tên) |
| Thành viên không ở voice | Ngồi ở bàn của kênh text đầu tiên họ xem được |
| Thành viên offline | Chỉ hiện trong danh sách "Ngoại tuyến" |

Thứ tự khu và phòng giữ đúng thứ tự trong Discord (trái → phải, trên → dưới). Kênh text đứng trước kênh voice trong cùng category, giống Discord.

Những điểm quen thuộc cho người dùng Discord:

- Sidebar giống danh sách kênh Discord: category gập/mở được, voice channel liệt kê người đang ở trong, bạn tự xuất hiện trong kênh voice khi bước vào phòng.
- Tab "Thành viên" nhóm theo role giống member list của Discord, màu tên theo màu role.
- **Ctrl K** mở quick switcher (gõ `#` để lọc kênh, `@` để tìm người), Enter để dịch chuyển tới.
- Với dữ liệu thật: nút ↗ "Mở trong Discord" cho từng kênh, "Hồ sơ Discord" cho từng người.

## Phiên bản Game Convention (lễ hội game)

Cùng cơ chế "Discord thành không gian", nhưng bày trí cho một sự kiện trưng bày, chơi thử và trao giải game. Mở tại **/convention**.

| Discord | Trong Game Convention |
|---|---|
| Kênh không thuộc category | **Cổng vào** (check-in) |
| Category | **Hall A, B, C…** có cờ phướn ở cửa |
| Kênh text | **Booth game**: phông nền màu riêng, màn hình lớn, 3 máy demo, máy arcade, hòm quà |
| Kênh thông báo | Quầy thông tin + bảng lịch |
| Kênh forum | Tường góp ý (giấy note) cho nhà phát triển |
| Kênh voice | **Phòng chơi thử** kín cửa, dãy máy PC, số máy = giới hạn người |
| Kênh stage | **Sân khấu trao giải**: thảm đỏ, cúp vàng, dãy ghế khán giả |
| Ô trống | Food court và quầy Merch |

Tab **Sự kiện** ở sidebar có lịch trình (bấm để đi tới phòng), các hạng mục giải và bảng bình chọn cập nhật mỗi 10 giây. Đứng trong một booth sẽ có nút **❤ Bình chọn** trên đầu màn hình. Mỗi trình duyệt được 1 phiếu cho mỗi hạng mục (bầu lại sẽ chuyển phiếu).

### Trang quản trị /admin

1. Đặt `ADMIN_KEY=...` trong `.env.local`, khởi động lại server.
2. Vào `/admin`, nhập mã, rồi:
   - chọn phiên bản cho trang chủ `/`: **Văn phòng ảo** hoặc **Game Convention**;
   - sửa tên, khẩu hiệu, ngày diễn ra, lịch trình (gắn mỗi mục với một kênh);
   - tạo hạng mục giải và chọn booth được đề cử (bỏ trống = mọi booth);
   - mở/đóng cổng bình chọn, xem kết quả, xoá phiếu.
3. `/office` và `/convention` luôn mở trực tiếp được, bất kể trang chủ đang để chế độ nào.

Cấu hình và phiếu bầu được lưu ở `data/event.json` và `data/votes.json` (máy chạy `npm start`). Nếu đưa lên hosting serverless (Vercel…) thì ổ đĩa chỉ đọc, cần thay `src/lib/event/store.ts` bằng database/KV.

### Vai trò và quyền (ADMIN / MOD / USER)

Bấm nút 🏷 trên thanh công cụ.

- **Nhận ADMIN:** nhập `ADMIN_KEY` (cùng mã với trang /admin). Người đầu tiên thành **Owner**, người sau thành **Admin**.
- **Thành viên** (MOD/ADMIN): bấm vào một người để bật/tắt role. Không ai tác động được lên người có role ngang hoặc cao hơn mình.
- **Kênh** (Moderator trở lên): chế độ chậm, khoá kênh. ADMIN chỉnh thêm chỉ đọc, chỉ STAFF và role tối thiểu.
- **Role tự chọn:** ai cũng tự gắn Unity / Godot / Unreal / Lập trình / Art / Audio / Jam.

Mặc định: kênh thông báo và nội quy là chỉ đọc; category tên có "STAFF"/"MOD" chỉ đội STAFF thấy (ẩn luôn khỏi bản đồ); #tuyển-dụng cần Verified Dev. Người mới là **New Member** trong `NEW_MEMBER_MINUTES` phút (mặc định 10) rồi tự lên **Member**. Role lưu ở `data/members.json`, cài đặt kênh ở `data/channel-rules.json`. Mọi quyền đều kiểm tra ở máy chủ (`realtime/roles.mjs`), giao diện chỉ hiển thị theo.

## Điều khiển

- WASD / phím mũi tên: đi lại. Bấm chuột lên bản đồ: tự tìm đường đi tới.
- Bấm vào một người: xem thẻ hồ sơ, nút "Đi tới".
- Phím 1–6 hoặc nút 🙂: biểu cảm trên đầu nhân vật.
- Ctrl + lăn chuột hoặc nút +/−: phóng to/thu nhỏ. Bấm minimap để dịch chuyển.
- Điện thoại/tablet: chạm để đi tới, chụm hai ngón để zoom, nút ☰ góc trái mở danh sách kênh.
- Ctrl K hoặc nút #: tìm kênh/người và dịch chuyển tới.

## JSON

`GET /api/discord` trả về snapshot JSON (`src/lib/discord/types.ts` → `DiscordSnapshot`). Tham số:

- `?refresh=1`: bỏ qua cache
- `?source=mock`: ép dùng dữ liệu mẫu
- `?download=1`: tải về dạng file

Nút `{ } JSON` trong app cho phép tải JSON hiện tại, hoặc dán/tải lên JSON khác để dựng lại bản đồ ngay (không cần bot). Script `npm run export:discord` lưu snapshot ra `discord-snapshot.json`.

Cách đọc dữ liệu thật (`src/lib/discord/fetchGuild.ts`):

- REST API v10: thông tin server, role, kênh, danh sách thành viên.
- Một kết nối Gateway ngắn để lấy **voice state** và **presence** (REST không liệt kê được), sau đó đóng kết nối. Kết quả được cache `DISCORD_CACHE_SECONDS` giây.
- Quyền xem kênh text được tính từ role + permission overwrite (giống cách Discord tính).

## Cấu trúc mã

```
server.mjs                   Next.js + WebSocket realtime trên cùng một cổng
realtime/                    hub realtime (chat, vị trí, voice signaling), role và quyền
src/
  app/api/                   API Discord (hoặc mock) và sự kiện
  app/admin/                 trang quản trị sự kiện (lịch, giải thưởng, nhập CSV)
  lib/discord/               kiểu JSON, mock, đọc Discord, tính quyền
  lib/event/                 cấu hình sự kiện, lịch (schedule.ts), phiếu bầu
  lib/realtime/              client WebSocket, kiểu tin nhắn, voice (VoiceBackend)
  game/world.ts              Discord JSON -> bản đồ ô (cánh, phòng, chỗ ngồi)
  game/layouts.ts            các kiểu bố cục phòng (tối đa 10)
  game/render.ts             vẽ bản đồ theo chunk + sprite
  game/engine.ts             vòng lặp canvas: camera, di chuyển, tìm đường, nhân vật, nhãn, minimap
  components/                giao diện React
tests/                       npm test
docs/ARCHITECTURE.md         kiến trúc, giao thức, giới hạn, cách mở rộng
```

## Kiểm thử

```bash
npm test            # lịch sự kiện, bản đồ 520 kênh, bố cục, hub realtime
npm run loadtest    # 1000 người giả lập (mặc định 40 giây)
npm run build
```

## Bản demo trên GitHub Pages

Mỗi lần push lên `main`, workflow `.github/workflows/pages.yml` chạy test rồi build bản tĩnh (`NEXT_PUBLIC_STATIC=1`): bản đồ, lịch sự kiện, bố cục phòng với dữ liệu mẫu. GitHub Pages không chạy được server nên bản demo không có chat, voice, role và trang /admin. Bật một lần: repo > Settings > Pages > Source: **GitHub Actions**.

Ô sàn của Imersa Studios không được đưa lên repo (giấy phép không cho phát tán lại file); khi thiếu, bản đồ tự dùng sàn vẽ bằng code. Bản chạy trên máy vẫn dùng sàn Imersa nếu file có trong `public/assets/office/`.

## Quy mô

Đã thử với 1000 người online và 520 kênh: bản đồ dựng ~20 ms, vẽ 60 fps, hub dùng ~50% một nhân CPU. Chi tiết ở `docs/ARCHITECTURE.md`. Phòng voice dùng mesh WebRTC, tối đa 12 người mỗi phòng; stage đông người cần SFU (xem ROADMAP).

## Asset

- Nhân vật và vật phẩm nhỏ: Kenney (CC0).
- Nội thất văn phòng: gói "Office Furniture Pixel Art" và "Pixel Life - Desk Essentials".
- Sàn gỗ, thảm, sàn vinyl: **Office Pixel Art by Imersa Studios** (https://imersastudios.itch.io/office-pixel-art). Giấy phép bắt buộc ghi công, và chỉ được dùng bên trong dự án, không phát tán lại riêng asset.

Chi tiết ở `public/assets/office/CREDITS.txt`.
