# Invoice Intelligence Platform — Giới thiệu dự án

> *Tên tạm.* Nền tảng SaaS đa tenant biến hóa đơn (XML hóa đơn điện tử Việt Nam, PDF, ảnh chụp) thành dữ liệu đã kiểm chứng, tra cứu được, và trả lời câu hỏi kèm trích dẫn nguồn. Một người phát triển end-to-end (Nguyễn Công Hậu) cùng AI coding agent, theo quy trình có tài liệu và cổng kiểm tra.
>
> 🇬🇧 English: [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md)

**Trạng thái (2026-12-02):** đã làm xong và đo xong các mốc M0–M7; M8 (tài liệu, video demo, luyện phỏng vấn) đang làm. Chưa có demo public: nơi host miễn phí dự kiến từ chối đăng ký, nên phần deploy mới diễn tập trên máy local ([README](../README.md#run-it-locally)).

## Dự án làm gì

| Đầu vào | Xử lý | Đầu ra |
|---|---|---|
| **XML** hóa đơn điện tử (bắt buộc định dạng XML theo khoản 1 Điều 12 NĐ 123/2020) | Parser xác định, chống XXE | Hóa đơn có cấu trúc, chính xác |
| **PDF/ảnh** hóa đơn, biên lai (mọi ngôn ngữ) | LLM thị giác bị ràng buộc bởi JSON Schema → kiểm tra schema → quy tắc nghiệp vụ | Hóa đơn có cấu trúc + độ tin cậy từng field + cảnh báo |
| **Câu hỏi** tiếng Việt/Anh ("Quý 3 đã trả ACME bao nhiêu?") | Phân loại câu hỏi → truy hồi hybrid (vector + full-text) hoặc truy vấn có cấu trúc đã kiểm tra → sinh câu trả lời | Câu trả lời có **trích dẫn** hóa đơn nguồn, hoặc "không biết" |

Xung quanh lõi đó: người duyệt kiểm tra, tiến độ realtime, phân quyền, cách ly tenant chặt, số đo chất lượng AI, quan sát hệ thống đầy đủ.

## Điểm khó (để nói với nhà tuyển dụng)

- **Đa tenant chịu được lỗi của dev:** Row-Level Security của PostgreSQL bên dưới bộ lọc ứng dụng; quên `WHERE` thì ra 0 dòng chứ không ra dữ liệu công ty khác. Có test chứng minh trong CI.
- **Coi AI là thành phần không tin cậy:** output ràng buộc schema, quy tắc nghiệp vụ, người duyệt, đo độ chính xác trên bộ dữ liệu cố định, theo dõi chi phí mỗi tài liệu, đổi được provider.
- **Pipeline bất đồng bộ chịu lỗi:** hàng đợi, retry, backoff + jitter, xử lý 429 của provider, circuit breaker, xử lý idempotent, diễn tập sự cố.
- **Bảo mật cho tính năng LLM:** test prompt injection trực tiếp và gián tiếp, kiểm tra trích dẫn, model không bao giờ viết SQL, log không chứa PII.
- **Quan sát được:** một trace OpenTelemetry đi từ trình duyệt qua Next.js, NestJS, hàng đợi tới dịch vụ AI Python.

## Kết quả đo

Mỗi số trỏ tới báo cáo gốc; bảng đầy đủ kèm ngày đo và giới hạn nằm trong [README](../README.md#measured-results) (tiếng Anh).

| Chỉ số | Mục tiêu | Kết quả | Nguồn |
|---|---|---|---|
| Rò dữ liệu chéo tenant trong test | 0 | 0, test cách ly chạy trên Postgres thật trong CI | [`tenant-isolation.int-spec.ts`](../apps/api/test/tenant-isolation.int-spec.ts), [`qa-isolation.int-spec.ts`](../apps/api/test/qa-isolation.int-spec.ts) |
| Trích xuất: đúng cả 8 field quan trọng (100 hoá đơn tổng hợp) | sàn trong ADR 0020 | 93 / 100; F1 dòng hàng 0.983 | [`compare-v1.md`](../eval/reports/compare-v1.md) |
| Chi phí mỗi tài liệu | báo cáo | $0.0045 theo giá niêm yết; thực trả $0 (free tier) | [`compare-v1.md`](../eval/reports/compare-v1.md) |
| RAG: hit@5 / citation precision | báo cáo | 39/45 / 36/40 (LLM chấm); mọi câu trả lời đều trích dẫn hoặc từ chối, 90/90 | [`rag-v1.md`](../eval/reports/rag-v1.md) |
| API p95 (đọc, 20 VU) | < 300 ms | 19-21 ms | [`load-test-v1.md`](reports/load-test-v1.md) |
| Không mất, không xử lý trùng job khi restart | 0 / 0 | 0 / 0 sau khi bật AOF cho Redis (trước đó mất 18/18); đạt một phần | [`failure-drill-v1.md`](reports/failure-drill-v1.md) |
| Core Web Vitals (các trang chính) | "good" | đạt trên desktop; chưa đạt với preset mobile | [`web-vitals-v1.md`](reports/web-vitals-v1.md) |
| Lỗ hổng High trong scan dependency | 0 | 0 (trước review là 6, đều ở một CLI chỉ dùng khi dev) | [`security-review-v1.md`](reports/security-review-v1.md) |

## Kiến trúc và công nghệ
Xem bản tiếng Anh (sơ đồ và bảng công nghệ giống hệt) và các tài liệu trong `docs/architecture/`.

## Cách tôi dùng AI
1. **Lập kế hoạch trước khi code:** PRD, kiến trúc, mô hình dữ liệu, API, pipeline AI, bảo mật, pháp lý, 18 ADR và 70 task (tới M8 là 20 ADR, 76 task) được viết, đối chiếu nguồn công khai và chốt trước.
2. **Mỗi lần một task:** có đầu vào, phạm vi, điều kiện "xong khi" kiểm chứng được và câu hỏi review. Agent lập kế hoạch → tôi duyệt → agent làm và phải đưa bằng chứng.
3. **Cổng hiểu:** sau mỗi task tôi tự trả lời câu hỏi không dùng agent; chưa trả lời được thì chưa xong.
4. **Cổng tự động:** CI kiểm tra type, test (gồm test cách ly tenant với DB thật), khóa i18n, chỉ mục ADR, link tài liệu, bí mật.
5. **Nhật ký học:** học được gì và agent sai ở đâu, theo từng task.

Ví dụ prompt, đầu ra đã loại và các lỗi agent bị quy trình bắt được: mục [How I used AI](../README.md#how-i-used-ai) trong README.

## Chính sách dữ liệu và chi phí
Toàn bộ hóa đơn là **dữ liệu tổng hợp** sinh với seed cố định (mã số thuế sai chữ số kiểm tra, watermark `SAMPLE`). Không có dữ liệu thật của công ty hay cá nhân trong code, test, log hay prompt. Demo public chỉ cho xem và không gọi LLM. Chi phí vận hành 0đ: chạy local, CI trên GitHub Actions (repo public); demo dự kiến trên Oracle Cloud Always Free + DuckDNS (chưa deploy được, xem trạng thái ở trên). Chi tiết: [LEGAL.md](LEGAL.md).
