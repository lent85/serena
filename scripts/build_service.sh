#!/usr/bin/env bash
set -euo pipefail

usage() {
    echo "Usage: bash scripts/build_service.sh [--no-hub-service]"
    echo "Build and install this workspace with uv, optionally enabling the per-user Dashboard Hub service."
}

hub_service=1
case "${1:-}" in
    '') ;;
    --no-hub-service) hub_service=0 ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
esac
if (( $# > 1 )); then usage >&2; exit 2; fi

if [[ $(uname -s) != Linux ]]; then
    echo "This script requires Linux." >&2
    exit 1
fi
for command in uv python3; do
    if ! command -v "$command" >/dev/null 2>&1; then
        echo "Required command not found: $command" >&2
        exit 1
    fi
done
if (( hub_service )) && ! systemctl --user show-environment >/dev/null 2>&1; then
    echo "systemd user manager is unavailable. Log in with a user session or use --no-hub-service." >&2
    exit 1
fi

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
build_dir=$(mktemp -d "${TMPDIR:-/tmp}/serena-wheel.XXXXXXXX")
trap 'rm -rf -- "$build_dir"' EXIT
unit_name=serena-dashboard-hub.service
unit_dir=${XDG_CONFIG_HOME:-"$HOME/.config"}/systemd/user

echo "==> Building wheel from $repo_root"
uv build --wheel --out-dir "$build_dir" "$repo_root"
shopt -s nullglob
wheels=("$build_dir"/serena_agent-*.whl)
if (( ${#wheels[@]} != 1 )); then
    echo "Expected exactly one Serena wheel, found ${#wheels[@]}." >&2
    exit 1
fi

if (( hub_service )); then
    echo "==> Stopping the managed Dashboard Hub, if running"
    if systemctl --user is-active --quiet "$unit_name"; then
        systemctl --user stop "$unit_name"
    fi
    # Do not replace or terminate an unrelated process or a Hub started by an MCP client.
    if ! python3 - <<'PY'
import socket
import sys

with socket.socket() as sock:
    try:
        sock.bind(("127.0.0.1", 24224))
    except OSError as exc:
        print(f"Port 127.0.0.1:24224 is unavailable: {exc}", file=sys.stderr)
        sys.exit(1)
PY
    then
        echo "Stop the existing Hub or resolve the port conflict, then rerun this script." >&2
        exit 1
    fi
fi

echo "==> Installing the workspace wheel as the user uv tool"
echo "Existing MCP sessions may continue using the previous installation; reconnect them after updating."
uv tool install --force --reinstall-package serena-agent --compile-bytecode "${wheels[0]}"
tool_dir=$(uv tool dir)
bin_dir=$(uv tool dir --bin)
serena="$bin_dir/serena"
tool_python="$tool_dir/serena-agent/bin/python"
"$serena" --version
"$tool_python" -c 'import serena; print("Package:", serena.__file__)'

if (( hub_service )); then
    echo "==> Configuring the systemd user service"
    mkdir -p -- "$unit_dir"
    "$tool_python" - "$unit_dir/$unit_name" "$serena" <<'PY'
import os
import pathlib
import sys

unit_path = pathlib.Path(sys.argv[1])
serena = sys.argv[2]

def quote(value: str, *, command: bool = False) -> str:
    if any(c in value for c in "\n\r\x00"):
        raise ValueError("systemd unit values cannot contain newlines or NUL")
    value = value.replace("%", "%%").replace("\\", "\\\\").replace('"', '\\"')
    if command:
        value = value.replace("$", "$$")
    return f'"{value}"'

environment = [f'Environment={quote("PATH=" + os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"))}']
if os.environ.get("SERENA_HOME"):
    environment.append(f'Environment={quote("SERENA_HOME=" + os.environ["SERENA_HOME"])}')
unit = "\n".join([
    "[Unit]",
    "Description=Serena persistent Dashboard Hub",
    "",
    "[Service]",
    "Type=simple",
    *environment,
    f"ExecStart={quote(serena, command=True)} dashboard-hub --persist --no-tray --no-pywebview",
    "Restart=on-failure",
    "RestartSec=2",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
])
temp = unit_path.with_suffix(".tmp")
temp.write_text(unit, encoding="utf-8")
temp.replace(unit_path)
PY
    systemctl --user daemon-reload
    systemctl --user enable --now "$unit_name"

    echo "==> Checking Hub health"
    healthy=0
    for ((i=0; i<30; i++)); do
        if systemctl --user is-active --quiet "$unit_name" && "$tool_python" - 2>/dev/null <<'PY'
import json
import urllib.request

with urllib.request.urlopen("http://127.0.0.1:24224/health", timeout=1) as response:
    health = json.load(response)
    assert health.get("status") == "alive" and health.get("hub") is True
PY
        then
            healthy=1
            break
        fi
        sleep 0.5
    done
    if (( ! healthy )); then
        echo "Dashboard Hub failed its health check. Inspect: journalctl --user -u $unit_name -n 100" >&2
        exit 1
    fi
    echo "Dashboard: http://127.0.0.1:24224/dashboard/"
else
    echo "Dashboard Hub service installation skipped."
fi
echo "Serena installation complete: $serena"
