# syntax=docker/dockerfile:1
# A stand-in for the demo VM, for rehearsing the SSH deploy on a laptop (T7.5; there is no VM
# yet, T4.7). Not used in production. It has what the runbook installs on the real machine
# (sshd, git, age, the Docker CLI with compose) and the same `deploy` user behind the forced
# command; containers it starts run on the laptop's Docker, reached through the mounted socket.
# Usage: docs/setup/ORACLE.md §11 ("Diễn tập").
FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl gnupg openssh-server git age \
  && install -m 0755 -d /etc/apt/keyrings \
  && curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc \
  && echo "deb [signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian bookworm stable" \
    > /etc/apt/sources.list.d/docker.list \
  && apt-get update \
  && apt-get install -y --no-install-recommends docker-ce-cli docker-compose-plugin \
  && rm -rf /var/lib/apt/lists/*

# Same hardening as the runbook's 99-hardening.conf; keys only, no root, and the user environment
# file is read so the rehearsal can give the stack its secrets without a .env file.
RUN useradd --create-home --shell /bin/bash deploy \
  && mkdir -p /run/sshd /home/deploy/.ssh \
  && chmod 700 /home/deploy/.ssh && chown deploy:deploy /home/deploy/.ssh \
  && printf '%s\n' 'PasswordAuthentication no' 'KbdInteractiveAuthentication no' \
    'PermitRootLogin no' 'PermitUserEnvironment no' > /etc/ssh/sshd_config.d/99-hardening.conf

COPY --chmod=0755 entrypoint.sh /usr/local/bin/entrypoint.sh
EXPOSE 22
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
