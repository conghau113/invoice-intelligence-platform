# ADR 0010: Hosting: local development, public demo on Oracle Cloud Always Free (ARM)

- Status: Accepted — owner approved card verification on 2026-10-12; fallback branch in effect since 2026-11-10 (no VM, see updates)
- Date: 2026-10-11

## Context
Constraint: zero monetary cost. The demo needs Keycloak (~0.75–1 GB RAM), Postgres, Redis, three app processes (~2.5–3 GB total). Options checked on 2026-10-11/12: Azure free account = $200 for 30 days + 12 months of 1 GB burstable VMs (insufficient, card required, risk of charges after 12 months); Azure for Students requires full-time student status (owner not eligible); Hetzner ~€4.5/month (paid); Oracle Always Free A1 = 2 OCPU / 12 GB ARM for the life of the account (cut from 4/24 on 2026-06-15 without announcement), card verification at sign-up, capacity not guaranteed, idle instances may be reclaimed.

## Options considered
1. Local only + video
2. Oracle Always Free A1 + DuckDNS + Caddy
3. Hetzner VPS (paid)
4. Azure free account
5. Kubernetes on any of the above

## Decision criteria
- Monetary cost (must be 0)
- Fits memory budget
- Operational learning
- Resilience to provider changes

## Decision
Develop locally (WSL2 + Docker). From M4, run a read-only public demo on one Oracle Always Free A1 VM (Ubuntu, Docker Compose, Caddy with Let's Encrypt, DuckDNS subdomain, images built for linux/arm64). Never upgrade the account to Pay-As-You-Go without the owner's approval. Keep infrastructure as code, daily encrypted backups outside Oracle, and a rebuild runbook. If no capacity or the VM is lost, rebuild or fall back to a recorded video demo.

## Consequences
- + €0 with ~4× the memory the stack needs
- + Realistic ops skills (TLS, firewall, backups, multi-arch images)
- − Capacity and terms are not guaranteed; single VM, no autoscaling
- − ARM requires multi-arch images

## Revisit when
Oracle changes Always Free terms, reclaims the VM repeatedly, or the owner approves a paid option.

## Update 2026-11-10 (T4.7)
Oracle Free Tier sign-up was refused twice ("an error occurred while creating your account") although the card verified; no reason is given. The owner decided not to deploy a public demo for now: the production stack (`infra/prod/`) runs locally when needed, and the hosting choice is made again in T7.5 (Oracle if sign-up succeeds, otherwise a paid VPS through a new ADR). This decision stays Accepted for Oracle; no alternative is adopted yet.

## Update 2026-11-29 (T7.5)
Still no VM; the owner chose to make delivery ready and rehearse it locally rather than pick another host. CI builds the images for amd64 and arm64 on native GitHub runners (free for public repositories) and pushes them to GHCR; the deploy and backup jobs run once the repository variable `DEPLOY_HOST` names a machine. Runbook: `docs/setup/ORACLE.md`. The decision stays Accepted for Oracle; nothing in the delivery path is Oracle-specific apart from the idle-reclaim check, so any Ubuntu VM with Docker would do if the hosting choice changes.

## Update 2026-12-13 (T8.2): status
Still no VM at the end of M7. The decision itself already names what to do in that case: *"If no capacity or the VM is lost, rebuild or fall back to a recorded video demo."* That branch is the one in effect, so this ADR stays Accepted and is not superseded: nothing new was decided, and the owner chose twice (T4.7, T7.5) to keep Oracle as the target rather than adopt another host. In practice:
- the public demo is the recorded video (T8.3); the production stack runs only on the local rehearsal (`infra/prod/compose.rehearsal.yaml`);
- delivery is ready for any Ubuntu VM with Docker: CI builds amd64 and arm64 images to GHCR, and the deploy and backup jobs start once `DEPLOY_HOST` is set (T7.5, runbook `docs/setup/ORACLE.md`);
- a paid VPS, or a second free provider, would need a new ADR that supersedes this one.
