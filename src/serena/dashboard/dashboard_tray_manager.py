# SPDX-License-Identifier: GPL-3.0-or-later

import concurrent.futures
import json
import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any, Optional

import psutil
import requests
from filelock import FileLock
from flask import Flask, Response, redirect, request, send_from_directory
from PIL import Image
from sensai.util import logging

from serena.config.serena_paths import SerenaPaths
from serena.constants import SERENA_DASHBOARD_DIR, SerenaPorts
from serena.dashboard.dashboard_viewer import SerenaDashboardViewer, open_url_in_browser
from serena.util.gui import system_has_usable_display
from serena.util.tray import create_tray_icon

if TYPE_CHECKING:
    import pystray

log = logging.getLogger(__name__)

# disable Werkzeug's request logging to avoid cluttering output
logging.getLogger("werkzeug").setLevel(logging.WARNING)


@dataclass
class TrayManagedInstance:
    """A registered Serena dashboard instance managed by the single-window hub."""

    port: int
    """the port on which the dashboard API is listening"""

    parent_process: psutil.Process
    """the process of the Serena agent owning this dashboard instance"""

    dashboard_url: str
    """the full URL to the dashboard frontend"""

    project: str | None
    """the name of the active project, or None if no project is activated"""

    started_at: str
    """ISO 8601 timestamp of when the agent instance was started"""

    project_path: str | None = None
    """the root path of the active project, or None if no project is activated"""

    last_state: str = "idle"
    """last observed execution state ('running', 'error', or 'idle')"""

    last_is_running: bool = False
    """whether a task was running or queued at the last status check"""

    last_active_task_name: str | None = None
    """name of the active or queued task at the last status check"""

    last_queued_count: int = 0
    """number of active/queued tasks at the last status check"""

    last_execution_succeeded: bool | None = None
    """whether the last logged task succeeded, or None if unknown"""


class SerenaDashboardTrayManager:
    """
    Singleton process acting as the single-window dashboard hub and optional system tray manager
    for all running Serena instances.

    Runs a Flask backend on a fixed port that serves the unified tabbed dashboard frontend,
    aggregates live status across all registered instances, and proxies per-project API calls.
    Only one dashboard window (browser tab or pywebview window) is opened across all instances.
    """

    DEBUG = False

    PORT = SerenaPorts.TRAY_MANAGER_PORT

    HOST = "127.0.0.1"
    """listen address (local only)"""

    TRUSTED_HOSTS = ["localhost", "127.0.0.1"]

    ALIVE_CHECK_INTERVAL_SECONDS = 3
    """interval in seconds between alive checks of registered instances"""

    CLIENT_ACTIVE_TTL_SECONDS = 5.0
    """time window within which a polling frontend client is considered active"""

    BROWSER_LAUNCH_COOLDOWN_SECONDS = 8.0
    """cooldown after opening a browser window to avoid duplicate windows from concurrent agent startups"""

    def __init__(
        self,
        *,
        enable_tray: bool = True,
        use_pywebview: bool = False,
        start_minimized: bool = False,
        persist: bool = False,
    ) -> None:
        """
        NOTE: This constructor is also called in `ensure_running` via string execution.

        :param enable_tray: whether to display a system tray icon
        :param use_pywebview: whether to host the single unified dashboard inside a pywebview window
        :param start_minimized: whether a pywebview window should start minimized
        :param persist: whether to keep the hub running when no Serena instances are connected
        """
        self._instances: dict[int, TrayManagedInstance] = {}
        self._lock = threading.Lock()
        self._tray_icon: Optional["pystray.Icon"] = None
        self._alive_check_use_pid = True
        self._enable_tray = enable_tray
        self._use_pywebview = use_pywebview
        self._start_minimized = start_minimized
        self._persist = persist
        self._viewer: SerenaDashboardViewer | None = None
        self._active_clients: dict[str, float] = {}
        self._last_browser_launch_at: float = 0.0
        self._startup_open_requested = False
        self._focus_request_seq: int = 0
        self._focus_request_port: int | None = None
        self._shutdown_event = threading.Event()
        self._http_server: Any = None
        self._app = Flask(self.__class__.__name__)
        self._app.config["TRUSTED_HOSTS"] = self.TRUSTED_HOSTS
        self._setup_routes()

    @classmethod
    def get_dashboard_url(cls) -> str:
        """
        :return: the unified hub dashboard URL
        """
        return f"http://{cls.HOST}:{cls.PORT}/dashboard/"

    def _record_client_seen(self, client_id: str | None) -> None:
        if not client_id:
            return
        now = time.monotonic()
        with self._lock:
            self._active_clients[client_id] = now

    def _fetch_instance_status(self, port: int) -> dict[str, Any] | None:
        try:
            resp = requests.get(f"http://{self.HOST}:{port}/instance_status", timeout=0.5)
            if resp.status_code == 200:
                return resp.json()
        except Exception:
            pass
        return None

    def _setup_routes(self) -> None:
        @self._app.route("/")
        def redirect_to_dashboard() -> Response:
            return redirect("/dashboard/")  # type: ignore[return-value]

        @self._app.route("/dashboard/")
        def serve_dashboard_index() -> Response:
            return send_from_directory(SERENA_DASHBOARD_DIR, "index.html")

        @self._app.route("/dashboard/<path:filename>")
        def serve_dashboard_static(filename: str) -> Response:
            return send_from_directory(SERENA_DASHBOARD_DIR, filename)

        @self._app.route("/health", methods=["GET"])
        def health() -> dict[str, Any]:
            return {"status": "alive", "hub": True}

        @self._app.route("/register", methods=["POST"])
        def register() -> dict[str, str]:
            data = request.get_json()
            instance = TrayManagedInstance(
                port=data["port"],
                parent_process=psutil.Process(data["pid"]),
                dashboard_url=data["dashboard_url"],
                project=data.get("project"),
                project_path=data.get("project_path"),
                started_at=data["started_at"],
            )
            log.info("Registering instance on port %d (project=%s)", instance.port, instance.project)
            with self._lock:
                self._instances[instance.port] = instance
                open_on_startup = data.get("open_viewer", False) and not self._startup_open_requested
                if open_on_startup:
                    self._startup_open_requested = True
            self._update_menu()

            # open the single window only if no window is already open
            if open_on_startup:
                self._open_dashboard(focus_port=instance.port, focus_existing=False)

            return {"status": "registered"}

        @self._app.route("/update_project", methods=["POST"])
        def update_project() -> dict[str, str]:
            data = request.get_json()
            port = data["port"]
            project = data.get("project")
            has_project_path = "project_path" in data
            project_path = data.get("project_path")
            with self._lock:
                if port in self._instances:
                    self._instances[port].project = project
                    if has_project_path:
                        self._instances[port].project_path = project_path
            self._update_menu()
            log.info("Updated project for instance on port %d to '%s'", port, project)
            return {"status": "updated"}

        @self._app.route("/unregister", methods=["POST"])
        def unregister() -> dict[str, str]:
            data = request.get_json()
            port = data["port"]
            with self._lock:
                self._instances.pop(port, None)
            self._update_menu()
            log.info("Unregistered instance on port %d", port)
            return {"status": "unregistered"}

        @self._app.route("/open_dashboard", methods=["POST"])
        def open_dashboard() -> dict[str, str]:
            data = request.get_json(silent=True) or {}
            port = data.get("port")
            self._open_dashboard(focus_port=port, focus_existing=True)
            return {"status": "ok"}

        @self._app.route("/api/client_disconnect", methods=["POST"])
        def client_disconnect() -> dict[str, str]:
            data = request.get_json(force=True, silent=True)
            if isinstance(data, dict):
                client_id = data.get("client_id")
                if isinstance(client_id, str) and client_id:
                    with self._lock:
                        self._active_clients.pop(client_id, None)
            return {"status": "ok"}

        @self._app.route("/api/instances", methods=["GET"])
        def get_instances() -> dict[str, Any]:
            client_id = request.args.get("client_id")
            self._record_client_seen(client_id)

            with self._lock:
                snapshots = sorted(self._instances.values(), key=lambda i: (i.started_at, i.port))

            # query live status for each registered instance concurrently
            statuses: dict[int, dict[str, Any] | None] = {}
            if snapshots:
                max_workers = min(8, len(snapshots))
                with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as executor:
                    future_to_port = {executor.submit(self._fetch_instance_status, inst.port): inst.port for inst in snapshots}
                    for future in concurrent.futures.as_completed(future_to_port):
                        port = future_to_port[future]
                        try:
                            statuses[port] = future.result()
                        except Exception:
                            statuses[port] = None

            project_changed = False
            result_instances: list[dict[str, Any]] = []
            with self._lock:
                for inst in snapshots:
                    live = statuses.get(inst.port)
                    if live is not None:
                        live_project = live.get("project")
                        if live_project != inst.project:
                            inst.project = live_project
                            project_changed = True
                        if "project_path" in live:
                            inst.project_path = live.get("project_path")
                        inst.last_is_running = bool(live.get("is_running", False))
                        inst.last_active_task_name = live.get("active_task_name")
                        inst.last_queued_count = int(live.get("queued_count", 0))
                        inst.last_execution_succeeded = live.get("last_execution_succeeded")
                        inst.last_state = str(live.get("state", "idle"))

                    result_instances.append(
                        {
                            "port": inst.port,
                            "api_base": f"/instance/{inst.port}",
                            "started_at": inst.started_at,
                            "project": inst.project,
                            "project_path": inst.project_path,
                            "is_running": inst.last_is_running,
                            "active_task_name": inst.last_active_task_name,
                            "queued_count": inst.last_queued_count,
                            "last_execution_succeeded": inst.last_execution_succeeded,
                            "state": inst.last_state,
                        }
                    )

                focus_seq = self._focus_request_seq
                focus_port = self._focus_request_port

            if project_changed:
                self._update_menu()

            focus_request = {"seq": focus_seq, "port": focus_port} if focus_seq > 0 and focus_port is not None else None
            return {
                "mode": "hub",
                "focus_request": focus_request,
                "instances": result_instances,
            }

        @self._app.route("/instance/<int:port>/<path:subpath>", methods=["GET", "POST", "PUT", "DELETE"])
        def proxy_instance(port: int, subpath: str) -> Response:
            if subpath.startswith("/") or ".." in subpath.split("/"):
                return Response(
                    json.dumps({"status": "error", "message": "Invalid path"}),
                    status=400,
                    content_type="application/json",
                )

            with self._lock:
                if port not in self._instances:
                    return Response(
                        json.dumps({"status": "error", "message": "Instance not found"}),
                        status=404,
                        content_type="application/json",
                    )

            target_url = f"http://{self.HOST}:{port}/{subpath}"
            if request.query_string:
                target_url = f"{target_url}?{request.query_string.decode('utf-8')}"

            headers: dict[str, str] = {}
            if request.content_type:
                headers["Content-Type"] = request.content_type

            try:
                resp = requests.request(
                    method=request.method,
                    url=target_url,
                    headers=headers,
                    data=request.get_data(),
                    timeout=(2, 300),
                )
                return Response(
                    resp.content,
                    status=resp.status_code,
                    content_type=resp.headers.get("Content-Type", "application/json"),
                )
            except requests.RequestException as e:
                log.warning("Failed to proxy %s to instance on port %d: %s", subpath, port, e)
                return Response(
                    json.dumps({"status": "error", "message": "Instance unavailable"}),
                    status=502,
                    content_type="application/json",
                )

    @staticmethod
    def _run_in_ui_thread(fn: Callable[[], None]) -> None:
        """
        Runs a UI mutation in the thread in which the platform's UI toolkit requires it to run (where necessary).

        On macOS, AppKit demands that mutations of the status item happen on the main thread, and
        recent macOS versions terminate the process with SIGTRAP when they do not. The tray manager
        reaches such mutations from Flask request handlers and from the alive-check thread, so the
        call has to be marshalled. On other platforms it is made directly.

        :param fn: the UI mutation to run
        """
        if sys.platform == "darwin":
            from PyObjCTools import AppHelper  # ty: ignore[unresolved-import]

            AppHelper.callAfter(fn)
        else:
            fn()

    def _update_menu(self) -> None:
        if self._tray_icon:
            self._run_in_ui_thread(self._tray_icon.update_menu)

    def _build_menu_items(self) -> tuple[Any, ...]:
        """
        Callable that returns the current tray menu items.

        Invoked dynamically by pystray each time the menu is shown.
        Clicking any instance focuses its tab inside the single dashboard window.
        """
        from pystray import MenuItem as Item

        with self._lock:
            instances = list(self._instances.values())

        if not instances:
            return (
                Item("Open Dashboard", lambda _icon, _item: self._open_dashboard(focus_existing=True), default=True),
                Item("No active instances", None, enabled=False),
            )

        is_single = len(instances) == 1
        items: list[Any] = []

        if not is_single:

            def _force_show_menu(icon: Any, _item: Any) -> None:
                if hasattr(icon, "_show_menu"):
                    icon._show_menu()

            items.append(Item("Instances", _force_show_menu, default=True, visible=False))

        for inst in sorted(instances, key=lambda i: (i.started_at, i.port)):
            label = f"{inst.project or 'SerenaAgent'} ({inst.started_at})"

            def _make_callback(port: int) -> Callable:
                def _callback(_icon: Any, _item: Any) -> None:
                    self._open_dashboard(focus_port=port, focus_existing=True)

                return _callback

            items.append(Item(label, _make_callback(inst.port), default=is_single))

        return tuple(items)

    def _open_dashboard(self, focus_port: int | None = None, *, focus_existing: bool = True) -> None:
        """Opens or focuses the single unified dashboard window."""
        url_to_open: str | None = None
        viewer: SerenaDashboardViewer | None = None

        with self._lock:
            now = time.monotonic()
            # prune stale client heartbeats
            stale_clients = [cid for cid, ts in self._active_clients.items() if now - ts > self.CLIENT_ACTIVE_TTL_SECONDS]
            for cid in stale_clients:
                self._active_clients.pop(cid, None)

            if focus_port is not None and focus_existing:
                self._focus_request_seq += 1
                self._focus_request_port = focus_port

            viewer = self._viewer
            if viewer is None:
                has_active_client = len(self._active_clients) > 0
                in_cooldown = (now - self._last_browser_launch_at) < self.BROWSER_LAUNCH_COOLDOWN_SECONDS
                if not has_active_client and not in_cooldown and system_has_usable_display():
                    self._last_browser_launch_at = now
                    url_to_open = self.get_dashboard_url()
                    if focus_port is not None:
                        url_to_open = f"{url_to_open}#port={focus_port}"

        if viewer is not None:
            viewer.show_window()
        elif url_to_open is not None:
            open_url_in_browser(url_to_open, use_subprocess=True)

    def _alive_check_loop(self) -> None:
        """Periodically check whether registered instances are still reachable.

        Removes unreachable instances and shuts down the hub when none remain.
        """
        initial_delay = max(1, 5 - self.ALIVE_CHECK_INTERVAL_SECONDS)
        if self._shutdown_event.wait(timeout=initial_delay):
            return

        while not self._shutdown_event.wait(timeout=self.ALIVE_CHECK_INTERVAL_SECONDS):
            try:
                dead_ports: list[int] = []

                if self._alive_check_use_pid:
                    with self._lock:
                        ports_and_processes = [(port, inst.parent_process) for port, inst in self._instances.items()]

                    for port, process in ports_and_processes:
                        is_dead = False
                        try:
                            if not process.is_running():
                                is_dead = True
                        except psutil.NoSuchProcess:
                            is_dead = True
                        if is_dead:
                            dead_ports.append(port)
                else:
                    with self._lock:
                        ports_to_check = list(self._instances.keys())

                    for port in ports_to_check:
                        try:
                            url = f"http://{self.HOST}:{port}/heartbeat"
                            req = urllib.request.Request(url, method="GET")
                            urllib.request.urlopen(req, timeout=1)
                        except Exception:
                            dead_ports.append(port)

                if dead_ports:
                    with self._lock:
                        for port in dead_ports:
                            self._instances.pop(port, None)
                            log.info("Removed unreachable instance on port %d", port)
                    self._update_menu()

                with self._lock:
                    remaining = len(self._instances)
                if remaining == 0 and not self._persist:
                    log.info("No dashboard instances remaining; shutting down dashboard hub")
                    self._shutdown_hub()
                    return

            except Exception as e:
                log.error("Error during alive check loop: %s", e, exc_info=e)

    def _shutdown_hub(self) -> None:
        """Stops tray icon, pywebview viewer, and HTTP server cleanly."""
        if self._shutdown_event.is_set():
            return
        self._shutdown_event.set()
        if self._tray_icon is not None:
            try:
                self._tray_icon.stop()
            except Exception:
                pass
        if self._viewer is not None:
            try:
                self._viewer.terminate()
            except Exception:
                pass
        if self._http_server is not None:
            try:
                self._http_server.shutdown()
            except Exception:
                pass

    def run(self) -> None:
        """Run the dashboard hub (blocking). Starts Flask, alive-check thread, and optional tray or pywebview."""
        from werkzeug.serving import make_server

        if self.DEBUG:
            logging.configure(level=logging.DEBUG, stream=sys.stderr)
            logging.add_file_logger(SerenaPaths().get_next_log_file_path("tray-manager"))

        log.info("Starting dashboard hub (enable_tray=%s, use_pywebview=%s)", self._enable_tray, self._use_pywebview)

        # bind the HTTP port synchronously before creating any UI so a concurrent instance exits cleanly
        try:
            self._http_server = make_server(self.HOST, self.PORT, self._app, threaded=True)
        except OSError as e:
            log.info("Dashboard hub port %d is already in use (%s); exiting duplicate process", self.PORT, e)
            return

        flask_thread = threading.Thread(target=self._http_server.serve_forever, daemon=True)
        flask_thread.start()

        alive_thread = threading.Thread(target=self._alive_check_loop, daemon=True)
        alive_thread.start()

        try:
            if self._use_pywebview:
                import webview.errors

                try:
                    viewer = SerenaDashboardViewer(
                        self.get_dashboard_url(),
                        tray=self._enable_tray,
                        start_minimized=self._start_minimized,
                    )
                    with self._lock:
                        self._viewer = viewer
                    viewer.run()
                except webview.errors.WebViewException as e:
                    log.warning("Could not open Serena Dashboard viewer (%s); falling back to browser", e)
                    with self._lock:
                        self._viewer = None
                    if not self._start_minimized and system_has_usable_display():
                        self._open_dashboard(focus_existing=False)
                    self._shutdown_event.wait()
            elif self._enable_tray:
                try:
                    import pystray

                    dashboard_path = Path(SERENA_DASHBOARD_DIR)
                    icon_filename = "serena-icon-tray-mac.png" if sys.platform == "darwin" else "serena-icon-48.png"
                    icon_img = Image.open(dashboard_path / icon_filename)

                    kwargs: dict[str, Any] = {}
                    if sys.platform == "darwin":
                        from AppKit import NSApplication, NSApplicationActivationPolicyAccessory  # ty: ignore[unresolved-import]

                        nsapp = NSApplication.sharedApplication()
                        nsapp.setActivationPolicy_(NSApplicationActivationPolicyAccessory)
                        kwargs["darwin_nsapplication"] = nsapp

                    self._tray_icon = create_tray_icon(
                        "serena_tray_manager",
                        icon_img,
                        "Serena",
                        menu=pystray.Menu(self._build_menu_items),
                        **kwargs,
                    )
                    self._tray_icon.run()
                except Exception as e:
                    log.warning("Failed to run tray icon (%s); continuing in headless hub mode", e)
                    self._tray_icon = None
                    self._shutdown_event.wait()
            else:
                self._shutdown_event.wait()
        finally:
            self._shutdown_hub()

    # ------------------------------------------------------------------
    # Class-level helpers (used by agents to interact with the hub)
    # ------------------------------------------------------------------

    @classmethod
    def is_current_platform_supported(cls) -> bool:
        """
        :return: whether the current platform supports the tray manager
        """
        return True

    @classmethod
    def is_running(cls) -> bool:
        """
        :return: True if a dashboard hub process is already listening on the fixed port
        """
        try:
            url = f"http://{cls.HOST}:{cls.PORT}/health"
            req = urllib.request.Request(url, method="GET")
            urllib.request.urlopen(req, timeout=2)
            return True
        except Exception:
            return False

    @classmethod
    def ensure_running(
        cls,
        *,
        enable_tray: bool = True,
        use_pywebview: bool = False,
        start_minimized: bool = False,
    ) -> bool:
        """Ensure a dashboard hub process is running, starting one if necessary.

        :return: True if the hub is running or was started successfully, False otherwise
        """
        log.info("Ensuring dashboard hub availability")
        if cls.is_running():
            log.info("Dashboard hub is already running")
            return True

        lock_path = Path(SerenaPaths().serena_user_home_dir) / "dashboard_hub.lock"
        lock_path.parent.mkdir(parents=True, exist_ok=True)
        lock = FileLock(str(lock_path), timeout=5)
        try:
            with lock:
                if cls.is_running():
                    log.info("Dashboard hub is already running")
                    return True

                log.info("Starting new dashboard hub process")
                cmd = [
                    sys.executable,
                    "-c",
                    (
                        "from serena.dashboard.dashboard_tray_manager import SerenaDashboardTrayManager; "
                        f"SerenaDashboardTrayManager(enable_tray={enable_tray!r}, "
                        f"use_pywebview={use_pywebview!r}, "
                        f"start_minimized={start_minimized!r}).run()"
                    ),
                ]
                kwargs: dict[str, Any] = {
                    "stdin": subprocess.DEVNULL,
                    "stdout": subprocess.DEVNULL,
                    "stderr": subprocess.DEVNULL,
                }
                if sys.platform == "win32":
                    CREATE_NEW_PROCESS_GROUP = 0x00000200
                    CREATE_NO_WINDOW = 0x08000000
                    CREATE_BREAKAWAY_FROM_JOB = 0x01000000
                    base_flags = CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
                    try:
                        # break away from parent IDE/debugger Job Objects so stopping debug does not kill the shared hub
                        subprocess.Popen(cmd, creationflags=base_flags | CREATE_BREAKAWAY_FROM_JOB, **kwargs)
                    except OSError:
                        subprocess.Popen(cmd, creationflags=base_flags, **kwargs)
                else:
                    kwargs["start_new_session"] = True
                    subprocess.Popen(cmd, **kwargs)

                for _ in range(50):
                    time.sleep(0.1)
                    if cls.is_running():
                        log.info("Dashboard hub started successfully")
                        return True
        except Exception as e:
            log.warning("Failed while starting dashboard hub: %s", e)

        log.warning("Dashboard hub did not start within the expected time")
        return cls.is_running()

    @classmethod
    def register_instance(
        cls,
        port: int,
        dashboard_url: str,
        project: str | None,
        started_at: str,
        open_viewer: bool = False,
        project_path: str | None = None,
    ) -> bool:
        """Register a dashboard instance with the running hub.

        :param port: the port of the dashboard API
        :param dashboard_url: the full URL to the instance's dashboard frontend
        :param project: the currently active project name, or None
        :param started_at: ISO 8601 timestamp of when the agent was started
        :param open_viewer: whether the hub should open/show the single window if not yet open
        :param project_path: the root path of the active project, or None
        :return: True if registration succeeded
        """
        url = f"http://{cls.HOST}:{cls.PORT}/register"
        data = json.dumps(
            {
                "port": port,
                "pid": os.getpid(),
                "dashboard_url": dashboard_url,
                "project": project,
                "project_path": project_path,
                "started_at": started_at,
                "open_viewer": open_viewer,
            }
        ).encode()
        req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
        try:
            urllib.request.urlopen(req, timeout=2)
            return True
        except Exception as e:
            log.warning("Failed to register with dashboard hub: %s", e)
            return False

    @classmethod
    def update_project(cls, port: int, project: str | None, project_path: str | None = None) -> None:
        """Notify the hub of a project change for the given instance.

        :param port: the port of the dashboard API
        :param project: the new active project name, or None
        :param project_path: the new active project root path, or None
        """
        url = f"http://{cls.HOST}:{cls.PORT}/update_project"
        payload: dict[str, Any] = {"port": port, "project": project, "project_path": project_path}
        data = json.dumps(payload).encode()
        req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
        try:
            urllib.request.urlopen(req, timeout=2)
        except Exception as e:
            log.warning("Failed to update project with dashboard hub: %s", e)

    @classmethod
    def request_open_dashboard(cls, port: int | None = None) -> bool:
        """Request the hub to open or focus the single dashboard window on the given instance's tab.

        :param port: the instance port to focus, or None
        :return: True if the hub accepted the request
        """
        url = f"http://{cls.HOST}:{cls.PORT}/open_dashboard"
        data = json.dumps({"port": port}).encode()
        req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
        try:
            urllib.request.urlopen(req, timeout=2)
            return True
        except Exception as e:
            log.warning("Failed to request dashboard open from hub: %s", e)
            return False

    @classmethod
    def unregister_instance(cls, port: int) -> None:
        """Unregister a dashboard instance from the hub.

        :param port: the port of the dashboard API to unregister
        """
        url = f"http://{cls.HOST}:{cls.PORT}/unregister"
        data = json.dumps({"port": port}).encode()
        req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
        try:
            urllib.request.urlopen(req, timeout=2)
        except Exception as e:
            log.warning("Failed to unregister from dashboard hub: %s", e)
