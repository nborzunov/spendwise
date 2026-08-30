import asyncio

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from telegram.error import Conflict, NetworkError

from finance_tracker.bot import is_transient_telegram_error
from finance_tracker.config import Settings
from finance_tracker.webapp import build_web_application, error_middleware
from tests.fakes import FakeStatementReader


def test_api_rejects_missing_init_data() -> None:
    settings = Settings(bot_token="123:abc", db_connection_string="postgresql://unused")

    async def scenario() -> None:
        app = build_web_application(settings, FakeStatementReader([]))
        async with TestClient(TestServer(app)) as client:
            response = await client.get("/api/batches/1")
            assert response.status == 401
            health = await client.get("/health")
            assert health.status == 200
            commit = await client.post("/api/batches/1/commit")
            assert commit.status == 401

    asyncio.run(scenario())


def test_error_middleware_keeps_process_alive() -> None:
    async def scenario() -> None:
        async def boom(_request: web.Request) -> web.Response:
            raise RuntimeError("boom")

        app = web.Application(middlewares=[error_middleware])
        app.router.add_get("/boom", boom)
        async with TestClient(TestServer(app)) as client:
            response = await client.get("/boom")
            assert response.status == 500
            assert await response.text() == "internal error"

    asyncio.run(scenario())


def test_telegram_conflict_is_treated_as_transient() -> None:
    assert is_transient_telegram_error(Conflict("terminated by other getUpdates request"))
    assert is_transient_telegram_error(NetworkError("Bad Gateway"))
    assert not is_transient_telegram_error(RuntimeError("boom"))
