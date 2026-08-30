from __future__ import annotations

import json
import logging
from datetime import date
from pathlib import Path

from aiohttp import web

from finance_tracker.config import Settings
from finance_tracker.db import db_session
from finance_tracker.repositories import Repository
from finance_tracker.services.import_service import (
    BatchNotEditableError,
    BatchNotFoundError,
    ImportBatchView,
    ImportService,
    LineEdit,
    LineNotFoundError,
)
from finance_tracker.services.webapp_auth import InvalidInitDataError, validate_init_data

STATIC_DIR = Path(__file__).resolve().parent / "web" / "static"
logger = logging.getLogger(__name__)


@web.middleware
async def error_middleware(request: web.Request, handler):
    try:
        return await handler(request)
    except web.HTTPException:
        raise
    except Exception:
        logger.exception("Mini App request failed: %s %s", request.method, request.path)
        return web.Response(status=500, text="internal error")


def _json_default(value):
    if isinstance(value, date):
        return value.isoformat()
    if hasattr(value, "value"):
        return value.value
    raise TypeError(type(value))


def batch_to_dict(batch: ImportBatchView, categories: list[dict]) -> dict:
    return {
        "id": batch.id,
        "source_filename": batch.source_filename,
        "status": batch.status,
        "categories": [
            {"id": int(row["id"]), "name": str(row["name"])}
            for row in categories
            if not row["archived"]
        ],
        "lines": [
            {
                "id": line.id,
                "booking_date": line.booking_date.isoformat(),
                "amount": line.amount,
                "description": line.description,
                "raw_snippet": line.raw_snippet,
                "kind": line.kind.value,
                "included": line.included,
                "already_booked": line.already_booked,
                "match_state": line.match_state.value,
                "category_id": line.category_id,
                "category_name": line.category_name,
                "committed_transaction_id": line.committed_transaction_id,
                "suggested_match": (
                    {
                        "transaction_id": line.suggested_match.transaction_id,
                        "amount": line.suggested_match.amount,
                        "tx_date": line.suggested_match.tx_date.isoformat(),
                        "description": line.suggested_match.description,
                    }
                    if line.suggested_match
                    else None
                ),
            }
            for line in batch.lines
        ],
    }


def build_web_application(settings: Settings, reader) -> web.Application:
    app = web.Application(middlewares=[error_middleware])
    app["settings"] = settings
    app["reader"] = reader
    app.router.add_get("/", handle_health)
    app.router.add_get("/health", handle_health)
    app.router.add_get("/app/import/{batch_id}", handle_app_page)
    app.router.add_get("/api/batches/{batch_id}", handle_get_batch)
    app.router.add_patch("/api/batches/{batch_id}/lines/{line_id}", handle_patch_line)
    app.router.add_post("/api/batches/{batch_id}/lines/{line_id}/link", handle_link)
    app.router.add_post("/api/batches/{batch_id}/lines/{line_id}/dismiss", handle_dismiss)
    app.router.add_post("/api/batches/{batch_id}/lines/{line_id}/commit", handle_commit_one)
    app.router.add_post("/api/batches/{batch_id}/commit", handle_commit)
    return app


def _auth_user_id(request: web.Request) -> int:
    settings: Settings = request.app["settings"]
    init_data = request.headers.get("X-Telegram-Init-Data", "")
    identity = validate_init_data(init_data, settings.bot_token)
    with db_session(settings.db_path) as conn:
        repo = Repository(conn)
        user = repo.get_user(identity.telegram_user_id)
        if not user:
            raise web.HTTPForbidden(text="unknown user")
        return int(user["id"])


def _service(request: web.Request) -> tuple[int, ImportService]:
    settings: Settings = request.app["settings"]
    user_id = _auth_user_id(request)
    conn_cm = db_session(settings.db_path)
    conn = conn_cm.__enter__()
    request["db_cm"] = conn_cm
    repo = Repository(conn)
    return user_id, ImportService(repo, request.app["reader"])


def _close_db(request: web.Request) -> None:
    conn_cm = request.get("db_cm")
    if conn_cm is not None:
        conn_cm.__exit__(None, None, None)


async def handle_health(_request: web.Request) -> web.Response:
    return web.Response(text="ok")


async def handle_app_page(request: web.Request) -> web.Response:
    page = STATIC_DIR / "import.html"
    return web.FileResponse(page)


async def handle_get_batch(request: web.Request) -> web.Response:
    try:
        user_id, service = _service(request)
        batch_id = int(request.match_info["batch_id"])
        try:
            batch = service.get_batch(user_id, batch_id)
        except BatchNotFoundError as exc:
            raise web.HTTPNotFound(text="batch not found") from exc
        categories = service.repo.list_categories(user_id, include_archived=False)
        return web.json_response(batch_to_dict(batch, categories), dumps=lambda o: json.dumps(o, default=_json_default))
    except InvalidInitDataError as exc:
        raise web.HTTPUnauthorized(text="invalid init data") from exc
    finally:
        _close_db(request)


async def handle_patch_line(request: web.Request) -> web.Response:
    try:
        user_id, service = _service(request)
        body = await request.json()
        edit = LineEdit(
            included=body.get("included"),
            category_id=body.get("category_id"),
            amount=body.get("amount"),
            tx_date=date.fromisoformat(body["tx_date"]) if body.get("tx_date") else None,
            description=body.get("description"),
        )
        batch_id = int(request.match_info["batch_id"])
        line_id = int(request.match_info["line_id"])
        try:
            service.update_line(user_id, batch_id, line_id, edit)
            batch = service.get_batch(user_id, batch_id)
        except BatchNotFoundError as exc:
            raise web.HTTPNotFound(text="batch not found") from exc
        except (LineNotFoundError, BatchNotEditableError) as exc:
            raise web.HTTPBadRequest(text=str(exc)) from exc
        categories = service.repo.list_categories(user_id, include_archived=False)
        return web.json_response(batch_to_dict(batch, categories))
    except InvalidInitDataError as exc:
        raise web.HTTPUnauthorized(text="invalid init data") from exc
    finally:
        _close_db(request)


async def handle_link(request: web.Request) -> web.Response:
    return await _match_action(request, linked=True)


async def handle_dismiss(request: web.Request) -> web.Response:
    return await _match_action(request, linked=False)


async def _match_action(request: web.Request, *, linked: bool) -> web.Response:
    try:
        user_id, service = _service(request)
        batch_id = int(request.match_info["batch_id"])
        line_id = int(request.match_info["line_id"])
        try:
            if linked:
                body = await request.json()
                service.link_match(user_id, batch_id, line_id, int(body["transaction_id"]))
            else:
                service.dismiss_match(user_id, batch_id, line_id)
            batch = service.get_batch(user_id, batch_id)
        except BatchNotFoundError as exc:
            raise web.HTTPNotFound(text="batch not found") from exc
        except (LineNotFoundError, BatchNotEditableError, KeyError, TypeError, ValueError) as exc:
            raise web.HTTPBadRequest(text=str(exc)) from exc
        categories = service.repo.list_categories(user_id, include_archived=False)
        return web.json_response(batch_to_dict(batch, categories))
    except InvalidInitDataError as exc:
        raise web.HTTPUnauthorized(text="invalid init data") from exc
    finally:
        _close_db(request)


async def handle_commit(request: web.Request) -> web.Response:
    try:
        user_id, service = _service(request)
        batch_id = int(request.match_info["batch_id"])
        try:
            result = service.commit(user_id, batch_id)
            batch = service.get_batch(user_id, batch_id)
        except BatchNotFoundError as exc:
            raise web.HTTPNotFound(text="batch not found") from exc
        except BatchNotEditableError as exc:
            raise web.HTTPBadRequest(text=str(exc)) from exc
        await _notify_overspend(request, service, user_id, result)
        return web.json_response(_commit_payload(service, user_id, result, batch))
    except InvalidInitDataError as exc:
        raise web.HTTPUnauthorized(text="invalid init data") from exc
    finally:
        _close_db(request)


async def handle_commit_one(request: web.Request) -> web.Response:
    try:
        user_id, service = _service(request)
        batch_id = int(request.match_info["batch_id"])
        line_id = int(request.match_info["line_id"])
        try:
            result = service.commit(user_id, batch_id, line_ids=[line_id])
            batch = service.get_batch(user_id, batch_id)
        except BatchNotFoundError as exc:
            raise web.HTTPNotFound(text="batch not found") from exc
        except BatchNotEditableError as exc:
            raise web.HTTPBadRequest(text=str(exc)) from exc
        await _notify_overspend(request, service, user_id, result)
        return web.json_response(_commit_payload(service, user_id, result, batch))
    except InvalidInitDataError as exc:
        raise web.HTTPUnauthorized(text="invalid init data") from exc
    finally:
        _close_db(request)


def _commit_payload(service: ImportService, user_id: int, result, batch) -> dict:
    categories = service.repo.list_categories(user_id, include_archived=False)
    return {
        "created_count": len(result.created_transaction_ids),
        "skipped_undecided_matches": result.skipped_undecided_matches,
        "skipped_ineligible": result.skipped_ineligible,
        "overspend_alerts": [
            {
                "category_name": alert.category_name,
                "overspent_amount": alert.overspent_amount,
                "planned_amount": alert.planned_amount,
                "spent_amount": alert.spent_amount,
            }
            for alert in result.overspend_alerts
        ],
        "batch": batch_to_dict(batch, categories),
    }


async def _notify_overspend(request: web.Request, service: ImportService, user_id: int, result) -> None:
    try:
        bot = request.app.get("telegram_bot")
        if not bot or not result.overspend_alerts:
            return
        user = service.repo.get_user_by_id(user_id)
        if not user:
            return
        currency = user["currency"]
        for alert in result.overspend_alerts:
            await bot.send_message(
                chat_id=int(user["telegram_user_id"]),
                text=(
                    f"🚨 Overspent {alert.category_name}: "
                    f"+{alert.overspent_amount:.2f} {currency} over plan\n"
                    f"Planned: {alert.planned_amount:.2f}, actual: {alert.spent_amount:.2f}"
                ),
            )
    except Exception:
        logger.exception("Failed to send overspend alerts")


async def start_web_site(settings: Settings, reader, telegram_bot=None) -> web.AppRunner:
    app = build_web_application(settings, reader)
    app["telegram_bot"] = telegram_bot
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "0.0.0.0", settings.http_port)
    await site.start()
    return runner
