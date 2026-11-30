# Runbook: demo public trên Oracle Cloud Always Free (T4.7, T7.5)

> Chi phí: 0đ. Bạn đã đồng ý xác minh thẻ khi đăng ký. **Không bấm "Upgrade to Pay As You Go"** nếu chưa bàn lại.
> Tài nguyên Always Free miễn phí "for the life of the account" nhưng chỉ ở **home region** (chọn lúc đăng ký, không đổi được). Năng lực máy free không được bảo đảm.
> **Hiện trạng (2026-11-29):** chưa có VM (Oracle từ chối đăng ký 2 lần, T4.7). CD, backup và runbook đã sẵn sàng và đã diễn tập trên laptop (§11); job deploy/backup bỏ qua cho tới khi đặt biến `DEPLOY_HOST`.

Cấu hình chạy nằm ở `infra/prod/` (bảng biến môi trường: `infra/prod/README.md`). Tài liệu này là các bước vận hành và dựng máy từ đầu.

| Mục | Nội dung |
|---|---|
| §1–3 | Tạo máy, mạng, DuckDNS + Caddy |
| §4 | User `deploy`, khoá CI, secret GitHub |
| §5 | Chạy lần đầu |
| §6 | Deploy và rollback |
| §7 | Migration expand/contract |
| §8 | Tránh bị thu hồi vì idle |
| §9 | Backup và khôi phục |
| §10 | Dựng lại máy mới trong < 1 giờ |
| §11 | Diễn tập trên laptop |
| §12 | Quản trị Keycloak, đổi realm |

## 1. Đăng ký và tạo máy (bạn tự làm)
1. Đăng ký Oracle Cloud Free Tier, chọn home region gần Việt Nam (ví dụ Singapore). Xác minh thẻ.
2. Tạo VCN bằng wizard "VCN with Internet Connectivity".
3. Compute → Create instance: image **Ubuntu 24.04 (aarch64)**, shape **VM.Standard.A1.Flex, 2 OCPU, 12 GB**, gắn SSH public key cá nhân của bạn, cấp public IPv4. Boot volume mặc định (≤ 200 GB tổng là free).
4. Báo lỗi "out of host capacity" → thử availability domain khác hoặc thử lại vào giờ khác. Ghi mỗi lần thử (thời điểm, AD, kết quả) vào `docs/plan/TASKS.md`. Sau 3 lần thất bại ở các thời điểm khác nhau → dùng phương án video (ghi lý do vào TASKS.md).

## 2. Mạng và bảo mật
- **Security List** của subnet: thêm ingress TCP 80 và 443 từ `0.0.0.0/0`. Giữ ingress 22 (SSH). Không mở cổng nào khác (Postgres, Keycloak, API đều không publish ra host).
- **Firewall trên Ubuntu**: ảnh Ubuntu của Oracle có sẵn luật iptables chặn mọi cổng trừ 22. Xem thứ tự luật trước, rồi chèn 80/443 **trước** luật `REJECT` và lưu lại:
  ```bash
  sudo iptables -L INPUT --line-numbers          # tìm số dòng của luật REJECT
  sudo iptables -I INPUT <số dòng REJECT> -m state --state NEW -p tcp --dport 443 -j ACCEPT
  sudo iptables -I INPUT <số dòng REJECT> -m state --state NEW -p tcp --dport 80 -j ACCEPT
  sudo netfilter-persistent save
  ```
- **SSH chỉ bằng key**: tạo `/etc/ssh/sshd_config.d/99-hardening.conf` gồm `PasswordAuthentication no`, `KbdInteractiveAuthentication no`, `PermitRootLogin no`, `PermitUserEnvironment no`; kiểm bằng `sudo sshd -t` rồi `sudo systemctl reload ssh`. Mở một phiên SSH thứ hai để thử trước khi đóng phiên cũ.
- Cập nhật bảo mật tự động: `sudo apt install unattended-upgrades && sudo dpkg-reconfigure -plow unattended-upgrades`.

## 3. DuckDNS + Caddy
- Tạo subdomain trên duckdns.org, trỏ về public IP của máy. Token DuckDNS chỉ để trong `infra/prod/.env` trên server (`COMPOSE_PROFILES=duckdns` bật container cập nhật IP 30 phút một lần).
- Caddy (container) tự xin chứng chỉ Let's Encrypt cho `DEMO_HOST` qua cổng 80/443, thêm security headers. Đường đi: `/` → web (kể cả `/api/*` của web và next-auth), `/auth/realms/*`, `/auth/resources/*` → Keycloak. API Nest, worker, AI, Postgres, Redis nằm trên mạng Docker `internal` không có đường ra internet; console admin Keycloak không public.

## 4. User `deploy`, khoá CI, secret GitHub

CI không đăng nhập bằng user của bạn. Nó có một user riêng `deploy` và một khoá chỉ làm được vài việc:

```bash
sudo apt install -y git age
sudo useradd --create-home --shell /bin/bash deploy
sudo usermod -aG docker deploy           # sau khi cài Docker (§5 bước 1)
sudo install -d -o deploy -g deploy /opt/invoice
sudo -u deploy git clone https://github.com/conghau113/invoice-intelligence-platform.git /opt/invoice
```

Trên laptop, sinh khoá riêng cho CI (không dùng lại khoá cá nhân): `ssh-keygen -t ed25519 -N '' -C ci-deploy -f ci-deploy`. Trên VM, `~deploy/.ssh/authorized_keys` (quyền 600, owner `deploy`) chỉ có một dòng:

```text
restrict,command="/opt/invoice/infra/prod/scripts/ssh-gate.sh" ssh-ed25519 AAAA... ci-deploy
```

`command=` là forced command: khoá này gõ gì thì sshd cũng chỉ chạy `ssh-gate.sh`. Script này đọc yêu cầu trong `SSH_ORIGINAL_COMMAND` và chỉ cho `deploy <sha 40 ký tự>`, `rollback`, `status`, `backup`, `idle-check`; còn lại trả exit 126. `restrict` tắt port forwarding, agent forwarding và terminal. Vì sao cần: user trong nhóm `docker` gần như có quyền root (mount được `/` vào container), nên giới hạn thật nằm ở forced command, không nằm ở quyền Unix. Thêm một lớp: `deploy.sh` chỉ nhận một trong **20 commit mới nhất** của `origin/main` (theo first-parent), nên lộ khoá cũng không deploy được code của fork, của PR, hay một bản cũ có lỗ hổng đã biết. Quay về bản cũ đi bằng `rollback`. Lộ khoá thì kẻ tấn công vẫn làm được: deploy lại một trong 20 commit đó, rollback, đọc `status`, kéo backup **đã mã hoá**. Xử lý: xoá dòng trong `authorized_keys`, sinh khoá mới, cập nhật secret.

GitHub → Settings:
- **Environments → New environment `production`**, Deployment branches: chỉ `main`. Secret của environment:
  - `DEPLOY_SSH_KEY`: nội dung file `ci-deploy` (khoá riêng)
  - `DEPLOY_KNOWN_HOSTS`: kết quả `ssh-keyscan -t ed25519 <IP VM>`, **so fingerprint** với `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` chạy trên VM trước khi dán (ghim host key: CI không tin máy lạ)
- **Variables** (repository): `DEPLOY_HOST` (IP hoặc tên VM), `DEPLOY_USER` (`deploy`), `DEMO_HOST` (vd. `ten.duckdns.org`). Đặt `DEPLOY_HOST` là job deploy và backup bắt đầu chạy.
- **Packages**: sau lần chạy `Deploy` đầu tiên trên main, mở 3 package `api`, `web`, `ai` (tab Packages của repo) → Package settings → Change visibility → **Public**. Package public thì VM pull không cần token, và GHCR miễn phí.

## 5. Chạy lần đầu
1. Cài Docker Engine từ repo chính thức của Docker cho Ubuntu arm64 (docs.docker.com/engine/install/ubuntu), thêm user của bạn và `deploy` vào nhóm `docker`.
2. Tạo `/opt/invoice/infra/prod/.env` theo bảng biến trong `infra/prod/README.md` (`chmod 600`, owner `deploy`). `DEMO_READ_ONLY=true` đã ghi cứng trong compose; **không** có biến key LLM nào.
3. **Nếu dựng lại từ backup** (máy mới thay máy cũ): khôi phục backup gần nhất **trước** khi deploy (§9). `restore.sh` chỉ chạy trên DB chưa có bảng nào, mà bước 4 (migrate) sẽ tạo bảng.
4. Deploy commit mới nhất của main (image do CI build sẵn, không build trên VM):
   ```bash
   sudo -u deploy /opt/invoice/infra/prod/scripts/deploy.sh deploy "$(git -C /opt/invoice rev-parse origin/main)"
   ```
5. **Nếu là máy đầu tiên** (không có backup): nạp snapshot demo (mục "Dữ liệu demo" trong `infra/prod/README.md`). Không làm cả bước 3 và bước 5.
6. Cron không cần: backup và idle-check chạy từ GitHub Actions (§8, §9).

## 6. Deploy và rollback
Push lên main → workflow `Deploy` (`.github/workflows/deploy.yml`):

1. **build**: 3 image × 2 kiến trúc, mỗi kiến trúc trên runner gốc của nó (`ubuntu-24.04` và `ubuntu-24.04-arm`, miễn phí cho repo public), push lên GHCR theo digest. Trên PR chỉ build, không push.
2. **merge**: ghép 2 digest thành một tag đa kiến trúc `sha-<commit>` (và `main`). VM arm64 tự lấy bản arm64.
3. **deploy**: SSH `deploy <commit>` → `infra/prod/scripts/deploy.sh` trên VM:
   1. kiểm commit nằm trên `origin/main`, checkout commit đó (compose, Caddyfile, realm đi cùng code)
   2. `docker compose pull` image `sha-<commit>`
   3. **chạy migration bằng image mới như một bước riêng** (`compose run --rm migrate`) trong lúc bản cũ vẫn phục vụ. Migration lỗi → dừng, bản cũ không bị đụng
   4. khởi động `ai` trước, rồi phần còn lại (`up -d --wait`). AI đi trước vì API map mã lỗi của AI: mã lỗi mới phải có ở AI trước khi API cần nó (Phát sinh T3.9)
   5. bản mới không healthy → tự khởi động lại bản trước. Không có migration ngược: nhờ expand/contract (§7), schema mới vẫn chạy được với code cũ
4. **smoke**: `https://$DEMO_HOST/api/health` trả 200 qua Caddy, `/auth/admin/` vẫn 404.

Trên VM chỉ một việc chạy tại một thời điểm: deploy, rollback, backup và restore cùng giữ khoá `infra/prod/.deploy/lock` (`flock`). Việc đến sau chờ tối đa 15 phút rồi thoát mã 75. Concurrency của GitHub chỉ xếp hàng trong cùng một workflow, nên vẫn cần khoá này cho trường hợp backup 02:17 trùng lúc deploy, hoặc khi bạn deploy tay.

Hai điều workflow **không** làm, cần biết:
- Không chờ `CI` xanh: push main là deploy. Hãy bật branch protection cho `main` với required checks (`node`, `python`, `schema-drift`, `repo-checks`, `secrets`, `supply-chain`, `integration`, `e2e`, SonarCloud), để chỉ code đã xanh mới vào được main.
- Smoke test đỏ thì **không** tự rollback: `deploy.sh` chỉ tự quay lại bản trước khi healthcheck của container fail. Smoke đỏ mà container healthy (ví dụ Caddy hay chứng chỉ có vấn đề) → xem log job, cần thì `rollback`.

Chạy lại job deploy cho đúng commit đang chạy sẽ không migrate nữa, chỉ `up -d --wait` lại, nên stack bị sập sẽ được dựng lại.

Rollback tay (trên VM hoặc qua khoá CI):
```bash
sudo -u deploy /opt/invoice/infra/prod/scripts/deploy.sh status     # current / previous + image từng service
sudo -u deploy /opt/invoice/infra/prod/scripts/deploy.sh rollback   # về bản trước, schema giữ nguyên
```
Trạng thái nằm ở `infra/prod/.deploy/` (git-ignore). Rollback chỉ về được **một** bản trước; rollback lần nữa là đổi chỗ, tức là đi tới lại bản vừa rời. Muốn về xa hơn: `deploy.sh deploy <sha>` (trong 20 commit mới nhất), miễn là chưa có migration contract nào xoá thứ bản đó cần.

**Migration lỗi trên production:** bản cũ vẫn chạy. Sửa bằng một migration **mới** (không sửa file migration đã chạy: drizzle ghi hash từng file), push main, deploy lại. Một migration hỏng giữa chừng không để lại nửa vời vì drizzle chạy mỗi migration trong transaction.

## 7. Migration expand/contract
Lúc deploy, migration mới chạy khi **code cũ còn đang phục vụ**, và rollback chạy lại code cũ **trên schema mới**. Vì vậy mỗi migration phải để schema dùng được cho cả code bản trước:

- **Expand** (luôn an toàn): thêm bảng, thêm cột cho phép NULL hoặc có DEFAULT, thêm index, thêm giá trị mới.
- **Contract** (chỉ làm khi không còn code nào dùng thứ cũ): xoá cột/bảng, đổi tên, đổi kiểu, `SET NOT NULL`, thêm cột `NOT NULL` không có DEFAULT.

Ví dụ đổi tên cột `invoices.buyer_name` → `invoices.buyer_legal_name`, không làm trong 1 bước (đổi tên 1 bước thì bản cũ đang chạy và bản rollback đều đọc cột không còn tồn tại, lỗi 500 ngay):

| Release | Migration | Code |
|---|---|---|
| 1 (expand) | thêm `buyer_legal_name` NULL, chép dữ liệu từ `buyer_name` | ghi **cả hai** cột, đọc cột cũ |
| 2 | (không có) | đọc và ghi cột mới; cột cũ chỉ còn được ghi để bản 1 rollback được |
| 3 (contract) | xoá `buyer_name`, kèm dòng `-- contract: ...` | không còn nhắc tới cột cũ |

`pnpm check:migrations` (job `repo-checks` của CI) đọc từng câu lệnh trong migration mới hơn `0018` và chặn các câu contract: xoá, đổi tên, đổi kiểu, `SET NOT NULL`, `DROP DEFAULT`, thêm cột `NOT NULL` không DEFAULT (xét **từng** mệnh đề `ADD COLUMN`), siết ràng buộc (`ADD CONSTRAINT`, `CREATE UNIQUE INDEX`), quyền truy cập (bật RLS trên bảng đã có, `ALTER/DROP POLICY`, policy `RESTRICTIVE`, `REVOKE`), view và function (`CREATE OR REPLACE`, `DROP`), xoá dữ liệu (`DELETE`, `TRUNCATE`). Câu lệnh trên bảng vừa tạo trong cùng file hoặc file ngay trước không bị xét (chưa có code nào dùng bảng đó). Muốn đi qua thì đặt `-- contract: <lý do>` ngay trước **câu đó**: mỗi marker chỉ miễn cho một câu.

Giới hạn: cổng đọc chữ SQL, không hiểu nghĩa, nên nó là lưới an toàn chứ không phải bằng chứng. Ví dụ nó không biết một `UPDATE` có ghi đè dữ liệu bản cũ cần hay không, và không thấy được ranh giới release. Marker là lời khẳng định của người viết, nên reviewer phải kiểm bản đang chạy trên production thật sự không còn dùng thứ bị xoá hay bị siết.

## 8. Tránh bị thu hồi vì "idle"
Oracle có thể thu hồi máy Always Free nếu trong 7 ngày **cả ba** điều kiện đều đúng: CPU p95 < 20%, mạng < 20%, RAM < 20% (riêng A1). Demo chỉ-xem ít truy cập nên CPU và mạng gần như chắc chắn dưới 20%; RAM là điều kiện duy nhất giữ máy.

Đo thực tế (diễn tập T4.7, `docker stats`): cả stack khi rảnh chỉ dùng ~1,1 GB (≈ 9% của 12 GB). Vì vậy Keycloak chạy với heap cố định 2 GB, chạm trước toàn bộ khi khởi động (`JAVA_OPTS_KC_HEAP=-Xms2g -Xmx2g -XX:+AlwaysPreTouch`): heap cố định là cấu hình JVM production thường dùng, và đưa tổng container lên ~2,8 GB (≈ 23%), chưa tính hệ điều hành.

Kiểm tra hằng ngày: workflow `Backup` gọi `idle-check` qua SSH (`infra/prod/scripts/idle-check.sh`). RAM đang dùng (`MemTotal − MemAvailable`) < 22% → exit 1, run đỏ, GitHub gửi email cho bạn. CPU: mỗi lần chạy lưu bộ đếm `/proc/stat`, in trung bình 7 lần gần nhất và cảnh báo (không fail) khi < 20%. Lý do không fail: với demo này CPU thấp là bình thường, RAM đủ giữ máy; còn trung bình thấp không nói được gì về p95. Khi idle-check đỏ: `docker stats --no-stream` xem Keycloak còn heap 2 GB không (container có bị khởi động lại với cấu hình khác không).

**Lưu ý: GitHub tự tắt workflow `schedule` sau 60 ngày repo public không có hoạt động.** Khi đó cả backup lẫn idle-check ngừng chạy mà không có email nào, đúng lúc demo dễ bị coi là idle nhất. Mỗi tháng mở tab Actions một lần: workflow `Backup` có badge "disabled" thì bấm Enable, và kiểm pre-release `db-backups` có bản của hôm qua.

## 9. Backup và khôi phục
**Backup** (`infra/prod/backup/backup.sh`, workflow `Backup` chạy 02:17 giờ Việt Nam): `pg_dump -Fc` DB `invoice`, bảng đếm dòng từng bảng, tar volume file (`appdata`), manifest có sha256. Tất cả được mã hoá bằng `age` **trên VM** tới khoá công khai trong `infra/prod/backup/recipients.txt`, rồi chỉ bản mã hoá đi qua SSH. Workflow kiểm file bắt đầu bằng header `age-encryption.org/v1` rồi mới upload lên pre-release `db-backups` của repo, giữ 14 bản (RPO 24 giờ, NFR-14). DB `keycloak` không backup: realm import lại từ file trong repo, user demo nằm trong realm.

Vì sao kéo từ Actions mà không cho VM tự đẩy: muốn tự đẩy thì VM phải giữ một token ghi release sống lâu, chiếm được VM là sửa được backup. Kéo từ Actions thì VM chỉ giữ khoá công khai, còn token ghi là `GITHUB_TOKEN` của run, hết hạn khi job xong.

**Khoá:** `age-keygen -o ~/.config/invoice-backup/age-key.txt` trên laptop, dán dòng `Public key: age1...` vào `recipients.txt`, commit. Vì `recipients.txt` nằm trong repo, ai merge được vào main là đổi được người nhận, và backup sau đó sẽ mã hoá cho khoá của họ rồi đăng lên release public. Với dữ liệu tổng hợp thì chấp nhận được, nhưng mỗi PR đụng file này phải được đọc kỹ. Khoá riêng **không** lên VM, không vào repo. Giữ 2 bản (laptop + một nơi ngoài máy, ví dụ trình quản lý mật khẩu). Mất khoá riêng là mất mọi backup.

**Khôi phục** vào stack **trống** (máy mới, hoặc sau `docker compose down -v`):
```bash
cd /opt/invoice/infra/prod
gh release download db-backups --pattern 'invoice-*.age' --dir /tmp/restore   # hoặc tải trên web
ls /tmp/restore                                                            # chọn bản mới nhất
# copy khoá riêng lên tạm, xoá ngay sau khi xong
IMAGE_TAG=sha-$(git rev-parse origin/main) ./backup/restore.sh /tmp/restore/<file>.age ~/age-key.txt
shred -u ~/age-key.txt
sudo -u deploy ./scripts/deploy.sh deploy "$(git rev-parse origin/main)"   # migrate đặt mật khẩu role, áp migration mới hơn backup
```
`restore.sh` kiểm từng bước: sha256 của dump và file khớp manifest; DB `invoice` phải chưa có bảng nào (có rồi thì từ chối); tạo role `invoice_app` (dump không chứa role); `pg_restore` trong **một** transaction, dừng ở lỗi đầu tiên; số dòng từng bảng khớp bảng đếm lúc backup; giải nén file vào volume.

## 10. Dựng lại máy mới trong < 1 giờ (RTO, NFR-14)
| Bước | Việc | Thời gian ước tính |
|---|---|---|
| 1 | Tạo VM (§1), mở cổng (§2) | 15 phút (không tính chờ capacity) |
| 2 | Cài Docker, git, age; user `deploy`, clone (§4, §5.1) | 10 phút |
| 3 | `authorized_keys` cho khoá CI; cập nhật `DEPLOY_HOST`, `DEPLOY_KNOWN_HOSTS` trên GitHub (máy mới có host key mới) | 5 phút |
| 4 | `.env` từ bản sao bạn giữ ngoài server (§5.2) | 2 phút |
| 5 | Khôi phục backup mới nhất (§9) | 5 phút |
| 6 | `deploy.sh deploy <sha main>` (§5.3); lần đầu kéo image ~1–2 GB | 10 phút |
| 7 | Trỏ DuckDNS về IP mới, chờ Caddy xin chứng chỉ | 5 phút |

Thời gian đo được khi diễn tập: `docs/learning/T7.5-task-notes.md`. Không dựng lại được (không có capacity) → video demo + repo, README ghi rõ.

## 11. Diễn tập trên laptop
Hai mức:

- **Stack production trên laptop** (từ T4.7): mục "Diễn tập" trong `infra/prod/README.md`.
- **Cả đường SSH deploy** (T7.5): `infra/prod/rehearsal-vm/` là một "VM" giả (container có sshd, git, age, Docker CLI, user `deploy` sau forced command), điều khiển Docker của laptop qua socket. Repo clone phải được mount **cùng đường dẫn** như trên laptop, vì compose phân giải đường dẫn bind mount trong container còn Docker của laptop tìm đường dẫn đó trên laptop:
  ```bash
  docker build -t invoice-rehearsal-vm infra/prod/rehearsal-vm
  docker run -d --name rehearsal-vm -p 127.0.0.1:2222:22 -e REPO_DIR=<clone> \
    -v <clone>:<clone> -v /var/run/docker.sock:/var/run/docker.sock \
    -v <ci-deploy.pub>:/run/rehearsal/ci_key.pub:ro -v <file biến>:/run/rehearsal/vars:ro \
    invoice-rehearsal-vm
  ssh -i <ci-deploy> -p 2222 deploy@127.0.0.1 "deploy <sha>"   # đúng lệnh job deploy dùng
  ```
  File biến là các dòng `KEY=value` (thay cho `infra/prod/.env`), đưa vào phiên SSH qua `/etc/environment`. Image lấy từ GHCR, hoặc từ một registry local (`IMAGE_REGISTRY=localhost:5000/...` trong file biến) khi muốn diễn tập trước khi merge.

## 12. Quản trị Keycloak, đổi realm
**Quản trị:** console admin không public (Caddy trả 404) và `KC_HOSTNAME` cố định ở URL public, nên mở console qua SSH tunnel cũng bị chuyển hướng về URL public. Quản trị bằng `kcadm.sh` ngay trong container, bằng admin tạm của lần khởi động đầu:
```bash
cd /opt/invoice/infra/prod
docker compose -f compose.prod.yaml exec -it keycloak /opt/keycloak/bin/kcadm.sh config credentials \
  --config /tmp/kcadm.config --server http://localhost:8080/auth --realm master --user <KEYCLOAK_ADMIN>   # hỏi mật khẩu
docker compose -f compose.prod.yaml exec keycloak /opt/keycloak/bin/kcadm.sh get realms/invoice \
  --config /tmp/kcadm.config --fields realm,enabled
```
Đã kiểm ở diễn tập T7.5 (trả `"enabled" : true`). Phiên đăng nhập của `kcadm` nằm trong `/tmp` của container, mất khi container khởi động lại.

**Đổi realm production:** realm chỉ được import khi DB `keycloak` trống. Sau khi sửa `infra/keycloak/realm-invoice.json`:
1. `node infra/prod/keycloak/build-realm.mjs` trên laptop, commit, deploy như thường.
2. Trên VM, dựng lại DB Keycloak (mất phiên đăng nhập đang mở, không mất dữ liệu hoá đơn):
   ```bash
   cd /opt/invoice/infra/prod
   docker compose -f compose.prod.yaml stop keycloak
   docker compose -f compose.prod.yaml exec postgres psql -U postgres -d postgres \
     -c 'DROP DATABASE keycloak' -c 'CREATE DATABASE keycloak OWNER keycloak'
   docker compose -f compose.prod.yaml up -d --wait keycloak
   ```
