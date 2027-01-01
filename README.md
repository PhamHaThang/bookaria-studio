# Bookaria Studio

Ứng dụng web biên soạn sách tương tác 3D/AR, quản lý tài nguyên, thiết lập luồng tương tác và xuất bản sách của hệ thống Bookaria.

## Yêu cầu

- Node.js `>= 22.13.0`
- pnpm `10.34.6` (đồng bộ theo `packageManager` trong `package.json`)
- `bookaria-backend` đang chạy ở cổng `4000`
- `bookaria-viewer` đang chạy ở `https://viewer.localhost:5174` khi dùng tính năng xem trước nhúng

## Cài đặt và chạy cục bộ

```powershell
pnpm install --frozen-lockfile
Copy-Item .env.example .env
pnpm dev
```

Chỉ sao chép `.env.example` khi chưa có `.env`. Mặc định Studio chạy tại `http://localhost:5173`. Lệnh `pnpm dev` và `pnpm build` tự động chạy `scripts/sync-pdf-assets.mjs` để chuẩn bị tài nguyên cho PDF.js.

## Biến môi trường

Các biến trong `.env.example`:

| Biến | Mặc định | Mục đích |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Trống | URL API khi build triển khai; để trống khi dev để đi qua Vite proxy `/api` |
| `VITE_GOOGLE_CLIENT_ID` | Trống | Client ID cho đăng nhập Google OAuth (nếu bật) |
| `VITE_API_PROXY_TARGET` | `http://localhost:4000` | Địa chỉ backend cho Vite dev proxy |
| `VITE_VIEWER_ORIGIN` | `https://viewer.localhost:5174` | Origin của Bookaria Viewer dùng cho xem trước và tạo liên kết đọc/QR |
| `VITE_AI_ASSISTANT_ENABLED` | `true` | Trợ lý Boki trong trang thiết kế và tương tác |
| `VITE_AI_MODEL_3D_ENABLED` | `true` | Tạo mô hình 3D từ ảnh |
| `VITE_AI_NARRATION_ENABLED` | `true` | Tạo giọng đọc từ văn bản |

Đặt riêng từng biến thành `false` để Studio hiển thị trạng thái bảo trì. Ví dụ, `VITE_AI_NARRATION_ENABLED=false` vẫn cho phép tải tệp âm thanh lên từ máy. Giá trị `False`, `0`, `off` và `no` cũng tắt dịch vụ. Để trống hoặc bỏ biến sẽ bật dịch vụ. Khởi động lại Vite khi phát triển hoặc build và triển khai lại Studio trên production. Các cờ này chỉ điều khiển giao diện.

Không lưu khóa bí mật trong các biến `VITE_*` vì giá trị được nhúng vào bundle trình duyệt khi build.

## Chức năng chính

- Quản lý sách, nhập trang từ tệp PDF hoặc ảnh, cấu hình khổ trang và xuất bản liên kết đọc/PDF kèm mã QR.
- Biên soạn cảnh 3D trên từng trang: đặt mô hình GLB, văn bản 2D/3D/hội thoại, ảnh, video, âm thanh và hotspot.
- Thiết kế luồng tương tác trực quan bằng node-graph (`@xyflow/react`), biến trạng thái và chạy thử trực tiếp.
- Trợ lý AI Boki hỗ trợ biên soạn cảnh và luồng tương tác từ mô tả tiếng Việt (có chế độ AI Debug dành riêng cho `ADMIN`).
- Kho tài nguyên cá nhân và dùng chung: tải lên/tối ưu mô hình 3D, tạo mô hình 3D từ ảnh, tạo giọng đọc tiếng Việt (ZeroTTS) và nhập từ Sketchfab.
- Kiểm tra và đánh giá khả năng nhận diện ảnh AR cho từng trang, cùng khu vực quản trị hệ thống (`ADMIN`).

## Kiểm tra và build

```powershell
pnpm check
pnpm test
pnpm build
```

- `pnpm check`: chạy Biome (`biome check .`) và kiểm tra kiểu TypeScript (`tsc -b`).
- `pnpm test`: chạy unit test trong `tests/`.
- `pnpm build`: đồng bộ tài nguyên PDF.js, kiểm tra TypeScript và tạo bundle production trong `dist/`.
- Kiểm thử giao diện Playwright: `pnpm test:interaction-ui` và `pnpm test:online`.

## Đồng bộ hợp đồng và preview runtime

Không chỉnh tay các tệp đồng bộ từ backend hoặc Viewer:

```powershell
pnpm contract:sync     # Đồng bộ schema hợp đồng từ bookaria-backend
pnpm contract:check    # So sánh schema với bookaria-backend
pnpm contract:verify   # Kiểm tra snapshot và phiên bản Zod cục bộ
pnpm preview:sync      # Đồng bộ preview runtime từ bookaria-viewer
pnpm preview:check     # Kiểm tra preview runtime khớp với bookaria-viewer
```

## Cấu trúc mã nguồn

Ứng dụng sử dụng React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Query, Zustand, Three.js (`0.161.0`), `@xyflow/react` và `pdfjs-dist`.

```text
src/
├─ app/           Khởi tạo ứng dụng, router, provider và layout
├─ assets/        Tài nguyên tĩnh đóng gói trong bundle
├─ components/    Thành phần giao diện dùng chung ở tầng ứng dụng
├─ features/      Nghiệp vụ theo miền (admin, assets, auth, book-draft, books,
│                 discovery, editor, help, home, notifications, pages, preview,
│                 profile, publication, scene, stats, style-guide)
├─ hooks/         React hook dùng chung
├─ pages/         Các trang tuyến đường chính
└─ shared/        API client, schema hợp đồng, cấu hình và UI primitives
```

## Quy ước

- Định dạng và lint do Biome quản lý (`biome.json`), thụt lề 4 khoảng trắng.
- Luôn chạy `pnpm check` và `pnpm test` trước khi commit.
- Không commit `.env`, `node_modules/` hoặc `dist/`.
