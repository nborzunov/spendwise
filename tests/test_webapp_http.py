import asyncio

from aiohttp.test_utils import TestClient, TestServer

from finance_tracker.config import Settings
from finance_tracker.webapp import build_web_application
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
