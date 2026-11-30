# infra/prod: demo public chỉ-xem (T4.7, T7.5)

Một VM Oracle Always Free A1 (arm64) chạy toàn bộ stack bằng Docker Compose sau Caddy (ADR 0010), ở chế độ `DEMO_READ_ONLY=true` (ADR 0018). Image do CI build cho amd64 + arm64 và đẩy lên GHCR; push main thì tự deploy qua SSH (T7.5). Runbook (dựng máy, deploy, rollback, backup, khôi phục): `docs/setup/ORACLE.md`.

| File | Vai trò |
|---|---|
| `compose.prod.yaml` | Toàn bộ stack production. Image ghim phiên bản, mọi secret bắt buộc (`${VAR:?}`) |
| `Caddyfile` | HTTPS tự động, security headers, định tuyến `/` → web, `/auth/realms/*` + `/auth/resources/*` → Keycloak |
| `postgres-init/01-roles.sh` | Lần đầu: role owner không phải superuser, role + DB riêng cho Keycloak |
| `keycloak/realm-invoice.json` | Realm production, **sinh ra** từ realm dev bằng `keycloak/build-realm.mjs` (không sửa tay; `pnpm check:prod-realm` bắt lệch) |
| `scripts/demo-snapshot.mjs` | Export dữ liệu đã xử lý trên máy dev, import vào server |
| `compose.rehearsal.yaml` | Chỉ dùng khi diễn tập trên laptop |
| `scripts/deploy.sh` | Deploy một commit của main (migration trước, AI trước API, tự quay về bản cũ nếu không healthy), rollback, status |
| `scripts/ssh-gate.sh` | Forced command của khoá CI: chỉ cho vài lệnh cố định |
| `scripts/idle-check.sh` | Kiểm RAM/CPU theo luật thu hồi máy idle của Oracle |
| `scripts/lib.sh` | Hàm `compose` và truy vấn đếm dòng dùng chung |
| `backup/` | `backup.sh` (mã hoá `age` trên máy), `restore.sh` (vào stack trống, kiểm từng bước), `recipients.txt` (khoá công khai) |
| `rehearsal-vm/` | "VM" giả có sshd để diễn tập đường SSH deploy trên laptop |

## Ba lớp chặn ghi và lớp chặn LLM

1. `DemoReadOnlyGuard` (API, guard toàn cục đầu tiên): mọi method khác GET/HEAD/OPTIONS → `403 DEMO_READ_ONLY`, trước cả xác thực.
2. Transaction của tenant mở `READ ONLY`: lọt qua guard thì Postgres vẫn từ chối (SQLSTATE 25006).
3. Volume file mount `:ro` cho api và worker.

UI ẩn upload/duyệt/cài đặt vì `/auth/me` chỉ trả quyền đọc (tiện cho người dùng, không phải lớp bảo mật).

LLM: không có biến key nào, và `ai`/`worker` nằm trên mạng `backend` (`internal: true`) nên không có đường ra internet.

## Biến môi trường (`infra/prod/.env` trên server, `chmod 600`, không commit)

Sinh secret bằng `openssl rand -hex 32` (hex: an toàn khi nằm trong URL kết nối DB).

| Biến | Ý nghĩa |
|---|---|
| `DEMO_HOST` | Tên miền public, không có `https://` (vd. `ten.duckdns.org`). Diễn tập: `invoice.localhost` |
| `COMPOSE_PROFILES` | `duckdns` trên server (bật container cập nhật IP); bỏ trống khi diễn tập |
| `DUCKDNS_SUBDOMAIN`, `DUCKDNS_TOKEN` | Subdomain và token DuckDNS (chỉ server) |
| `POSTGRES_PASSWORD` | Superuser `postgres`: chỉ dùng cho init và import dữ liệu demo |
| `OWNER_DB_PASSWORD` | `invoice_owner`: chủ bảng, chạy migration |
| `APP_DB_PASSWORD` | `invoice_app`: role runtime của API/worker (RLS áp dụng) |
| `KEYCLOAK_DB_PASSWORD` | Role `keycloak` của DB `keycloak` |
| `KEYCLOAK_ADMIN`, `KEYCLOAK_ADMIN_PASSWORD` | Admin tạm lúc khởi động lần đầu (console không public) |
| `WEB_CLIENT_SECRET` | Secret client `web`, dùng chung giữa Keycloak và web |
| `DEMO_USER_PASSWORD` | Mật khẩu **công khai** của các tài khoản demo (T4.8 đăng lên README). Không dùng `demo-dev-only` |
| `NEXTAUTH_SECRET` | Mã hoá cookie phiên (≥ 32 ký tự) |
| `AI_SERVICE_TOKEN` | Token worker → AI (≥ 16 ký tự) |
| `DEMO_SNAPSHOT_DIR` | (tuỳ chọn) thư mục snapshot cho `demo-import`, mặc định `./snapshot` |
| `IMAGE_TAG` | Không đặt trong file: `deploy.sh` đặt `sha-<commit>`. Build local thì mặc định `local` |
| `IMAGE_REGISTRY` | (tuỳ chọn) mặc định `ghcr.io/conghau113/invoice-intelligence-platform`; diễn tập có thể trỏ registry local |
| `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS` | (tuỳ chọn) trace của web lên Grafana Cloud. api/worker/ai ở mạng `backend` không ra internet nên không gửi được |

Cố ý không có: `GEMINI_API_KEY`, `LLM_*`.

## Chạy

Trên server dùng `scripts/deploy.sh` (image từ GHCR, `docs/setup/ORACLE.md` §5–6). Build ngay trên máy (diễn tập, hoặc khi GHCR không dùng được):

```bash
cd infra/prod
docker compose -f compose.prod.yaml up -d --build --wait
docker compose -f compose.prod.yaml ps
```

Realm chỉ được import ở lần khởi động đầu (DB `keycloak` trống). Sau khi đổi `infra/keycloak/realm-invoice.json`: `node infra/prod/keycloak/build-realm.mjs`, rồi dựng lại DB Keycloak.

## Dữ liệu demo (xử lý sẵn trên máy dev)

Demo không gọi LLM, nên tài liệu được xử lý trên máy bạn (dev stack, Gemini free tier, chỉ dữ liệu tổng hợp; kiểm $0 trên trang billing như T4.4), rồi copy lên server.

1. Trên dev stack (`pnpm dev:stack`, model thật), chạy `pnpm demo:seed` (T7.7). Script tải lên và duyệt qua BFF đúng bộ file trong `apps/web/demo/plan.ts`: `acme` có 50 hoá đơn đã duyệt (38 XML, 12 PDF/ảnh duyệt theo đáp án của bộ eval), 5 chờ duyệt, 4 file hỏng có mã lỗi; `globex` có 6 hoá đơn đã duyệt và 1 chờ duyệt. Dòng log đầu in run id và thời điểm bắt đầu. Dừng giữa chừng thì chạy lại với `DEMO_SEED_RUN=<run id>`, không tạo bản trùng.
2. Chờ hàng đợi `rag-index` chạy hết (mọi hoá đơn đã duyệt có `chunks`), vì snapshot mang theo vector cho hỏi đáp.
3. Export (chỉ tài liệu tạo sau mốc thời gian, ở trạng thái đã xong, có file):
   ```bash
   cd apps/api
   SOURCE_DATABASE_URL=postgres://invoice:<mật khẩu dev>@localhost:5433/invoice \
   DATA_DIR=$PWD/../../data \
     node ../../infra/prod/scripts/demo-snapshot.mjs export ../../infra/prod/snapshot --since <thời điểm bắt đầu của lần seed đầu>
   ```
4. Copy `infra/prod/snapshot/` lên server (`scp -r`), rồi import một lần vào DB trống:
   ```bash
   docker compose -f compose.prod.yaml --profile tools run --rm demo-import
   ```
   Import kiểm hash từng file trước khi ghi, bỏ qua cột generated (`chunks.content_tsv`, Postgres tự tính), từ chối tenant không phải demo, và từ chối nếu tenant demo đã có tài liệu. Nếu chèn dữ liệu lỗi giữa chừng thì transaction rollback và các file vừa ghi bị xoá, nên sửa lỗi rồi chạy lại là an toàn.
5. Đi lại phần production của kịch bản demo (`docs/interview/demo-script.md`), 8 cảnh, trên chính server: `DEMO_BASE_URL=https://$DEMO_HOST DEMO_USER_PASSWORD=... pnpm demo:check` (chạy từ máy dev).

## Diễn tập trên laptop (trước khi có VM)

Đặt các biến trong shell (không cần file env), `DEMO_HOST=invoice.localhost`, bỏ trống `COMPOSE_PROFILES`:

```bash
docker compose -f compose.prod.yaml up -d --build --wait
docker cp invoice-demo-caddy-1:/data/caddy/pki/authorities/local/root.crt /đường/dẫn/caddy-root.crt
REHEARSAL_CA=/đường/dẫn/caddy-root.crt docker compose -f compose.prod.yaml -f compose.rehearsal.yaml up -d --wait
```

Mở https://invoice.localhost (trình duyệt cảnh báo CA nội bộ, đây là bình thường khi diễn tập). Dọn: `docker compose -p invoice-demo down -v`.

## Kiểm chứng ("Xong khi" của T4.7)

```bash
# HTTPS + chứng chỉ Let's Encrypt
curl -sI https://$DEMO_HOST/vi/login | head -1
echo | openssl s_client -connect $DEMO_HOST:443 -servername $DEMO_HOST 2>/dev/null | openssl x509 -noout -issuer -dates
# Console admin, metrics, health của Keycloak không public (404)
curl -s -o /dev/null -w '%{http_code}\n' https://$DEMO_HOST/auth/admin/
# AI và worker không ra được internet, không có biến key LLM
docker compose -f compose.prod.yaml exec ai python -c "import urllib.request; urllib.request.urlopen('https://generativelanguage.googleapis.com/', timeout=8)"   # phải lỗi
docker compose -f compose.prod.yaml exec ai sh -c 'env | grep -iE "gemini|llm|api_key" || echo none'
docker compose -f compose.prod.yaml logs ai | grep -c 'POST /extract'   # 0
# RAM
docker stats --no-stream
free -m
```

POST bằng tài khoản demo → 403: đăng nhập trên trình duyệt, mở DevTools Console và chạy
`fetch('/api/documents/00000000-0000-4000-8000-000000000000/approve',{method:'POST',headers:{'if-match':'"1"','content-type':'application/json'},body:'{}'}).then(r=>r.json()).then(console.log)`
→ `status: 403, code: "DEMO_READ_ONLY"`.
