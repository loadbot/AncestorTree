---
project: AncestorTree
path: docs/04-build/UPGRADE-SECURITY-FEATURES-GUIDE.md
type: deployment-guide
version: 1.0.0
updated: 2026-12-29
owner: AncestorTree Team
status: approved
---

# Hướng dẫn triển khai nâng cấp Bảo mật & Tính năng

Tài liệu này hướng dẫn các bước áp dụng migration Supabase, chuyển tài liệu cũ sang bucket riêng tư và cấu hình Google OAuth / Magic Link sau khi merge bản nâng cấp bảo mật & tính năng.

## 1. Sao lưu & Chạy Migration trên Supabase

> **Quan trọng:** Sao lưu database trong Supabase Dashboard trước khi chạy migration. Nên áp migration và deploy frontend trong cùng một đợt bảo trì ngắn.

Mở **Supabase Dashboard → SQL Editor** (role `postgres`), lần lượt chạy toàn bộ nội dung từng file (nên bọc trong `BEGIN; ... COMMIT;`):

1. `frontend/supabase/migrations/20261229000021_security_enforcement.sql`
   - Tạo helper `SECURITY DEFINER`: `has_secure_session()`, `is_active_admin()`, `is_active_admin_or_editor()`, `is_verified_member()`, `is_global_editor()`, `can_edit_person()`, `can_verify_profile()`.
   - Gắn 2 policy `RESTRICTIVE` (`secure_session_required` và `verified_member_required`) trên toàn bộ 18 bảng dữ liệu domain (bắt buộc đã xác minh, không bị đình chỉ và đã hoàn tất MFA `aal2` nếu tài khoản có bật TOTP).
   - Vá lỗ hổng leo thang quyền trên `profiles`: xóa policy `Service role can insert profiles` (`TO public WITH CHECK (true)`), xóa policy trùng lặp và policy lỗi self-join `Sub-admins verify members`, thu hồi `INSERT` từ `anon`/`authenticated`, và gắn trigger `guard_profile_privileged_columns()` chặn user tự đổi `role`, `is_verified`, `is_suspended`, `edit_root_person_id`, `linked_person`, `user_id`, `email`.
   - Dọn sạch các policy trùng lặp/rộng trên `people`, `families`, `children`, `clan_documents` (vá rò rỉ tài liệu `privacy_level = 2`), `contributions`, `events`, `media`, `cau_duong_*`, `achievements`, `fund_transactions`, `scholarships`, `clan_articles` và `clan_settings`.
   - Khóa an toàn 2 bảng quản trị riêng của DB hiện tại (có kiểm tra `to_regclass(...) IS NOT NULL` để tương thích cả DB mới): `user_deletion_queue` và `user_deletion_audit` (chỉ `admin`/`service_role`). Bảng `keep_alive_logs` và policy `"Allow public inserts"` được **giữ nguyên** để không ảnh hưởng ping giữ Supabase hoạt động.
   - Siết quyền editor theo nhánh (`edit_root_person_id`) trên `people`, `families`, `children` và thêm RPC nguyên tử `create_person_in_family()`.
   - Tự động thu hồi `auth.sessions` và `auth.refresh_tokens` khi `is_suspended` chuyển sang `true`.
   - Tạo bucket riêng tư `documents` (giới hạn 50MB, allowlist MIME) và ràng buộc `private_document_locator` (`NOT VALID` để không hỏng dòng dữ liệu cũ khi chờ migrate).
   - Thu hồi quyền `INSERT` trực tiếp vào `member_registrations` từ `anon`/`authenticated`.
   - Tạo bảng `api_rate_limits` và hàm `consume_api_limit()` (`service_role` only).
2. `frontend/supabase/migrations/20261229000022_google_login.sql`
   - Thêm phương thức `"google"` vào `clan_settings.login_config->'methods'`, giữ nguyên email/mật khẩu và email OTP.
3. `frontend/supabase/migrations/20261229000023_search_people_unaccent.sql`
   - Kích hoạt extension `unaccent` và tạo hàm `search_people_advanced(search_term, ignore_acc)` (`SECURITY INVOKER`, tôn trọng RLS, xử lý `đ`/`Đ`).

## 2. Di chuyển tài liệu cũ sang bucket private `documents`

Migration 21 tạo bucket `documents` riêng tư nhưng **không tự di chuyển file đã upload trước đó** trong bucket `media`.

Từ thư mục `frontend/`, chạy trên máy quản trị có sẵn biến môi trường `NEXT_PUBLIC_SUPABASE_URL` và `SUPABASE_SERVICE_ROLE_KEY` (không dán key vào Git hay chat):

```bash
# Bước 1: Kiểm kê (không thay đổi dữ liệu)
node scripts/migrate-private-documents.mjs

# Bước 2: Sau khi rà soát READY/SKIP, thực hiện sao chép + kiểm tra SHA-256 + cập nhật metadata + xóa bản public
node scripts/migrate-private-documents.mjs --apply
```

Lưu ý:
- Các tài liệu legacy chưa migrate sẽ tạm thời trả về HTTP `409` khi truy cập qua `/api/documents/[id]/file`.
- Bản sao lưu `.zip` cũ chứa URL công khai trong `clan_documents` sẽ bị `/api/backup/restore` từ chối trước khi xóa dữ liệu; hãy tạo bản sao lưu mới sau khi hoàn tất di chuyển.

## 3. Cấu hình Google OAuth & Magic Link (`/auth/confirm`)

### Google Login (`signInWithIdToken` — hiển thị trực tiếp tên miền của bạn)
1. Trong **Google Cloud Console → Auth Platform / Credentials**, tạo OAuth Client loại **Web application**.
2. **Authorized JavaScript origins:** thêm domain site của bạn (ví dụ `https://giapha.la.id.vn`).
3. **Authorized redirect URIs:** giữ `https://<project-ref>.supabase.co/auth/v1/callback` (cho fallback OAuth nếu trình duyệt chặn script GIS).
4. Trong **Supabase Dashboard → Authentication → Sign In / Providers → Google**: bật provider, nhập Client ID và Client Secret khớp với OAuth Client. **Giữ tắt (OFF)** mục *Skip nonce checks* vì code đã xác thực nonce SHA-256.
5. Trong **Vercel → Project Settings → Environment Variables**: thêm biến `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (giá trị là Web Client ID công khai, **không** dùng Client Secret), sau đó redeploy. Khi đặt biến này, popup Google sẽ hiển thị trực tiếp domain của bạn ngay trên gói Supabase Free.
6. Trong **Supabase Dashboard → Authentication → URL Configuration**:
   - **Site URL:** đặt thành `<your-origin>` (ví dụ `https://giapha.la.id.vn`).
   - Thêm `<your-origin>/auth/callback`, `<your-origin>/auth/confirm` và `<your-origin>/auth/**` vào **Redirect URLs**.
   - Giữ lại `<your-origin>/reset-password` nếu cần tương thích link cũ.

Tài khoản Google mới vẫn mặc định là `viewer` chưa xác minh (`is_verified = false`) và cần quản trị viên duyệt.

### Email Templates (tùy chọn cho Magic Link / Reset Password đa thiết bị)
Để link email hoạt động xuyên thiết bị/trình duyệt thông qua `/auth/confirm`, có thể cập nhật template trong **Supabase Dashboard → Authentication → Email Templates**:
- **Magic Link:** `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=magiclink&next=/`
- **Reset Password:** `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password`

## 4. Danh sách kiểm tra sau khi Vercel deploy

- [ ] `POST /api/backup` và `POST /api/backup/restore` từ chối `viewer` và `editor` (`403`), chỉ cho phép `admin` đã xác thực MFA.
- [ ] `GET /api/debug/auth` trả về `404` trên Production.
- [ ] Tài liệu mới tải lên lưu dạng `storage://documents/...` và mở qua `/api/documents/[id]/file` (redirect signed URL 60s, header `Cache-Control: private, no-store`).
- [ ] Form `/register-member` gửi qua `POST /api/registrations` và bị giới hạn 3 lần/giờ/IP (hoặc `503` nếu chưa chạy migration 21).
- [ ] Tài khoản bật MFA bị buộc xác thực TOTP (`?mfa=1`) trước khi truy cập trang/API bảo vệ.
- [ ] Header `Content-Security-Policy` xuất hiện trong response HTTP.
- [ ] Chuyển đổi Sáng / Tối / Theo hệ thống hoạt động mượt ở thanh header.
- [ ] Cây gia phả hỗ trợ tìm kiếm không dấu, phím mũi tên/Enter, nút Định vị và ô chọn **Thu gọn từ đời**.
