# Build and run the local Serena Dashboard Hub on Ubuntu

This workflow installs a wheel built from the current checkout as the current user's `uv` tool.
It also creates a per-user systemd service for the persistent Dashboard Hub. The hub manages
dashboard instances; it does not start MCP sessions. VS Code or another MCP client starts those.

## Prerequisites

- Linux with Bash, Python 3, `uv`, and a working `systemd --user` manager.
- The prerequisites for the language servers you use; see the language support documentation.
- Open this repository as the VS Code workspace. Use a checkout or copy containing all of these
  changes, including `.vscode/launch.json` and `scripts/build_service.sh`.

Confirm that `uv --version` and `systemctl --user show-environment` work in the VS Code terminal.
Install uv as described in [Installation](010_installation.md) if necessary. A user session is
normally required for systemd's user manager. The script does not require `sudo`.

## Build and install

In VS Code, open **Run and Debug**, select **Serena: Build & Update Service (Linux)**, and run it.
Alternatively, run this from the repository root:

```bash
bash scripts/build_service.sh
```

The script builds a wheel in a temporary directory, replaces the current user's `serena-agent` uv
tool, installs a user service, starts it, and checks its health. Re-run it after code changes.
Existing MCP sessions may still use the earlier installation: reconnect or reload them after updating.
Avoid updating while those sessions are performing work.

The script stops its own managed Hub before updating. If another process already occupies
`127.0.0.1:24224`, it stops and reports the conflict instead of terminating that process. For example,
if a previously started Serena MCP session launched an unmanaged Hub, close the session and stop
that Hub before rerunning. Inspect the port owner with `ss -lptn 'sport = :24224'`.

To install the wheel without changing or starting the Hub service:

```bash
bash scripts/build_service.sh --no-hub-service
```

## Verify and operate

```bash
systemctl --user status serena-dashboard-hub.service
journalctl --user -u serena-dashboard-hub.service -n 100 --no-pager
curl http://127.0.0.1:24224/health
```

Open <http://127.0.0.1:24224/dashboard/> on the Ubuntu machine. The service runs headlessly,
without a tray icon. On a remote machine, forward the loopback port through SSH, for example
`ssh -L 24224:127.0.0.1:24224 user@ubuntu-host`, then open the URL locally.

The unit is enabled for the current user's systemd session. If it must start at boot and keep
running without a login, configure user lingering on that Ubuntu machine according to its
administration policy. To stop or disable the service:

```bash
systemctl --user stop serena-dashboard-hub.service
systemctl --user disable --now serena-dashboard-hub.service
```

The generated unit captures the installer's `PATH` and, when set, `SERENA_HOME`. Run the installer
again if those values or the `uv` tool location change. Use a consistent `SERENA_HOME` for the Hub
and the MCP client; the default is `~/.serena`. Configure the MCP client to run the installed
`serena` executable, rather than a different `uvx` or repository installation, if you want to test
this exact build. Find the installed executable with `uv tool dir --bin`.
