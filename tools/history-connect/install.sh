# Reads the packaged write_coink_bundle function from the same SSH input stream.
set -efu
umask 077

fail() { printf '%s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = Linux ] || fail 'The recorder server must run Linux.'
command -v systemctl >/dev/null && command -v loginctl >/dev/null || fail 'This installer requires systemd and systemd-logind on the Linux server.'
command -v base64 >/dev/null && command -v flock >/dev/null && command -v tar >/dev/null && command -v gzip >/dev/null || fail 'Install base64, flock, tar and gzip.'
[ "$(loginctl show-user "$(id -u)" --property=Linger --value 2>/dev/null || true)" = yes ] ||
    fail 'The login user needs systemd lingering to keep recording after SSH closes. Ask the administrator to enable it with loginctl enable-linger USER, then reconnect.'
systemctl --user show-environment >/dev/null 2>&1 || fail 'The systemd user manager is unavailable. Reconnect with a normal Linux SSH login after lingering is enabled.'
node_path=$(command -v node || true)
case "$node_path" in /*) ;; *) fail 'Install Node.js 24.14 or newer on the server and make node available on the non-interactive SSH PATH.' ;; esac
"$node_path" -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 24 || (major === 24 && minor >= 14) ? 0 : 1)' ||
    fail 'Node.js 24.14 or newer is required on the server.'

install_home=$(cd "$HOME" && pwd -P) || fail 'Cannot resolve the Linux home directory.'
share="$install_home/.local/share"
base="$share/coink-liquidity-history"
unit_dir="$install_home/.config/systemd/user"
unit_name=coink-liquidity-history.service
unit="$unit_dir/$unit_name"
marker='# Managed by Coink-History'

for owned_path in "$install_home/.local" "$share" "$base" "$base/install.lock" "$install_home/.config" "$install_home/.config/systemd" "$unit_dir" "$unit" \
    "$base/data" "$base/data/runtime"; do
    [ ! -L "$owned_path" ] || fail "Refusing to write through a symbolic link at $owned_path."
done

if [ -e "$base" ]; then
    [ -d "$base" ] && [ ! -L "$base/.coink-managed" ] && grep -Fxq -- "$marker" "$base/.coink-managed" ||
        fail "Existing directory is not managed by Coink: $base"
else
    mkdir -p -- "$share"
    mkdir -- "$base"
    printf '%s\n' "$marker" > "$base/.coink-managed"
fi
exec 9> "$base/install.lock"
flock -n 9 || fail 'A Coink recorder installation is already running for this user.'

had_unit=0
if [ -e "$unit" ]; then
    [ -f "$unit" ] && grep -Fxq -- "$marker" "$unit" || fail "Existing service file is not managed by Coink: $unit"
    had_unit=1
fi

previous=
if [ -L "$base/current" ]; then
    previous=$(readlink -- "$base/current")
    case "$previous" in
        release.*) suffix=${previous#release.}; case "$suffix" in ''|*[!A-Za-z0-9]*) fail 'Invalid Coink release link.' ;; esac ;;
        *) fail 'Invalid Coink release link.' ;;
    esac
    [ -d "$base/$previous" ] && [ ! -L "$base/$previous" ] || fail 'Invalid Coink release directory.'
elif [ -e "$base/current" ]; then
    fail 'The expected Coink release link is occupied.'
fi

mkdir -p -- "$unit_dir"
fresh=$(mktemp -d "$base/release.XXXXXXXX")
fresh_name=${fresh##*/}
unit_tmp=
created_unit=0

remove_release() {
    case "$1" in "$base"/release.*) tail=${1#"$base"/release.} ;; *) return 1 ;; esac
    case "$tail" in ''|*[!A-Za-z0-9]*) return 1 ;; esac
    [ ! -L "$1" ] && [ -d "$1" ] || return 1
    [ ! -L "$1/data" ] || rm -f -- "$1/data"
    rm -rf -- "$1/build" "$1/node_modules" "$1/dist"
    rm -f -- "$1/package.json" "$1/LICENSE" "$1/bundle.tar.gz" "$1/node" "$1/run.sh" "$1/active"
    rmdir -- "$1" 2>/dev/null || true
}

cleanup() {
    status=$?
    trap - EXIT HUP INT TERM
    set +e
    [ -z "$unit_tmp" ] || rm -f -- "$unit_tmp"
    if [ "$status" != 0 ] && [ "$(readlink -- "$base/current" 2>/dev/null)" = "$fresh_name" ]; then
        if [ -n "$previous" ]; then
            ln -s -- "$previous" "$fresh/active" && mv -Tf -- "$fresh/active" "$base/current" && systemctl --user restart "$unit_name"
        else
            systemctl --user disable --now "$unit_name"
            rm -f -- "$base/current"
        fi
    fi
    if [ "$status" != 0 ] && [ "$created_unit" = 1 ] && [ ! -e "$base/current" ]; then
        rm -f -- "$unit"
        systemctl --user daemon-reload
    fi
    if [ "$(readlink -- "$base/current" 2>/dev/null)" != "$fresh_name" ]; then remove_release "$fresh"; fi
    exit "$status"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

write_coink_bundle > "$fresh/bundle.tar.gz" || fail 'Could not decode the recorder bundle.'
tar -xzf "$fresh/bundle.tar.gz" --no-same-owner -C "$fresh" || fail 'Could not unpack LiquidityMapperFast.'
rm -f -- "$fresh/bundle.tar.gz"
"$node_path" --check "$fresh/build/node/server/main.mjs" || fail 'The recorder bundle failed the Node.js syntax check.'
[ -f "$fresh/dist/index.html" ] && [ -f "$fresh/node_modules/ws/package.json" ] || fail 'Incomplete LiquidityMapperFast bundle.'
mkdir -p -- "$base/data"
ln -s -- "$base/data" "$fresh/data"
ln -s -- "$node_path" "$fresh/node"
cat > "$fresh/run.sh" <<'COINK_RUNNER'
set -eu
base="$HOME/.local/share/coink-liquidity-history"
release=$(cd "$base/current" && pwd -P)
cd "$release"
export PORT=18762 ENABLE_LIVE_FEEDS=true CANDLE_INTERVAL=1m HYPERTRACKER_MODE=disabled
unset HISTORY_DB HLM_ALLOWED_HOSTS ENABLE_HYPERTRACKER HYPERTRACKER_API_KEY
exec "$release/node" --v8-pool-size=0 --concurrent-marking-max-worker-num=0 build/node/server/main.mjs
COINK_RUNNER

if [ "$had_unit" = 0 ]; then
    unit_tmp=$(mktemp "$unit_dir/.coink-liquidity-history.XXXXXXXX")
    cat > "$unit_tmp" <<'COINK_SERVICE'
# Managed by Coink-History
[Unit]
Description=Coink - LiquidityMapperFast BTC history

[Service]
Type=exec
ExecStart=/bin/sh "%h/.local/share/coink-liquidity-history/current/run.sh"
WorkingDirectory=%h/.local/share/coink-liquidity-history
Restart=on-failure
RestartSec=10s
NoNewPrivileges=true
UMask=0077

[Install]
WantedBy=default.target
COINK_SERVICE
    mv -T -- "$unit_tmp" "$unit"
    unit_tmp=
    created_unit=1
fi

ln -s -- "$fresh_name" "$fresh/active"
mv -Tf -- "$fresh/active" "$base/current"

check_recorder() {
    "$node_path" --input-type=module - <<'COINK_HEALTH'
import { setTimeout } from 'node:timers/promises';
for (let attempt = 0; attempt < 60; attempt++) {
    try {
        const response = await fetch('http://127.0.0.1:18762/api/health', {
            redirect: 'error', signal: AbortSignal.timeout(500),
        });
        if (response.ok) {
            const health = await response.json();
            if (health.ok === true && health.service === 'liquidity-mapper-fast-local' && health.mode === 'live-capable') process.exit(0);
        }
    } catch { /* The service may still be starting. */ }
    await setTimeout(250);
}
process.exitCode = 1;
COINK_HEALTH
}

if systemctl --user daemon-reload && systemctl --user enable "$unit_name" && systemctl --user restart "$unit_name" &&
    check_recorder && systemctl --user is-active --quiet "$unit_name"; then
    if [ -n "$previous" ]; then remove_release "$base/$previous"; fi
    printf 'LiquidityMapperFast is running for BTC. Archive: %s/data/runtime/\n' "$base"
    exit 0
fi

fail 'The recorder could not start on local port 18762. Check journalctl --user -u coink-liquidity-history.service for details.'
