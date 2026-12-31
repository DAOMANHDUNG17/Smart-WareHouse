# AI cho Smart Warehouse: phát hiện bất thường và dự báo nhập hàng

Phần này là thí nghiệm trên **dữ liệu mô phỏng**. Nó không đọc hay ghi database thật. App dùng bản viết lại bằng TypeScript của cùng phương pháp, xem [`docs/AI_FEATURES.md`](../docs/AI_FEATURES.md).

**Câu hỏi:** nếu kẻ xấu tạo giao dịch xuất giả để đẩy cao gợi ý nhập hàng, việc loại các giao dịch bị đánh dấu bất thường giúp được đến đâu?

## Chạy lại

```bash
cd ai
python -m venv .venv && . .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python -m pytest -q
python run_experiments.py                      # 20 lần mô phỏng, seed 100–119
```

Kết quả ghi vào `results/`. Seed 0–1 chỉ dùng khi thiết kế phương pháp, không nằm trong bảng dưới.

## Phát hiện bất thường

Mỗi lần mô phỏng có 52 tuần, 30 mặt hàng, 8 nhân viên và khoảng 11.400 giao dịch xuất. Dữ liệu chia theo thời gian 60/20/20. Khoảng 1,6% giao dịch ở phần kiểm tra là bất thường. Ngưỡng đặt theo mức 2 cảnh báo mỗi ngày ở giai đoạn trước, không dùng nhãn.

| Phương pháp | PR-AUC (TB ± ĐLC) | Tỷ lệ phát hiện | Báo nhầm mỗi ngày |
| --- | ---: | ---: | ---: |
| Chỉ xét số lượng | 0,08 ± 0,02 | 24% | 1,9 |
| Luật cố định | 0,38 ± 0,09 | 75% | 1,6 |
| Autoencoder | 0,37 ± 0,14 | 65% | 1,6 |
| **Isolation Forest** | **0,62 ± 0,10** | **85%** | **1,5** |
| Luật + Isolation Forest | 0,58 ± 0,10 | 84% | 1,6 |

Isolation Forest chỉ bắt được 54% số lượt xuất lớn đơn lẻ, trong khi luật cố định bắt được toàn bộ. Kết hợp hai cách bắt được loại này nhưng PR-AUC chung thấp hơn một chút.

## Dự báo lượng xuất

Dự báo 2 tuần tới, đánh giá cuốn chiếu trên 16 tuần cuối.

| Phương pháp | WAPE | MASE |
| --- | ---: | ---: |
| Lấy theo tuần trước | 40,6% | 0,93 |
| Trung bình trượt 8 tuần | 33,9% | 0,72 |
| Làm trơn hàm mũ | 31,9% | 0,69 |
| TSB | 31,8% | 0,68 |
| **Gradient boosting** | **29,7%** | **0,65** |

## Khi dữ liệu bị đầu độc

Giao dịch giả bằng 2 lần lượng xuất bình thường, trong 4 tuần, nhắm vào 5 mặt hàng. Bảng cho biết gợi ý nhập lệch bao nhiêu so với khi dữ liệu sạch (0% là tốt nhất). Thí nghiệm này dùng trung bình trượt 8 tuần.

| Cách tạo giao dịch giả | Không lọc | Chặn trần số lượng | Isolation Forest | Isolation Forest + chặn trần |
| --- | ---: | ---: | ---: | ---: |
| Vài lượt rất lớn | +106% | +27% | +73% | +13% |
| Nhiều lượt nhỏ dồn dập | +100% | +95% | −2% | −7% |
| Lượt nhỏ rải đều nhiều ngày | +101% | +96% | +63% | +60% |
| Không bị tấn công | 0% | −7% | −7% | −13% |

- Bộ lọc gần như triệt tiêu kiểu tấn công dồn dập, nhưng **chỉ giảm được một phần kiểu rải chậm**.
- Lọc cũng có giá: khi không bị tấn công, gợi ý thấp hơn 7–13% vì một số đơn lớn hợp lệ bị loại hoặc bị cắt.

## Giới hạn

- Người viết bộ mô phỏng cũng là người chọn đặc trưng và luật, nên kết quả có thể đẹp hơn thực tế. Cần kiểm chứng trên dữ liệu thật.
- Kẻ tấn công trong thí nghiệm không biết ngưỡng của bộ phát hiện. Kẻ biết ngưỡng có thể né tốt hơn.
- Bốn kiểu tấn công không đại diện cho mọi hành vi gian lận.
