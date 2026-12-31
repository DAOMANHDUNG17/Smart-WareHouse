# Phần AI của Smart Warehouse

Chỉ ADMIN thấy phần này. AI chỉ đề xuất: không khóa tài khoản, không chặn giao dịch, không thay đổi tồn kho.

## Cách hoạt động

| Phần | Cách làm | Code |
| --- | --- | --- |
| Cảnh báo bất thường | Luật cố định kết hợp Isolation Forest trên lượt xuất kho 180 ngày (tối đa 10.000 lượt), cùng nhật ký đăng nhập | `backend/src/ai/detector.ts` |
| Gợi ý nhập hàng | Dự báo TSB theo từng mặt hàng, cộng tồn an toàn, làm tròn theo quy cách nhỏ nhất | `backend/src/ai/restock.ts` |
| Phân tích tình huống | AI bên ngoài (mặc định Gemini) đề xuất phần trăm theo mùa, ADMIN bấm áp dụng | `backend/src/ai/advisor.service.ts` |

- Cảnh báo được tạo cho lượt xuất trong 30 ngày gần nhất. Dưới 300 lượt xuất thì chỉ dùng luật cố định.
- Dự báo bỏ qua giao dịch đang bị cảnh báo. Khi ADMIN chọn "Báo nhầm", giao dịch được tính lại.
- Giờ làm việc đang đặt là 07:30–17:30 (giờ Việt Nam) trong `detector.ts`. Lịch mùa thi, khai giảng và Tết là ngày gần đúng, nằm trong `calendar.ts`; ngày Tết mới có đến năm 2030.

## Bật phần AI

1. Chạy [`docs/final/AI_MIGRATION.sql`](final/AI_MIGRATION.sql) trong Supabase SQL Editor. Chưa chạy thì app vẫn hiện kết quả nhưng không lưu được.
2. Tùy chọn: đặt `AI_API_KEY` trên máy chủ backend (Render), không đặt ở frontend hay GitHub. Đổi nhà cung cấp bằng `AI_BASE_URL` và `AI_MODEL`, miễn là API tương thích OpenAI. `AI_MODEL` nhận nhiều mô hình cách nhau bằng dấu phẩy: mô hình đầu quá tải, quá chậm hoặc hết lượt thì app thử mô hình tiếp theo (mặc định `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`).

## Biện pháp bảo mật

- Chỉ gửi ra ngoài: tên mặt hàng, đơn vị, lượng xuất trung bình mỗi tuần, số ngày đủ dùng, nhịp bán và lịch sự kiện. Gói miễn phí của Gemini có thể dùng nội dung này để cải thiện sản phẩm.
- Tên mặt hàng có thể chứa câu lệnh lừa AI. Vì vậy câu trả lời được kiểm trong code: mặt hàng và sự kiện phải có trong yêu cầu, phần trăm bị giới hạn từ −30 đến +50, đường dẫn bị xóa.
- Trình duyệt không gửi được phần trăm hay số lượng. Máy chủ dùng giá trị đang lưu và tự tính lại.
- API báo đăng nhập thất bại không cần đăng nhập, nên ai cũng có thể giả. Dấu hiệu này một mình không đủ điểm theo luật để tạo cảnh báo, và không loại giao dịch khỏi dự báo.

## Giới hạn

- Độ chính xác mới được đo trên dữ liệu mô phỏng, xem [`ai/README.md`](../ai/README.md). Bản trong backend là bản viết lại bằng TypeScript, không phải đúng chương trình đã tạo ra bảng số liệu đó.
- Lượt xuất bị từ chối vì thiếu hàng không được ghi lại, nên dự báo có thể thấp hơn nhu cầu thật.
- Dấu hiệu "IP mới" bỏ qua IP nội bộ. Nếu máy chủ chỉ thấy địa chỉ của proxy, dấu hiệu này không hoạt động.
