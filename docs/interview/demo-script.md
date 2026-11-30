# Kịch bản demo 3 phút (T7.7)

Dùng cho buổi phỏng vấn (chia sẻ màn hình) và để quay video ở T8.3. Thứ tự theo T8.3: **vấn đề → demo → kiến trúc → số liệu → bài học**. Mỗi câu thoại có bản tiếng Anh để làm phụ đề.

Demo gồm hai phần, theo hướng của ADR 0018 (demo public chỉ-xem, pipeline đầy đủ xem ở video hoặc chạy local). Phần câu trả lời tính sẵn cho demo public mà ADR nhắc tới chưa có (Phát sinh T7.7), nên hỏi đáp chỉ demo ở phần B:

- **Production chỉ-xem** (A): dữ liệu đã xử lý sẵn, không tải lên, không gọi AI. Hiện chưa có VM (T7.5), nên "production" là bản diễn tập `compose.prod.yaml` trên laptop ở https://invoice.localhost. Khi có VM thì chỉ đổi địa chỉ.
- **Stack local đầy đủ** (B): tải lên, realtime, hỏi đáp có trích dẫn, trace Grafana. Phần này gọi Gemini thật (free tier, chỉ dữ liệu tổng hợp).

## Dữ liệu demo

Tạo bằng `pnpm demo:seed` (`apps/web/demo/seed-demo.spec.ts`, danh sách file ở `apps/web/demo/plan.ts`). Mọi tài liệu đi qua pipeline thật: upload qua BFF, worker, AI service, rồi duyệt qua API.

| Tenant | Nội dung |
|---|---|
| `acme` | 50 hoá đơn đã duyệt: 38 XML và 12 PDF/ảnh do model đọc (PDF sạch, nhiều dòng, nhiều trang, ảnh nhiễu, nghiêng, độ phân giải thấp, xoay EXIF). Ảnh và PDF được duyệt theo đáp án đúng của bộ eval, nên mỗi ô "đã sửa" trên trang Số liệu là một chỗ model đọc sai thật (lần seed 2026-11-30: 1 ô trên 12 tài liệu). 5 hoá đơn đang chờ duyệt. 4 file hỏng có chủ đích: XML cắt cụt (`XML_MALFORMED`), XML có DOCTYPE/XXE (`XML_FORBIDDEN_CONSTRUCT`), PDF giả (`PDF_INVALID`), XML ghi tiền tệ `XAU` (`XML_UNSUPPORTED_CURRENCY`) |
| `globex` | 6 hoá đơn XML đã duyệt và 1 hoá đơn chờ duyệt, không trùng với `acme` |

Seed chạy khoảng 15–25 phút, vì worker dev giới hạn nhịp gọi model và không lấy job theo thứ tự upload. Lần đầu dòng log in ra run id và thời điểm bắt đầu. Nếu seed dừng giữa chừng, chạy lại với `DEMO_SEED_RUN=<run id>`: cùng bytes và cùng `Idempotency-Key` nên upload được replay, không tạo bản trùng, không gọi lại model. Khi export, `--since` lấy thời điểm của **lần chạy đầu**.

Đưa sang production bằng snapshot (`infra/prod/README.md`, mục "Dữ liệu demo"). Snapshot mang theo cả `chunks` (vector đã tính), vì production không gọi model. Lần seed 2026-11-30 export ra 66 tài liệu, 56 hoá đơn, 128 chunks.

## Chuẩn bị (10 phút trước)

1. Production: stack chạy, snapshot đã import. Chạy `DEMO_BASE_URL=https://invoice.localhost DEMO_USER_PASSWORD=<mật khẩu demo> pnpm demo:check`, đủ 8 cảnh xanh mới bắt đầu.
2. Local: `pnpm dev:stack` (không đặt `LLM_PROVIDER=fake`). Kiểm `GEMINI_API_KEY` còn quota, và billing vẫn $0.
3. Grafana Cloud: mở sẵn dashboard "Invoice Intelligence: overview (T7.3)" và Explore (Tempo). Để stack local chạy **ít nhất 2 phút** trước khi tạo traffic: `increase()` bỏ mẫu đầu tiên của series mới (Phát sinh T7.3). Trial Grafana hết hạn khoảng 2026-12-10, nên kiểm trang Usage trước buổi quay.
4. Mở sẵn các tab: production đã đăng nhập `accountant@acme.example`; local đã đăng nhập `accountant@acme.example` ở trang `/vi/upload`; Grafana.
5. Chuẩn bị file để tải lên, có đánh dấu riêng cho buổi này. Upload chống trùng theo hash từng tenant: nếu DB đã từng nhận đúng bytes này thì API trả 200, không có job mới, và B2 chờ chuông mãi không thấy. Tạo một bản sao thêm một dòng sau `%%EOF` (reader bỏ qua, nội dung hoá đơn không đổi):
   ```bash
   { cat eval/datasets/v1/documents/invoice-0020.pdf; printf '\n%% SAMPLE demo %s\n' "$(date +%s)"; } > ~/invoice-demo.pdf
   ```
6. Dùng DB dev sạch cho cả buổi phỏng vấn lẫn lúc quay video, để hỏi đáp và trang Số liệu chỉ thấy dữ liệu demo: DB dev hiện còn hàng nghìn tài liệu thử từ các task trước. Dựng lại DB dev (xoá volume) rồi `pnpm demo:seed` là ra đúng bộ dữ liệu này.

## Kịch bản

### 1. Vấn đề (0:00–0:20)

| Màn hình | Nói |
|---|---|
| Trang đăng nhập production | "Kế toán nhận hoá đơn ở đủ dạng: XML điện tử, PDF, ảnh chụp. Nhập tay thì chậm và dễ sai; đưa cho AI đọc thì nhanh nhưng không biết khi nào nó sai. Dự án này biến hoá đơn thành dữ liệu đã kiểm chứng, rồi trả lời câu hỏi có dẫn nguồn." |
| | *EN: "Accountants get invoices as e-invoice XML, PDFs and photos. Typing them in is slow and error-prone; letting an AI read them is fast, but you never know when it is wrong. This project turns invoices into verified data and answers questions with sources."* |

### 2. Demo (0:20–2:05)

Thời lượng chưa bấm giờ thật: 11 bước trong 105 giây là sát. Tập một lần với đồng hồ; nếu lố thì bỏ B4b trước, rồi rút A5 xuống một câu. B5 (trace) giữ lại vì đó là phần "Demo khi xong" của M7.

**A. Production chỉ-xem (0:20–1:05)**

| # | Thao tác | Nói |
|---|---|---|
| A1 | Đăng nhập `accountant@acme.example`. Chỉ vào banner | "Đây là bản public chỉ-xem: dữ liệu tổng hợp đã xử lý sẵn, không gọi AI." · *EN: "This is the public read-only demo: synthetic, pre-processed data, no AI calls."* |
| A2 | Tài liệu → lọc "Đã duyệt" | "50 hoá đơn đã qua bước duyệt (ở bản demo, script seed duyệt thay người, theo đáp án của bộ kiểm thử); XML đọc chính xác bằng parser, PDF và ảnh do model đọc." · *EN: "Fifty invoices went through approval (here a seed script approved them against the test set's answers); XML is parsed exactly, PDFs and photos are read by the model."* |
| A3 | Mở một ảnh đã duyệt (ảnh nghiêng hoặc nhiễu) | "Ảnh gốc nằm cạnh dữ liệu. Mỗi ô có độ tin cậy và đoạn trích làm bằng chứng; ô yếu được đánh dấu để người duyệt xem kỹ." · *EN: "The source sits next to the data. Each field has a confidence and the evidence the model quoted; weak fields are flagged for the reviewer."* |
| A4 | Lọc "Lỗi" → mở file XXE | "File hỏng không làm sập hệ thống: mỗi file kết thúc bằng một mã lỗi rõ ràng. File này cài XXE (XML External Entity), parser từ chối mọi DOCTYPE trước khi đọc." · *EN: "Broken files end with a clear code instead of crashing anything. This one carries an XXE payload; the parser refuses any DOCTYPE before reading it."* |
| A5 | Trang Số liệu AI | "Đây là độ chính xác đo trên 100 hoá đơn cố định, và tỉ lệ người phải sửa từng ô trên dữ liệu của tenant. Ở đây chỉ 12 tài liệu do model đọc, nên tôi dựa vào số của bộ 100." · *EN: "Accuracy measured on a fixed set of 100 invoices, next to how often reviewers corrected each field here. Only 12 documents here were read by the model, so the 100-invoice numbers are the ones to trust."* |
| A6 | Đăng xuất, đăng nhập `consultant@demo.example`, đổi sang `globex` | "Đổi tenant thì thấy dữ liệu khác hẳn. Cách ly tenant nằm ở Row-Level Security của Postgres, không chỉ ở `WHERE` trong code." · *EN: "Another tenant sees completely different data. Isolation is enforced by Postgres row-level security, not only by a WHERE clause."* |

**B. Stack local đầy đủ (1:05–2:05)**

| # | Thao tác | Nói |
|---|---|---|
| B1 | Tab local `/vi/upload`, kéo `~/invoice-demo.pdf` (bước chuẩn bị 5) vào | "Trên máy local mới chạy toàn bộ pipeline. Tải lên trả về ngay; việc đọc chạy nền qua hàng đợi." · *EN: "Locally the whole pipeline runs. Upload returns at once; reading happens in the background through a queue."* |
| B2 | Chờ chuông thông báo (5–15 giây), mở tài liệu | "Trạng thái về qua WebSocket. Model đọc xong, kết quả được kiểm bằng schema và luật nghiệp vụ trước khi tới tay người duyệt." · *EN: "Status arrives over a WebSocket. The model's output is checked against the schema and business rules before a person sees it."* |
| B3 | Sửa một ô (nếu có ô yếu), bấm Duyệt | "Người duyệt là bước cuối. Duyệt xong, hoá đơn được đưa vào chỉ mục để hỏi đáp." · *EN: "A person has the last word. Once approved, the invoice is indexed for questions."* |
| B4 | Trang Hỏi đáp, hỏi: *"Hoá đơn số 1604005 do bên nào bán và tổng tiền là bao nhiêu?"* (đáp án: Mai Trần Công ty TNHH SAMPLE, 11.676,02 USD). Bấm số trích dẫn | "Câu trả lời có trích dẫn; bấm vào là mở đúng hoá đơn và ô dữ liệu. Không có nguồn thì hệ thống nói không biết." · *EN: "The answer cites its sources; a citation opens the invoice and the field. With no source, it says it does not know."* |
| B4b | (nếu còn giờ) hỏi: *"Có bao nhiêu hoá đơn bằng USD?"* | "Câu hỏi tổng hợp không để model tự cộng: model chỉ chọn bộ lọc, con số do truy vấn đã kiểm tính ra, kèm danh sách hoá đơn làm nguồn." · *EN: "Aggregate questions are not summed by the model: it only picks the filter, a checked query computes the number and lists the invoices behind it."* |
| B5 | Grafana → Explore → trace của lần upload | "Một trace đi qua cả 4 dịch vụ: web, API, worker qua hàng đợi, và AI service, gồm cả bước gọi model với số token, nhưng không có nội dung hoá đơn." · *EN: "One trace crosses all four services, through the queue, including the model call with its token counts and no invoice content."* |

### 3. Kiến trúc (2:05–2:30)

| Màn hình | Nói |
|---|---|
| Sơ đồ trong `docs/PROJECT_OVERVIEW.md` | "Next.js làm BFF, trình duyệt không giữ token. NestJS lo xác thực, tenant và phân quyền. BullMQ trên Redis chạy job có retry và giới hạn nhịp. AI service bằng Python không giữ trạng thái. Keycloak cho đăng nhập theo tổ chức." · *EN: "Next.js is a backend-for-frontend, so the browser holds no token. NestJS handles auth, tenants and roles. BullMQ on Redis runs jobs with retries and rate limits. The Python AI service is stateless. Keycloak handles organization login."* |

### 4. Số liệu (2:30–2:50)

| Số | Nguồn |
|---|---|
| 93/100 hoá đơn đúng cả 8 field quan trọng; F1 dòng hàng 0,983 | [README](../../README.md), `eval/reports/` |
| 0/24 câu prompt injection giấu trong hoá đơn làm đổi giá trị | [README](../../README.md) |
| Hỏi đáp: 90/90 câu trả lời có trích dẫn hoặc từ chối; hit@5 0,87 | [rag-v1](../../eval/reports/rag-v1.md) |
| API đọc p95 21 ms ở 20 VU | [load-test-v1](../reports/load-test-v1.md) |
| Chi phí thực trả $0 (free tier, không bật billing) | [README](../../README.md) |

Nói: "Mỗi con số đều có báo cáo trong repo, và CI chặn nếu độ chính xác tụt dưới baseline." · *EN: "Every number links to a report in the repo, and CI blocks a merge if accuracy drops below the baseline."*

### 5. Bài học (2:50–3:00)

Nói: "AI viết phần lớn code, nhưng mỗi task có spec, bằng chứng chạy thật và một cổng hiểu: tôi phải tự giải thích được thì task mới xong." · *EN: "An AI agent wrote most of the code, but every task had a spec, real evidence and a comprehension gate: it was not done until I could explain it myself."*

## Khi một bước hỏng

| Bước | Dấu hiệu | Làm gì |
|---|---|---|
| A1 | Đăng nhập lỗi hoặc màn trắng | Chuyển sang tab local và demo phần A trên stack local |
| B1–B2 | Gemini trả 429 hoặc chậm hơn 30 giây | Nói thật: free tier có giới hạn nhịp, job tự thử lại có backoff (ADR 0008, 0012). Mở một tài liệu đã duyệt sẵn để đi tiếp |
| B4 | Câu trả lời không có trích dẫn hoặc báo lỗi | Đó là hành vi đúng khi model trả trích dẫn không hợp lệ (API từ chối). Hỏi câu B4b, đi đường truy vấn tổng hợp |
| B5 | Trace chưa hiện | Exporter gửi theo lô, chờ 10–20 giây hoặc mở trace của lần upload trước |

## Điểm dễ bị hỏi xoáy

| Câu hỏi | Trả lời ngắn | Đọc thêm |
|---|---|---|
| "Demo public không gọi AI thì sao chứng minh AI chạy?" | Dữ liệu demo do chính pipeline tạo ra (seed qua API thật, Gemini thật), không chèn SQL. Phần chạy trực tiếp là stack local; số đo nằm ở báo cáo eval | ADR 0018, `apps/web/demo/seed-demo.spec.ts` |
| "Banner ẩn nút, vậy gọi thẳng API thì sao?" | Ba lớp: guard trả `403 DEMO_READ_ONLY` trước cả xác thực, transaction `READ ONLY`, volume file `:ro`. Ẩn nút chỉ để tiện | `infra/prod/README.md` |
| "Tỉ lệ sửa trên trang Số liệu có phải số giả?" | Không: ảnh và PDF được duyệt bằng đáp án của bộ eval, nên mỗi ô đã sửa là một chỗ model đọc sai thật. Nhưng chỉ 12 tài liệu, nên không dùng để kết luận độ chính xác; số chuẩn là bộ 100 hoá đơn | `apps/web/demo/plan.ts` |
| "Model trả lời bịa thì sao?" | Câu trả lời phải trích dẫn chunk nằm trong tập vừa truy hồi, nếu không API từ chối. Model không viết SQL, câu hỏi tổng hợp đi qua truy vấn có kiểm | `docs/architecture/ARCHITECTURE.md` (Q&A), T5.4, T5.7 |
| "Production này là laptop à?" | Đúng, đăng ký Oracle Free Tier bị từ chối. CD đã sẵn sàng (image multi-arch trên GHCR, deploy qua SSH, tự quay lại bản trước) và đã diễn tập trên một "VM" container | T7.5, `docs/learning/T7.5-task-notes.md` |
| "Vì sao XXE vẫn lọt tới AI service?" | Upload chỉ kiểm loại file (magic bytes) và kích thước; parser của AI service mới là nơi từ chối DOCTYPE, và nó chạy trên mạng nội bộ không ra được internet | `apps/ai/app/services/xml_invoice.py` |
