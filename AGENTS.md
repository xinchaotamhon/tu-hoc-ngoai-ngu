# HƯỚNG DẪN KỸ THUẬT CHO ĐỒNG CHÍ AI (AGENTS.md)

Tài liệu ngắn gọn cho các phiên làm việc tại kho mã nguồn **Tự học Ngoại ngữ · Word Atlas** (`xinchaotamhon/word-atlas_VietNam`, nhánh `main`, GitHub Pages `https://xinchaotamhon.github.io/word-atlas_VietNam/`). Lịch sử chi tiết các phiên bản cũ (`v=12..v=15`) được lưu riêng trong kho ghi chú nội bộ (không nhúng vào tệp này để tránh làm nặng ngữ cảnh).

## 1. Bản chất sản phẩm & nguyên tắc bất biến

- **Mục tiêu:** Học 7.298 từ vựng IELTS & câu ví dụ Hàng ngày/IELTS qua tranh minh họa, phát âm UK/US, luyện gõ trực tiếp trên thẻ, mục tiêu ngày theo số từ/thời gian, và FSRS Spaced Repetition — chạy hoàn toàn trên trình duyệt (local-first, offline, không API key chia sẻ).
- **Nhận nhớ trước, lộ sau (Active Recall):**
  - Mặc định ẩn từ/nghĩa; bấm con mắt hé lộ đúng **1.000 ms** kèm phát âm UK; bấm loa chỉ hé phiên âm IPA mà không lộ chính tả.
  - **Luyện gõ không được in đáp án trước khi gõ xong:** `promptCells(target, typed, revealed)` (`src/lib/typing.ts`) chỉ hiện chữ đúng khi gõ đúng, in chữ người học vừa gõ (màu đỏ) khi sai, che `·` phần chưa gõ; sau khi gõ đúng toàn bộ (`isSuccess`) sẽ hiển thị luôn từ/câu hoàn chỉnh tại chỗ (không chèn dòng thừa `Đúng N ký tự.` / `Xem từ` / `Xem câu`).
  - Giữ trạng thái che hình (`Settings.hideArt`) độc lập với che chữ.
- **Bẫy layout:** mọi `Sheet` phải render qua `createPortal(..., document.body)` vì `transform` của `.page` phá `position: fixed`. Khi kiểm thử, so `getBoundingClientRect()` với `innerHeight` / đáy thẻ (không tin `isVisible()` đơn thuần).
- **Đồng bộ & phiên bản:** Không dùng quy tắc cache-busting `?v=N` cũ làm nguồn chuẩn; kiểm tra phát hành qua `version.json` (`buildId`) và tài nguyên hash trong `dist/assets/`.
- **Xưng hô:** Tôn trọng ngang hàng với đồng chí phụ trách; giao diện người học ngắn gọn, tiếng Việt tự nhiên, không phô trương thuật ngữ nội bộ.

## 2. Quy tắc vàng tương thích WebKit / Safari iOS

1. **Cấm** regex negative lookbehind `(?<!...)` (gây `SyntaxError` trên iOS < 16.4).
2. **Cấm** đăng ký Service Worker tự `location.reload()` trên `controllerchange` (gây vòng lặp reload vô tận trên Safari iOS).
3. Mọi lệnh phát âm thanh phải xuất phát từ cử chỉ tương tác người dùng (`click` / `touchend`).

## 3. Kiểm thử & phát hành

```bash
# 1. Kiểm kiểu TypeScript
pnpm exec tsc --noEmit
# 2. Chạy unit test + kiểm cấu trúc kho từ
pnpm test
# (hoặc: node --import tsx --test src/**/*.test.ts && node scripts/check-atlas.mjs)
# 3. Đóng gói đúng base GitHub Pages trước khi đẩy
ATLAS_BASE='/word-atlas_VietNam/' node node_modules/vite/bin/vite.js build --outDir dist-pages
# Xóa dist-pages/ trước git add (tránh đẩy >700 MB vào repo!)
```

- Khi chỉ sửa `src/` mà `public/` không đổi, xóa `dist/assets` và build nhanh với `{ build: { copyPublicDir: false, emptyOutDir: false } }` (~4s thay vì ~6 phút chép lại `public/`).
- Kiểm tra giao diện tự động sau khi build: `node scripts/ui-check.mjs --serve` (chọn `.onboard .btn-xl` trước khi click thẻ).
- **Giới hạn GitHub Pages:** kho nguồn và trang phát hành đã gần ngưỡng 1 GB (~700+ MB ảnh & audio) — không chồng thêm tệp media/model lớn vào `public/`.
