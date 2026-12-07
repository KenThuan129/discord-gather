# Discord Gather: tính năng so với Discord

Ký hiệu: ✅ đã có · 🟡 có một phần · ⬜ chưa làm (đã lên kế hoạch)

## Giai đoạn 1 (đã làm): chat + voice cốt lõi

| Nhóm | Tính năng | Trạng thái | Ghi chú |
|---|---|---|---|
| Không gian | Category → khu, kênh → phòng, theo đúng thứ tự Discord | ✅ | cả bản Văn phòng và Game Convention |
| Không gian | Nhiều người online cùng lúc, thấy nhau di chuyển | ✅ | WebSocket, ~10 cập nhật/giây |
| Không gian | Biểu cảm bay trên đầu, mọi người cùng thấy | ✅ | |
| Chat | Gửi tin nhắn theo kênh, lưu lại lịch sử | ✅ | lưu file `data/chat/*.json` |
| Chat | Tải tin cũ hơn (phân trang 50 tin) | ✅ | |
| Chat | Trả lời (reply) có trích dẫn | ✅ | |
| Chat | Sửa tin của mình (kể cả phím ↑ như Discord), xoá tin của mình | ✅ | |
| Chat | Reaction emoji, bấm lại để bỏ | ✅ | |
| Chat | Ghim tin nhắn, xem danh sách tin đã ghim | ✅ | Helper trở lên mới ghim được |
| Chat | Markdown: **đậm**, *nghiêng*, __gạch chân__, ~~gạch ngang~~, `code`, khối code, ‖spoiler‖, > trích dẫn, tiêu đề, danh sách, link | ✅ | |
| Chat | @mention có gợi ý, @everyone/@here, tin nhắc tới bạn được tô vàng | ✅ | |
| Chat | "X đang gõ…" | ✅ | |
| Chat | Kênh chưa đọc (in đậm + chấm trắng) | ✅ | lưu theo trình duyệt |
| Chat | Gửi ảnh (chọn file, kéo thả, dán Ctrl+V), tối đa 4 ảnh × 1.5 MB | ✅ | |
| Chat | Tìm kiếm trong kênh | 🟡 | tìm trong tin đã tải |
| Chat | Giới hạn 2000 ký tự, chống spam (6 tin / 4 giây) | ✅ | |
| Voice | Bước vào phòng voice là tự kết nối thoại, bước ra là rời | ✅ | WebRTC trực tiếp giữa các máy |
| Voice | Tắt mic, tắt âm thanh (deafen) | ✅ | hiện 🔇/🎧 trên tên |
| Voice | Viền xanh khi đang nói (trên bản đồ, sidebar, ô video) | ✅ | |
| Voice | Camera | ✅ | |
| Voice | Chia sẻ màn hình | ✅ | |
| Voice | Danh sách người trong kênh voice ở sidebar | ✅ | người thật + dữ liệu Discord |
| Voice | Chat trong kênh voice (text-in-voice) | ✅ | |
| Discord | Đọc server thật (kênh, thành viên, ai đang ở voice) bằng bot | ✅ | từ phiên bản trước |

## Giai đoạn 2: tài khoản, quyền, quản trị

| Tính năng | Trạng thái | Cách làm dự kiến |
|---|---|---|
| Đăng nhập bằng tài khoản Discord (OAuth2) | ⬜ | nhận đúng tên, avatar, role thật |
| 3 bậc ADMIN / MOD / USER, 10 role xếp hạng + 7 role tự chọn (theo mẫu Brackeys) | ✅ | `realtime/roles.mjs`, kiểm tra ở máy chủ |
| Nhận ADMIN bằng ADMIN_KEY (người đầu là Owner) | ✅ | nút 🏷 trên thanh công cụ |
| Cấp / gỡ role trong app, chặn tác động lên người ngang hoặc cao hơn | ✅ | tab Thành viên |
| New Member tự lên Member sau `NEW_MEMBER_MINUTES` (mặc định 10 phút) | ✅ | New Member chưa gửi ảnh, link, camera |
| Màu tên theo role, huy hiệu 👑/🛡, danh sách người online chia theo bậc | ✅ | |
| Quyền theo kênh: chỉ đọc (thông báo, nội quy), chỉ STAFF (ẩn hẳn khỏi bản đồ), role tối thiểu (#tuyển-dụng) | ✅ | khu STAFF ẩn với USER |
| Slowmode và khoá kênh do MOD bật | ✅ | tab Kênh |
| Xoá tin người khác (Moderator trở lên), @everyone chỉ Senior Mod / Admin | ✅ | |
| Lấy role thật từ Discord thay cho role trong app | ⬜ | chờ chốt: role từ Discord hay quản lý trên web |
| Kiểm duyệt: timeout, kick, ban, cảnh cáo | ⬜ | giai đoạn 3 |
| Nhật ký kiểm duyệt (audit log) | ⬜ | |
| AutoMod: lọc từ khoá, chặn link | ⬜ | |
| Nội quy và màn hình chào khi vào server | ⬜ | |

## Giai đoạn 3: các kiểu kênh và nội dung

| Tính năng | Trạng thái |
|---|---|
| Thread (luồng) trong kênh text | ⬜ |
| Kênh forum: bài viết, tag, sắp xếp | ⬜ |
| Kênh thông báo: theo dõi, đăng chéo | ⬜ |
| Stage: người nói / khán giả, giơ tay xin nói | ⬜ |
| Tin nhắn riêng (DM) và nhóm DM | ⬜ |
| Bình chọn (poll) trong chat | ⬜ |
| Sự kiện của server (Scheduled Events) | 🟡 có lịch trình ở bản Game Convention |
| Emoji / sticker riêng của server | ⬜ |
| File đính kèm không phải ảnh, xem trước link | ⬜ |
| Tìm kiếm toàn server, lọc theo người / ngày / có ảnh | ⬜ |
| Thông báo trình duyệt khi được nhắc tên | ⬜ |
| Soundboard, khử ồn, push-to-talk, chọn micro/loa | ⬜ |
| Trạng thái cá nhân (online, vắng mặt, không làm phiền, custom status) | ⬜ |

## Giai đoạn 4: đồng bộ hai chiều với Discord

| Tính năng | Trạng thái |
|---|---|
| Tin nhắn gửi trong web hiện trên Discord và ngược lại (bot + webhook) | ⬜ |
| Cập nhật ai vào/ra voice trên Discord theo thời gian thực (bot online liên tục) | ⬜ |
| Đồng bộ reaction, ghim, sửa, xoá | ⬜ |

## Hạ tầng cho server lớn

Hiện voice nối trực tiếp giữa các máy (mesh), hợp với phòng khoảng 8 người. Server lớn (hàng trăm người cùng một phòng, stage đông người) cần:

- **SFU** (LiveKit hoặc mediasoup) thay cho mesh.
- **TURN server** cho người ở sau mạng công ty/4G (đặt `NEXT_PUBLIC_TURN_URL`, `NEXT_PUBLIC_TURN_USER`, `NEXT_PUBLIC_TURN_PASS`).
- **Database** (PostgreSQL) thay cho file JSON. **Redis** để chạy nhiều máy chủ realtime cùng lúc.
- **Lưu file** (S3 / R2) cho ảnh và file đính kèm thay vì nhúng vào tin nhắn.
- **HTTPS**: trình duyệt chỉ cho dùng mic/camera trên https hoặc localhost.
