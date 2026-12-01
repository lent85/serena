import os
from collections.abc import Callable
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from serena.analytics import ReplFacadeMethodUsageStats
from serena.config.context_mode import SerenaAgentContext
from serena.config.serena_config import AgentInterface
from serena.dashboard import dashboard_tray_manager
from serena.dashboard.dashboard_api import SerenaDashboardAPI
from serena.dashboard.dashboard_tray_manager import SerenaDashboardTrayManager
from serena.language_backend import BuiltinLanguageBackend
from solidlsp.ls_config import LanguageServerId


class _DummyMemoryLogHandler:
    def get_log_messages(self, from_idx: int = 0):  # pragma: no cover - simple stub
        return SimpleNamespace(messages=[], max_idx=-1)

    def clear_log_messages(self) -> None:  # pragma: no cover - simple stub
        pass


class _DummyAgent:
    def __init__(self, project: SimpleNamespace | None) -> None:
        self._project = project
        self._current_tasks: list[SimpleNamespace] = []
        self._last_task: SimpleNamespace | None = None

    def register_config_changed_callback(self, callback: Callable[[], None]) -> None:
        pass

    def execute_task(self, func, *, logged: bool | None = None, name: str | None = None):
        del logged, name
        return func()

    def get_active_project(self):
        return self._project

    def get_current_tasks(self):
        return self._current_tasks

    def get_last_executed_task(self):
        return self._last_task


def _make_dashboard(project_languages: list[LanguageServerId] | None) -> SerenaDashboardAPI:
    project = None
    if project_languages is not None:
        project = SimpleNamespace(project_config=SimpleNamespace(language_servers=project_languages))
    agent = _DummyAgent(project)
    return SerenaDashboardAPI(memory_log_handler=_DummyMemoryLogHandler(), tool_names=[], agent=agent, tool_usage_stats=None)


def test_available_languages_include_experimental_when_no_active_project():
    dashboard = _make_dashboard(project_languages=None)
    response = dashboard._get_available_languages()
    expected = sorted(lang.value for lang in LanguageServerId.iter_all(include_experimental=True))
    assert response.languages == expected


def test_available_languages_exclude_project_languages():
    dashboard = _make_dashboard(project_languages=[LanguageServerId.PYTHON, LanguageServerId.MARKDOWN])
    response = dashboard._get_available_languages()
    available = set(response.languages)
    assert LanguageServerId.PYTHON.value not in available
    assert LanguageServerId.MARKDOWN.value not in available
    # ensure experimental languages remain available for selection
    assert LanguageServerId.ANSIBLE.value in available


@pytest.mark.parametrize("open_on_launch", [True, False, None])
@pytest.mark.parametrize("trusted", [True, False, None])
def test_config_overview_reports_project_trust(monkeypatch: pytest.MonkeyPatch, trusted: bool | None, open_on_launch: bool | None) -> None:
    # isolate background network work and provide the configuration used by the overview
    monkeypatch.setattr(SerenaDashboardAPI, "_fetch_news", lambda self: None)
    monkeypatch.setattr(SerenaDashboardAPI, "_determine_newer_serena_version", lambda self: None)
    agent = MagicMock()
    agent.version = "2.0.0"
    agent.get_context.return_value = SerenaAgentContext.load_default()
    agent.get_active_modes.return_value.get_modes.return_value = []
    agent.get_active_tool_names.return_value = []
    agent.serena_config.projects = []
    agent.serena_config.web_dashboard_open_on_launch = open_on_launch
    agent._all_tools = {}
    usage_stats = ReplFacadeMethodUsageStats()
    usage_stats.record_method_call("fs.read_file")
    usage_stats.record_method_call("fs.read_file")
    usage_stats.record_method_call("edit.replace_content")
    agent.get_repl_facade_method_usage_stats.return_value = usage_stats
    agent.is_tool_function_available.return_value = False
    agent.get_agent_interface.return_value = AgentInterface.TOOLS
    agent.get_language_backend.return_value = BuiltinLanguageBackend.LSP.get_instance()
    project = None
    if trusted is not None:
        project = MagicMock()
        project.project_name = "example"
        project.project_root = "/example"
        project.project_config.language_servers = []
        project.project_config.encoding = "utf-8"
        project.is_trusted.return_value = trusted
    agent.get_active_project.return_value = project
    dashboard = SerenaDashboardAPI(memory_log_handler=_DummyMemoryLogHandler(), tool_names=[], agent=agent)

    # expose a boolean for active projects and no trust status without a project
    response = dashboard._compute_config_overview().model_dump()
    assert response["repl_stats_summary"] == {"fs.read_file": {"num_calls": 2}, "edit.replace_content": {"num_calls": 1}}
    assert response["web_dashboard_open_on_launch"] is open_on_launch
    assert response["active_project"]["is_trusted"] is trusted
    assert response["active_project"]["name"] == ("example" if project is not None else None)


def test_instance_status_and_standalone_instances_endpoints(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(SerenaDashboardAPI, "_fetch_news", lambda self: None)
    monkeypatch.setattr(SerenaDashboardAPI, "_determine_newer_serena_version", lambda self: None)
    project = SimpleNamespace(
        project_name="alpha",
        project_root="/tmp/alpha",
        project_config=SimpleNamespace(language_servers=[LanguageServerId.PYTHON]),
    )
    agent = _DummyAgent(project)
    dashboard = SerenaDashboardAPI(memory_log_handler=_DummyMemoryLogHandler(), tool_names=[], agent=agent)
    client = dashboard._app.test_client()

    # idle state
    resp = client.get("/instance_status")
    assert resp.status_code == 200
    assert resp.get_json() == {
        "project": "alpha",
        "project_path": "/tmp/alpha",
        "is_running": False,
        "active_task_name": None,
        "queued_count": 0,
        "last_execution_succeeded": None,
        "state": "idle",
    }

    # running state with queued tasks
    agent._current_tasks = [
        SimpleNamespace(name="Task-1:FindSymbol", is_running=True, logged=True),
        SimpleNamespace(name="Task-2:ReadFile", is_running=False, logged=True),
        SimpleNamespace(name="BackgroundTask:poll", is_running=False, logged=False),
    ]
    api_resp = client.get("/api/instances")
    assert api_resp.status_code == 200
    payload = api_resp.get_json()
    assert payload["mode"] == "standalone"
    assert len(payload["instances"]) == 1
    assert payload["instances"][0]["state"] == "running"
    assert payload["instances"][0]["active_task_name"] == "Task-1:FindSymbol"
    assert payload["instances"][0]["queued_count"] == 2

    # error state after last logged task failed
    agent._current_tasks = []
    agent._last_task = SimpleNamespace(logged=True, finished_successfully=lambda: False)
    err_resp = client.get("/instance_status")
    assert err_resp.get_json()["state"] == "error"


def test_hub_single_window_and_instance_aggregation(monkeypatch: pytest.MonkeyPatch) -> None:
    opened_urls: list[str] = []
    monkeypatch.setattr(dashboard_tray_manager, "system_has_usable_display", lambda: True)
    monkeypatch.setattr(dashboard_tray_manager, "open_url_in_browser", lambda url, use_subprocess=False: opened_urls.append(url))

    def fake_get(url: str, timeout: float = 0.5):
        del timeout
        port = 24282 if ":24282/" in url else 24283
        state = "running" if port == 24282 else "idle"
        return SimpleNamespace(
            status_code=200,
            json=lambda: {
                "project": f"proj-{port}",
                "project_path": f"/tmp/proj-{port}",
                "is_running": port == 24282,
                "active_task_name": "Task-1:Edit" if port == 24282 else None,
                "queued_count": 1 if port == 24282 else 0,
                "last_execution_succeeded": True,
                "state": state,
            },
        )

    def fake_request(method: str, url: str, headers=None, data=None, timeout=None):
        del method, headers, data, timeout
        return SimpleNamespace(
            content=f'{{"proxied_to": "{url}"}}'.encode(),
            status_code=200,
            headers={"Content-Type": "application/json"},
        )

    monkeypatch.setattr(dashboard_tray_manager.requests, "get", fake_get)
    monkeypatch.setattr(dashboard_tray_manager.requests, "request", fake_request)

    manager = SerenaDashboardTrayManager(enable_tray=False)
    client = manager._app.test_client()

    # first registration opens the single hub window once
    reg1 = client.post(
        "/register",
        json={
            "port": 24282,
            "pid": os.getpid(),
            "dashboard_url": "http://127.0.0.1:24282/dashboard/index.html",
            "project": "proj-24282",
            "project_path": "/tmp/proj-24282",
            "started_at": "2026-11-27T10:00:00",
            "open_viewer": True,
        },
    )
    assert reg1.status_code == 200
    assert len(opened_urls) == 1
    assert "#port=24282" in opened_urls[0]

    # active frontend client polls /api/instances
    inst_resp = client.get("/api/instances?client_id=client-1")
    assert inst_resp.status_code == 200
    assert inst_resp.get_json()["mode"] == "hub"

    # registering a second instance must NOT open a second window
    reg2 = client.post(
        "/register",
        json={
            "port": 24283,
            "pid": os.getpid(),
            "dashboard_url": "http://127.0.0.1:24283/dashboard/index.html",
            "project": "proj-24283",
            "project_path": "/tmp/proj-24283",
            "started_at": "2026-11-27T10:00:05",
            "open_viewer": True,
        },
    )
    assert reg2.status_code == 200
    assert len(opened_urls) == 1

    # both instances appear in sorted order with live state
    list_resp = client.get("/api/instances?client_id=client-1").get_json()
    assert [i["port"] for i in list_resp["instances"]] == [24282, 24283]
    assert list_resp["instances"][0]["state"] == "running"
    assert list_resp["instances"][1]["state"] == "idle"

    # proxy forwards registered port and rejects unknown ports
    proxy_ok = client.get("/instance/24282/get_config_overview")
    assert proxy_ok.status_code == 200
    assert proxy_ok.get_json()["proxied_to"] == "http://127.0.0.1:24282/get_config_overview"
    assert client.get("/instance/29999/get_config_overview").status_code == 404

    # disconnecting client clears presence; after cooldown, /open_dashboard can open again
    assert client.post("/api/client_disconnect", json={"client_id": "client-1"}).status_code == 200
    manager._last_browser_launch_at = 0.0
    assert client.post("/open_dashboard", json={"port": 24283}).status_code == 200
    assert len(opened_urls) == 2
    assert "#port=24283" in opened_urls[1]

    # update_project and unregister reflect in /api/instances
    assert client.post("/update_project", json={"port": 24283, "project": "renamed", "project_path": "/tmp/renamed"}).status_code == 200
    assert client.post("/unregister", json={"port": 24282}).status_code == 200
    after_resp = client.get("/api/instances").get_json()
    assert [i["port"] for i in after_resp["instances"]] == [24283]


@pytest.mark.parametrize("persist,expect_shutdown", [(True, False), (False, True)])
def test_hub_alive_check_respects_persist_when_empty(
    monkeypatch: pytest.MonkeyPatch,
    persist: bool,
    expect_shutdown: bool,
) -> None:
    manager = SerenaDashboardTrayManager(enable_tray=False, persist=persist)

    wait_calls = 0

    def fake_wait(timeout: float | None = None) -> bool:
        del timeout
        nonlocal wait_calls
        wait_calls += 1
        if manager._shutdown_event.is_set():
            return True
        # allow initial delay + two check iterations before exiting when persist=True
        return wait_calls >= 4

    monkeypatch.setattr(manager._shutdown_event, "wait", fake_wait)
    manager._alive_check_loop()
    assert manager._shutdown_event.is_set() is expect_shutdown
