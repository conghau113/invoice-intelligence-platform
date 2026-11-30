#!/bin/sh
# Rehearsal VM start-up (see Dockerfile). Mounted by the rehearsal:
#   /run/rehearsal/ci_key.pub   public half of the throw-away CI deploy key
#   /run/rehearsal/vars         KEY=value lines: the stack's variables (what infra/prod/.env holds
#                               on the server), given to SSH sessions through /etc/environment
#   /var/run/docker.sock        the laptop's Docker
#   REPO_DIR                    the repository clone, mounted at the same path as on the laptop:
#                               compose resolves bind-mount paths here and the laptop's Docker
#                               looks them up on the laptop
set -eu
: "${REPO_DIR:?}"

ssh-keygen -A >/dev/null

# The `docker` group gets the socket's group id, as on the server (docker group = root-equivalent;
# ORACLE.md §4 explains why the forced command is the real limit).
gid="$(stat -c %g /var/run/docker.sock)"
if ! getent group "$gid" >/dev/null; then groupadd --gid "$gid" docker-host; fi
usermod -aG "$(getent group "$gid" | cut -d: -f1)" deploy

# Same line as the runbook's authorized_keys entry.
printf 'restrict,command="%s/infra/prod/scripts/ssh-gate.sh" %s\n' \
  "$REPO_DIR" "$(cat /run/rehearsal/ci_key.pub)" >/home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

# Read by pam_env (as root) when an SSH session opens, so the file itself can stay root-only.
install -m 600 /run/rehearsal/vars /etc/environment

exec /usr/sbin/sshd -D -e
