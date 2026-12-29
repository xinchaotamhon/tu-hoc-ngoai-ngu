# Tự học Ngoại ngữ

**Ứng dụng tự học từ vựng tiếng Anh & giao tiếp offline — 7.298 từ, 17 mẫu ngữ pháp, 156 động từ bất quy tắc V1–V2–V3, lịch ôn lặp lại ngắt quãng ngay trên trình duyệt.**

Trải nghiệm trực tuyến: https://xinchaotamhon.github.io/tu-hoc-ngoai-ngu/

[![Mã nguồn: MIT](https://img.shields.io/badge/Code-MIT-17283B?style=flat-square)](LICENSE)
[![Dữ liệu: CC BY 4.0](https://img.shields.io/badge/Dataset-CC_BY_4.0-AD5038?style=flat-square)](CONTENT_LICENSE.md)
[![Kho từ vựng gốc: designfuchen/word-atlas](https://img.shields.io/badge/Dataset_Origin-word--atlas-17283B?style=flat-square&logo=github)](https://github.com/designfuchen/word-atlas)

---

## Giới thiệu & nguồn gốc dữ liệu

**Tự học Ngoại ngữ** được phát triển độc lập để phục vụ việc tự học hằng ngày không cần tài khoản, không máy chủ theo dõi và không nhúng API key chia sẻ. Mã nguồn và giao diện được cấp phép **MIT** ([LICENSE](LICENSE)); bộ dữ liệu 7.298 mục từ, bản ghi âm và tranh minh họa nền hiện sử dụng từ kho mở `designfuchen/word-atlas` theo giấy phép **CC BY 4.0** ([CONTENT_LICENSE.md](CONTENT_LICENSE.md)) — được Việt hóa đầy đủ và ghi công rõ ràng.

---

## 2 tab chính & tính năng thực tế

### 1. Tab `Tiến độ` (`#/`)
- Theo dõi số từ đã học hôm nay, chuỗi ngày liên tục, biểu đồ 7 ngày và lịch ôn đến hạn.
- Hiển thị lời dạy và 13 câu trích về tinh thần tự học từ *Hồ Chí Minh Toàn tập* cùng lời kể về phương pháp *"một ngày 10 chữ"*.
- Mục **Cài đặt học tập · Sao lưu & Đồng bộ** gộp gọn ngay cuối trang: chọn giọng Anh/Mỹ (`UK`/`US`), số từ mục tiêu/ngày, giao diện Sáng/Tối, xuất/nhập tệp sao lưu JSON và đồng bộ cục bộ giữa 2 thiết bị.

### 2. Tab `Học và làm` (`#/atlas`)
- **5 chế độ học:** `Từ vựng (7.298)` · `Câu Hàng ngày (7.298)` · `Ngữ cảnh IELTS (7.298)` · `17 Mẫu Ngữ pháp` · `Bất quy tắc V1–V2–V3 (156 động từ)`.
- **4 cách gợi nhớ chủ động (Active Recall):** `Mặc định` · `Nhìn hình để nhớ` · `Nghe để nhớ` · `Nhìn nghĩa để nhớ`.
- **Ôn tập nhanh dạng dây chuyền (`3s / 5s / 7s`):** chọn thời gian suy nghĩ trước khi gõ; vừa gõ ký tự đầu tiên đồng hồ tự dừng để bạn gõ hết từ/câu; nếu hết giờ chưa kịp nhớ, thẻ tự đẩy xuống cuối dây chuyền (không phạt lùi mốc) và thẻ mới trôi lên.
- **Luyện gõ không lộ đáp án ngay trên thẻ:** gõ sai ký tự nào sẽ báo rõ chữ bạn vừa gõ và reset về đầu; gõ đúng hiện Nghĩa + IPA, tùy chọn **Từ loại 1/3**, **Ngữ pháp 1/3** (bắt buộc khi ôn lại thẻ Câu Hàng ngày), và gõ tuần tự **V1 → V2 → V3** với động từ bất quy tắc (phát âm riêng từng dạng V1/V2/V3).
- **Âm thanh đúng chế độ:** ở chế độ **Từ vựng**, loa luôn phát âm thanh của chính từ đó (`audio/uk|us/<id>.mp3`); ở chế độ **Câu Hàng ngày** (`7.298` file `audio/ex/`) và **Ngữ cảnh IELTS** (`1.011` file `audio/ex2/`, `6.287` câu dự phòng giọng thiết bị), loa phát âm thanh câu.
- **Lịch nhớ riêng từng thẻ (`6 giờ → 1 → 2 → 4 → 7 → 15 → 30 ngày`)** kết hợp **FSRS**, kéo vạch `0..7` để chỉnh trực tiếp, cùng bộ lọc CEFR lũy tiến, chủ đề, từ loại chính và ngữ pháp.
- **Âm nền tập trung:** chọn 7 âm thanh môi trường hoặc tự thêm nhạc từ máy (`IndexedDB`) / URL trực tiếp, tự giảm nhỏ âm lượng khi phát từ vựng.
- **Mốc thưởng 10 từ mới/ngày:** hiển thị câu nói về phương pháp tự học *"một ngày 10 chữ"* kèm tiếng chuông nhẹ (tôn trọng công tắc tắt âm).

---

## Tương thích & riêng tư

- **100% local-first / offline:** tiến độ lưu trong `localStorage` và `IndexedDB` ngay trên trình duyệt.
- **Tương thích WebKit / iOS Safari:** không dùng regex negative lookbehind `(?<!...)`, không tự reload Service Worker qua `controllerchange`, âm thanh chỉ phát từ cử chỉ người dùng.
- **Lưu ý dữ liệu:** chỉ dùng cho mục đích học tập; không có tài khoản bắt buộc và không thu thập telemetry.

---

## Cài đặt & phát triển

Yêu cầu: **Node.js >= 20**.

```bash
git clone https://github.com/xinchaotamhon/tu-hoc-ngoai-ngu.git
cd tu-hoc-ngoai-ngu
npm install   # hoặc: pnpm install
npm run dev   # mở http://localhost:5188
```

Trên Windows có thể nhấp đúp `run.cmd`.

### Kiểm tra chất lượng

```bash
# Kiểm tra kiểu TypeScript
npx tsc --noEmit

# Chạy toàn bộ unit test
node --import tsx --test "src/**/*.test.ts"

# Kiểm tra cấu trúc kho từ điển
node scripts/check-atlas.mjs

# Kiểm tra tính nhất quán tài liệu (chặn nội dung lỗi thời)
node scripts/check-docs.mjs

# Kiểm thử trình duyệt thật trên bản build dist/
npm run build
node scripts/ui-check.mjs --serve
```

Quy ước gửi link kiểm tra trên điện thoại: luôn dùng số nguyên tăng dần (`?v=22`, `?v=23`, ...) để xóa cache cũ. Chi tiết kỹ thuật xem tại [AGENTS.md](AGENTS.md).
