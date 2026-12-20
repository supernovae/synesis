"""Trace store backed by Postgres.

Reads trace records from the admin Postgres database. The planner runtime
writes traces via direct Postgres inserts.
"""

from __future__ import annotations

import logging
import re
import time
from typing import Any

import sqlalchemy as sa
from sqlalchemy import case, desc, func, select

from ..db.engine import async_session
from ..db.models import Trace
from .archive_store import write_jsonl_archive

logger = logging.getLogger("synesis.admin.trace_store")

_TRACE_ARCHIVE_MAX = 10000
_TRACE_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,64}$")


def _clean_trace_ids(trace_ids: list[str] | None) -> list[str]:
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in trace_ids or []:
        trace_id = (raw or "").strip()
        if not _TRACE_ID_RE.fullmatch(trace_id) or trace_id in seen:
            continue
        cleaned.append(trace_id)
        seen.add(trace_id)
        if len(cleaned) >= 500:
            break
    return cleaned


def _clean_conversation_id(conversation_id: str) -> str:
    cleaned = (conversation_id or "").strip()
    if not cleaned or len(cleaned) > 128:
        return ""
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in cleaned):
        return ""
    return cleaned


def _trace_service_filter(service: str):
    """Filter traces by full_record.service: planner (non-yarn), yarn, or all."""
    s = (service or "").strip().lower()
    if s in ("", "all"):
        return None
    svc_col = Trace.full_record["service"].astext
    if s == "yarn":
        return svc_col == "yarn"
    # planner / pipeline — legacy rows without service treated as planner
    return sa.or_(svc_col.is_(None), svc_col == "", svc_col != "yarn")


def _pipeline_traces_only_clause():
    """Exclude Relay service traces (Relay metering is yarn_usage_log)."""
    svc_col = Trace.full_record["service"].astext
    return sa.or_(svc_col.is_(None), svc_col == "", svc_col != "yarn")


async def list_traces(
    *,
    offset: int = 0,
    limit: int = 50,
    has_error: bool | None = None,
    user_id: str = "",
    user_email: str = "",
    org_id: str = "",
    conversation_id: str = "",
    task_type: str = "",
    min_difficulty: float | None = None,
    max_difficulty: float | None = None,
    domain_tag: str = "",
    since: float = 0,
    until: float = 0,
    max_tokens: int | None = None,
    min_hallucinated_urls: int | None = None,
    decision_path: str = "",
    scope_user_id: str = "",
    scope_org_id: str = "",
    scope_tenant_id: str = "",
    trace_service: str = "",
) -> dict[str, Any]:
    """Return paginated trace list from Postgres, newest first.

    ``scope_user_id`` / ``scope_org_id`` / ``scope_tenant_id`` are RBAC-enforced
    filters injected by the router — they take priority and cannot be widened by
    query params.
    """
    async with async_session() as session:
        try:
            q = select(Trace).order_by(desc(Trace.timestamp))

            tsf = _trace_service_filter(trace_service)
            if tsf is not None:
                q = q.where(tsf)

            if scope_user_id:
                q = q.where(Trace.user_id == scope_user_id)
            elif scope_org_id:
                q = q.where(Trace.full_record["org_id"].astext == scope_org_id)

            if scope_tenant_id:
                q = q.where(Trace.tenant_id == scope_tenant_id)

            if has_error is not None:
                q = q.where(Trace.has_error == has_error)
            if user_id:
                q = q.where(Trace.user_id == user_id)
            if conversation_id:
                q = q.where(Trace.conversation_id == conversation_id)
            if user_email:
                q = q.where(Trace.full_record["user_email"].astext == user_email)
            if org_id:
                q = q.where(Trace.full_record["org_id"].astext == org_id)
            if task_type:
                q = q.where(Trace.task_type == task_type)
            if min_difficulty is not None:
                q = q.where(Trace.difficulty >= min_difficulty)
            if max_difficulty is not None:
                q = q.where(Trace.difficulty <= max_difficulty)
            if since > 0:
                q = q.where(Trace.timestamp >= since)
            if until > 0:
                q = q.where(Trace.timestamp <= until)
            if domain_tag:
                q = q.where(Trace.full_record["domain_tags"].astext.contains(domain_tag))
            if max_tokens is not None:
                q = q.where(Trace.total_tokens <= max_tokens)
            if min_hallucinated_urls is not None and min_hallucinated_urls > 0:
                from sqlalchemy import Integer as SAInt
                from sqlalchemy import cast

                q = q.where(
                    cast(
                        Trace.full_record["critic_scores"]["hallucinated_urls_count"].astext,
                        SAInt,
                    )
                    >= min_hallucinated_urls
                )
            if decision_path:
                q = q.where(Trace.full_record["decision_ledger"][0]["path"].astext == decision_path)

            count_q = select(func.count()).select_from(q.subquery())
            total = (await session.execute(count_q)).scalar_one()

            q = q.offset(offset).limit(limit)
            result = await session.execute(q)
            rows = result.scalars().all()

            traces = [_row_to_dict(row) for row in rows]
            return {"traces": traces, "total": total}
        except Exception:
            logger.warning("trace_store_list_failed", exc_info=True)
            return {"traces": [], "total": 0}


async def get_trace(trace_id: str) -> dict[str, Any] | None:
    async with async_session() as session:
        try:
            q = select(Trace).where(Trace.trace_id == trace_id)
            result = await session.execute(q)
            row = result.scalar_one_or_none()
            if row is None:
                return None
            return _row_to_dict(row)
        except Exception:
            logger.warning("trace_store_get_failed", exc_info=True)
            return None


async def get_trace_chain(trace_id: str, limit: int = 200) -> dict[str, Any] | None:
    """Return the causal chain for a trace (root/parent lineage or conversation fallback)."""
    async with async_session() as session:
        try:
            base = (await session.execute(select(Trace).where(Trace.trace_id == trace_id))).scalar_one_or_none()
            if base is None:
                return None

            root_id = (base.root_trace_id or base.trace_id or "").strip()
            conversation_id = (base.conversation_id or "").strip()

            if root_id and (base.root_trace_id or base.parent_trace_id):
                q = (
                    select(Trace)
                    .where(
                        sa.or_(
                            Trace.trace_id == root_id,
                            Trace.root_trace_id == root_id,
                        )
                    )
                    .order_by(Trace.timestamp.asc())
                    .limit(max(1, min(limit, 1000)))
                )
                if conversation_id:
                    q = q.where(
                        sa.or_(
                            Trace.conversation_id == conversation_id,
                            Trace.conversation_id.is_(None),
                        )
                    )
            elif conversation_id:
                q = (
                    select(Trace)
                    .where(Trace.conversation_id == conversation_id)
                    .order_by(Trace.timestamp.asc())
                    .limit(max(1, min(limit, 1000)))
                )
            else:
                return {
                    "trace_id": trace_id,
                    "root_trace_id": root_id or trace_id,
                    "conversation_id": conversation_id or None,
                    "chain": [_row_to_dict(base)],
                }

            rows = (await session.execute(q)).scalars().all()
            chain = [_row_to_dict(r) for r in rows]
            return {
                "trace_id": trace_id,
                "root_trace_id": root_id or trace_id,
                "conversation_id": conversation_id or None,
                "chain": chain,
            }
        except Exception:
            logger.warning("trace_store_chain_failed", exc_info=True)
            return None


def _trace_archive_query(
    *,
    trace_ids: list[str] | None = None,
    older_than_days: int | None = None,
    trace_service: str = "",
):
    cleaned_ids = _clean_trace_ids(trace_ids)
    q = select(Trace)
    if cleaned_ids:
        q = q.where(Trace.trace_id.in_(list(dict.fromkeys(cleaned_ids))[:500]))
    elif older_than_days is not None:
        cutoff = time.time() - older_than_days * 86400
        q = q.where(Trace.timestamp < cutoff)
    else:
        q = q.where(sa.false())

    tsf = _trace_service_filter(trace_service)
    if tsf is not None:
        q = q.where(tsf)
    return q


async def archive_traces(
    *,
    trace_ids: list[str] | None = None,
    older_than_days: int | None = None,
    trace_service: str = "",
    dry_run: bool = True,
    delete_after_archive: bool = False,
    actor_user_id: str = "",
) -> dict[str, Any]:
    """Archive selected or old trace rows to object storage."""
    base_q = _trace_archive_query(trace_ids=trace_ids, older_than_days=older_than_days, trace_service=trace_service)
    async with async_session() as session:
        total = (await session.execute(select(func.count()).select_from(base_q.subquery()))).scalar_one() or 0
        rows = (await session.execute(base_q.order_by(Trace.timestamp.asc()).limit(_TRACE_ARCHIVE_MAX))).scalars().all()

    limited = int(total) > len(rows)
    result: dict[str, Any] = {
        "dry_run": dry_run,
        "delete_after_archive": delete_after_archive,
        "matched": int(total),
        "selected": len(rows),
        "limited": limited,
        "archive": None,
        "deleted": 0,
    }
    if dry_run or not rows:
        return result

    ids = [row.trace_id for row in rows]
    records = [
        {
            "record_type": "trace",
            "data": {
                **_row_to_dict(row),
                "db_id": row.id,
                "db_created_at": row.created_at,
            },
        }
        for row in rows
    ]
    result["archive"] = await write_jsonl_archive(
        kind="traces",
        records=records,
        manifest={
            "actor_user_id": actor_user_id,
            "older_than_days": older_than_days,
            "trace_service": trace_service,
            "matched": int(total),
            "selected": len(rows),
            "limited": limited,
        },
    )
    if delete_after_archive:
        result["deleted"] = await delete_traces_by_ids(ids)
    return result


async def purge_traces(
    *,
    older_than_days: int,
    trace_service: str = "",
    dry_run: bool = True,
    archive_before_delete: bool = False,
    actor_user_id: str = "",
) -> dict[str, Any]:
    if archive_before_delete:
        return await archive_traces(
            older_than_days=older_than_days,
            trace_service=trace_service,
            dry_run=dry_run,
            delete_after_archive=True,
            actor_user_id=actor_user_id,
        )

    base_q = _trace_archive_query(older_than_days=older_than_days, trace_service=trace_service)
    async with async_session() as session:
        ids = [
            row[0]
            for row in (
                await session.execute(
                    base_q.with_only_columns(Trace.trace_id).order_by(Trace.timestamp.asc()).limit(_TRACE_ARCHIVE_MAX)
                )
            ).all()
        ]
        matched = (await session.execute(select(func.count()).select_from(base_q.subquery()))).scalar_one() or 0
    if dry_run:
        return {
            "dry_run": True,
            "matched": int(matched),
            "selected": len(ids),
            "limited": int(matched) > len(ids),
            "deleted": 0,
        }
    deleted = await delete_traces_by_ids(ids)
    return {
        "dry_run": False,
        "matched": int(matched),
        "selected": len(ids),
        "limited": int(matched) > len(ids),
        "deleted": deleted,
    }


async def delete_traces_by_ids(trace_ids: list[str]) -> int:
    cleaned_ids = _clean_trace_ids(trace_ids)
    if not cleaned_ids:
        return 0
    async with async_session() as session:
        result = await session.execute(sa.delete(Trace).where(Trace.trace_id.in_(cleaned_ids)))
        await session.commit()
    return int(result.rowcount or 0)


async def get_trace_stats(
    *,
    scope_user_id: str = "",
    scope_org_id: str = "",
    scope_tenant_id: str = "",
) -> dict[str, Any]:
    """Aggregate statistics from recent traces (last 24h), respecting RBAC scope."""
    cutoff = time.time() - 86400
    async with async_session() as session:
        try:
            q = select(
                func.count().label("total"),
                func.sum(case((Trace.has_error == True, 1), else_=0)).label("errors"),
                func.avg(Trace.total_duration_ms).label("avg_duration"),
                func.avg(Trace.total_tokens).label("avg_tokens"),
                func.avg(Trace.estimated_cost_usd).label("avg_cost"),
                func.sum(Trace.estimated_cost_usd).label("total_cost"),
            ).where(Trace.timestamp >= cutoff)
            q = q.where(_pipeline_traces_only_clause())

            if scope_user_id:
                q = q.where(Trace.user_id == scope_user_id)
            elif scope_org_id:
                q = q.where(Trace.full_record["org_id"].astext == scope_org_id)

            if scope_tenant_id:
                q = q.where(Trace.tenant_id == scope_tenant_id)

            result = await session.execute(q)
            row = result.one()

            total = row.total or 0
            errors = row.errors or 0

            if total == 0:
                return _empty_stats()

            return {
                "total_traces_24h": total,
                "pipeline_only": True,
                "error_count_24h": errors,
                "error_rate": round(errors / total, 4),
                "avg_duration_ms": round(float(row.avg_duration or 0), 1),
                "avg_tokens": round(float(row.avg_tokens or 0)),
                "avg_cost_usd": round(float(row.avg_cost or 0), 6),
                "total_cost_usd": round(float(row.total_cost or 0), 4),
                "traces_per_hour": round(total / 24, 1),
            }
        except Exception:
            logger.warning("trace_store_stats_failed", exc_info=True)
            return _empty_stats()


async def aggregate_traces_period(
    *,
    since_hours: int = 24,
    scope_user_id: str = "",
    scope_org_id: str = "",
    scope_tenant_id: str = "",
) -> dict[str, Any]:
    """Sum trace-level tokens and costs over a window (RBAC-scoped)."""
    cutoff = time.time() - since_hours * 3600
    async with async_session() as session:
        try:
            q = select(
                func.count().label("n"),
                func.coalesce(func.sum(Trace.total_tokens), 0).label("total_tokens"),
                func.coalesce(
                    func.sum(func.cast(Trace.full_record["tokens"]["prompt_tokens"].astext, sa.Integer)), 0
                ).label("tokens_in"),
                func.coalesce(
                    func.sum(func.cast(Trace.full_record["tokens"]["cached_prompt_tokens"].astext, sa.Integer)), 0
                ).label("tokens_cached"),
                func.coalesce(func.sum(Trace.estimated_cost_usd), 0).label("estimated_cost_usd"),
                func.coalesce(func.sum(Trace.actual_cost_usd), 0).label("actual_cost_usd"),
                func.coalesce(func.avg(Trace.total_duration_ms), 0).label("avg_duration_ms"),
                func.sum(case((Trace.has_error == True, 1), else_=0)).label("error_count"),
            ).where(Trace.timestamp >= cutoff)
            q = q.where(_pipeline_traces_only_clause())
            if scope_user_id:
                q = q.where(Trace.user_id == scope_user_id)
            elif scope_org_id:
                q = q.where(Trace.full_record["org_id"].astext == scope_org_id)

            if scope_tenant_id:
                q = q.where(Trace.tenant_id == scope_tenant_id)

            row = (await session.execute(q)).one()
            return {
                "period_hours": since_hours,
                "trace_count": int(row.n or 0),
                "total_tokens": int(row.total_tokens or 0),
                "tokens_in": int(row.tokens_in or 0),
                "tokens_cached": int(row.tokens_cached or 0),
                "estimated_cost_usd": round(float(row.estimated_cost_usd or 0), 4),
                "actual_cost_usd": round(float(row.actual_cost_usd or 0), 4),
                "avg_duration_ms": round(float(row.avg_duration_ms or 0), 1),
                "error_count": int(row.error_count or 0),
                "source": "traces_pipeline_only",
            }
        except Exception:
            logger.warning("trace_store_aggregate_period_failed", exc_info=True)
            return {
                "period_hours": since_hours,
                "trace_count": 0,
                "total_tokens": 0,
                "tokens_in": 0,
                "tokens_cached": 0,
                "estimated_cost_usd": 0.0,
                "actual_cost_usd": 0.0,
                "avg_duration_ms": 0.0,
                "error_count": 0,
                "source": "traces_pipeline_only",
            }


async def trace_time_series(
    *,
    since_hours: int = 24,
    scope_user_id: str = "",
    scope_org_id: str = "",
    scope_tenant_id: str = "",
) -> list[dict[str, Any]]:
    """Hourly bucketed trace aggregates for time-series charts (RBAC-scoped)."""
    cutoff = time.time() - since_hours * 3600
    async with async_session() as session:
        try:
            bucket_expr = func.to_timestamp(Trace.timestamp)
            bucket_col = func.date_trunc(sa.literal_column("'hour'"), bucket_expr).label("bucket")

            q = (
                select(
                    bucket_col,
                    func.count().label("requests"),
                    func.coalesce(func.sum(Trace.total_tokens), 0).label("total_tokens"),
                    func.coalesce(func.sum(Trace.estimated_cost_usd), 0).label("estimated_cost_usd"),
                    func.coalesce(func.sum(Trace.actual_cost_usd), 0).label("actual_cost_usd"),
                    func.coalesce(func.avg(Trace.total_duration_ms), 0).label("avg_duration_ms"),
                    func.sum(case((Trace.has_error == True, 1), else_=0)).label("error_count"),
                )
                .where(Trace.timestamp >= cutoff)
                .group_by(bucket_col)
                .order_by(bucket_col.desc())
            )
            q = q.where(_pipeline_traces_only_clause())
            if scope_user_id:
                q = q.where(Trace.user_id == scope_user_id)
            elif scope_org_id:
                q = q.where(Trace.full_record["org_id"].astext == scope_org_id)
            if scope_tenant_id:
                q = q.where(Trace.tenant_id == scope_tenant_id)

            rows = (await session.execute(q)).all()
            return [
                {
                    "bucket": r.bucket.isoformat() if r.bucket else "",
                    "requests": int(r.requests or 0),
                    "total_tokens": int(r.total_tokens or 0),
                    "estimated_cost_usd": round(float(r.estimated_cost_usd or 0), 6),
                    "actual_cost_usd": round(float(r.actual_cost_usd or 0), 6),
                    "avg_duration_ms": round(float(r.avg_duration_ms or 0), 1),
                    "error_count": int(r.error_count or 0),
                }
                for r in rows
            ]
        except Exception:
            logger.warning("trace_time_series_failed", exc_info=True)
            return []


async def sum_yarn_trace_estimated_cost(
    *,
    since_hours: int = 24,
    scope_user_id: str = "",
    scope_org_id: str = "",
    scope_tenant_id: str = "",
) -> float:
    """Diagnostic: estimated_cost on traces with service=yarn (should stay near zero if not double-counting)."""
    cutoff = time.time() - since_hours * 3600
    async with async_session() as session:
        try:
            q = select(func.coalesce(func.sum(Trace.estimated_cost_usd), 0)).where(Trace.timestamp >= cutoff)
            q = q.where(Trace.full_record["service"].astext == "yarn")
            if scope_user_id:
                q = q.where(Trace.user_id == scope_user_id)
            elif scope_org_id:
                q = q.where(Trace.full_record["org_id"].astext == scope_org_id)
            if scope_tenant_id:
                q = q.where(Trace.tenant_id == scope_tenant_id)
            row = (await session.execute(q)).scalar_one()
            return round(float(row or 0), 4)
        except Exception:
            logger.warning("sum_yarn_trace_estimated_failed", exc_info=True)
            return 0.0


async def insert_trace(record: dict[str, Any]) -> None:
    """Insert a trace record (called by the planner trace writer)."""
    async with async_session() as session:
        try:
            org_id = record.get("org_id", "")
            tenant_id = record.get("tenant_id", "")
            trace = Trace(
                trace_id=record["trace_id"],
                conversation_id=(record.get("conversation_id") or "")[:128] or None,
                parent_trace_id=(record.get("parent_trace_id") or "")[:64] or None,
                root_trace_id=(record.get("root_trace_id") or "")[:64] or None,
                user_id=record.get("user_id", ""),
                org_id=org_id,
                tenant_id=tenant_id,
                query_snippet=record.get("query_snippet", ""),
                timestamp=record["timestamp"],
                total_duration_ms=record.get("total_duration_ms", 0),
                total_tokens=record.get("total_tokens", 0),
                estimated_cost_usd=record.get("estimated_cost_usd", 0),
                actual_cost_usd=record.get("actual_cost_usd", 0),
                difficulty=record.get("difficulty", 0),
                task_type=record.get("task_type", ""),
                is_code_task=record.get("is_code_task", False),
                has_error=record.get("has_error", False),
                iteration_count=record.get("iteration_count", 0),
                full_record=record,
            )
            session.add(trace)
            await session.commit()
        except Exception:
            logger.warning("trace_store_insert_failed", exc_info=True)
            await session.rollback()


async def upsert_trace(record: dict[str, Any]) -> None:
    """Insert or update a trace record (used by the /ingest endpoint)."""
    async with async_session() as session:
        try:
            from sqlalchemy.dialects.postgresql import insert as pg_insert

            stmt = pg_insert(Trace).values(
                trace_id=record["trace_id"],
                conversation_id=(record.get("conversation_id") or "")[:128] or None,
                parent_trace_id=(record.get("parent_trace_id") or "")[:64] or None,
                root_trace_id=(record.get("root_trace_id") or "")[:64] or None,
                user_id=record.get("user_id", ""),
                org_id=record.get("org_id", ""),
                tenant_id=record.get("tenant_id", ""),
                query_snippet=record.get("query_snippet", ""),
                timestamp=record["timestamp"],
                total_duration_ms=record.get("total_duration_ms", 0),
                total_tokens=record.get("total_tokens", 0),
                estimated_cost_usd=record.get("estimated_cost_usd", 0),
                actual_cost_usd=record.get("actual_cost_usd", 0),
                difficulty=record.get("difficulty", 0),
                task_type=record.get("task_type", ""),
                is_code_task=record.get("is_code_task", False),
                has_error=record.get("has_error", False),
                iteration_count=record.get("iteration_count", 0),
                full_record=record.get("full_record", record),
            )
            existing_full = sa.func.coalesce(Trace.full_record, sa.text("'{}'::jsonb"))
            incoming_full = sa.func.coalesce(stmt.excluded.full_record, sa.text("'{}'::jsonb"))
            merged_full = existing_full.op("||")(incoming_full)
            merged_spans = sa.func.coalesce(Trace.full_record["spans"], sa.text("'[]'::jsonb")).op("||")(
                sa.func.coalesce(stmt.excluded.full_record["spans"], sa.text("'[]'::jsonb")),
            )
            merged_phase_timings = sa.func.coalesce(Trace.full_record["phase_timings"], sa.text("'{}'::jsonb")).op(
                "||"
            )(
                sa.func.coalesce(stmt.excluded.full_record["phase_timings"], sa.text("'{}'::jsonb")),
            )
            merged_full = sa.func.jsonb_set(merged_full, sa.text("'{spans}'"), merged_spans, True)
            merged_full = sa.func.jsonb_set(merged_full, sa.text("'{phase_timings}'"), merged_phase_timings, True)
            stmt = stmt.on_conflict_do_update(
                index_elements=["trace_id"],
                set_={
                    "total_duration_ms": sa.func.greatest(
                        Trace.total_duration_ms,
                        stmt.excluded.total_duration_ms,
                    ),
                    "total_tokens": sa.func.greatest(
                        Trace.total_tokens,
                        stmt.excluded.total_tokens,
                    ),
                    "estimated_cost_usd": sa.func.greatest(
                        Trace.estimated_cost_usd,
                        stmt.excluded.estimated_cost_usd,
                    ),
                    "actual_cost_usd": sa.func.greatest(
                        Trace.actual_cost_usd,
                        stmt.excluded.actual_cost_usd,
                    ),
                    "conversation_id": sa.func.coalesce(Trace.conversation_id, stmt.excluded.conversation_id),
                    "parent_trace_id": sa.func.coalesce(stmt.excluded.parent_trace_id, Trace.parent_trace_id),
                    "root_trace_id": sa.func.coalesce(Trace.root_trace_id, stmt.excluded.root_trace_id),
                    "full_record": merged_full,
                },
            )
            await session.execute(stmt)
            await session.commit()
        except Exception:
            logger.warning("trace_store_upsert_failed", exc_info=True)
            await session.rollback()


def _row_to_dict(row: Trace) -> dict[str, Any]:
    """Convert a Trace ORM row to the dict format expected by the frontend."""
    rec = dict(row.full_record) if row.full_record else {}
    rec.update(
        {
            "trace_id": row.trace_id,
            "user_id": row.user_id,
            "conversation_id": getattr(row, "conversation_id", None),
            "parent_trace_id": getattr(row, "parent_trace_id", None),
            "root_trace_id": getattr(row, "root_trace_id", None),
            "timestamp": row.timestamp,
            "total_duration_ms": row.total_duration_ms,
            "total_tokens": row.total_tokens,
            "estimated_cost_usd": row.estimated_cost_usd,
            "actual_cost_usd": row.actual_cost_usd,
            "has_error": row.has_error,
            "task_type": row.task_type,
            "difficulty": row.difficulty,
        }
    )
    ledger = rec.get("decision_ledger")
    if isinstance(ledger, list) and ledger and isinstance(ledger[0], dict):
        rec.setdefault("decision_path", ledger[0].get("path"))
        rec.setdefault("decision_escalated", ledger[0].get("escalated"))
    return rec


async def delete_traces_for_conversation(conversation_id: str) -> int:
    """Delete all traces for a chat session (admin purge)."""
    from sqlalchemy import delete

    cleaned_id = _clean_conversation_id(conversation_id)
    if not cleaned_id:
        return 0
    async with async_session() as session:
        try:
            r = await session.execute(delete(Trace).where(Trace.conversation_id == cleaned_id))
            await session.commit()
            return r.rowcount or 0
        except Exception:
            logger.warning("trace_store_delete_conversation_failed", exc_info=True)
            await session.rollback()
            return 0


async def get_decision_analytics(
    *,
    since: float = 0,
    until: float = 0,
    scope_org_id: str = "",
    scope_tenant_id: str = "",
) -> dict[str, Any]:
    """Aggregate decision-path, recall, and verification metrics from trace JSONB."""
    if since <= 0:
        since = time.time() - 86400
    async with async_session() as session:
        try:
            base = select(Trace).where(Trace.timestamp >= since)
            if until > 0:
                base = base.where(Trace.timestamp <= until)
            if scope_org_id:
                base = base.where(Trace.full_record["org_id"].astext == scope_org_id)
            if scope_tenant_id:
                base = base.where(Trace.tenant_id == scope_tenant_id)

            has_ledger = base.where(
                Trace.full_record["decision_ledger"].isnot(None),
                func.jsonb_array_length(Trace.full_record["decision_ledger"]) > 0,
            )

            ledger_entry = Trace.full_record["decision_ledger"][0]

            # Decision path counts
            path_q = (
                select(
                    ledger_entry["path"].astext.label("path"),
                    func.count().label("cnt"),
                )
                .where(Trace.timestamp >= since)
                .group_by(ledger_entry["path"].astext)
            )
            if until > 0:
                path_q = path_q.where(Trace.timestamp <= until)
            if scope_org_id:
                path_q = path_q.where(Trace.full_record["org_id"].astext == scope_org_id)
            if scope_tenant_id:
                path_q = path_q.where(Trace.tenant_id == scope_tenant_id)
            path_q = path_q.where(
                Trace.full_record["decision_ledger"].isnot(None),
                func.jsonb_array_length(Trace.full_record["decision_ledger"]) > 0,
            )
            path_rows = (await session.execute(path_q)).all()
            decision_paths = {r.path: r.cnt for r in path_rows if r.path}

            # Total traces with ledger
            total_with_ledger_q = select(func.count()).select_from(has_ledger.subquery())
            total_with_ledger = (await session.execute(total_with_ledger_q)).scalar_one() or 0

            # Total traces in window
            total_q = select(func.count()).select_from(base.subquery())
            total_traces = (await session.execute(total_q)).scalar_one() or 0

            # Escalation count
            escalation_q = select(func.count()).where(
                Trace.timestamp >= since,
                Trace.full_record["decision_ledger"].isnot(None),
                func.jsonb_array_length(Trace.full_record["decision_ledger"]) > 0,
                ledger_entry["escalated"].astext == "true",
            )
            if until > 0:
                escalation_q = escalation_q.where(Trace.timestamp <= until)
            if scope_org_id:
                escalation_q = escalation_q.where(Trace.full_record["org_id"].astext == scope_org_id)
            if scope_tenant_id:
                escalation_q = escalation_q.where(Trace.tenant_id == scope_tenant_id)
            escalation_count = (await session.execute(escalation_q)).scalar_one() or 0

            # Recall routing counts
            recall_q = (
                select(
                    ledger_entry["recall_routing"].astext.label("routing"),
                    func.count().label("cnt"),
                )
                .where(Trace.timestamp >= since)
                .where(
                    Trace.full_record["decision_ledger"].isnot(None),
                    func.jsonb_array_length(Trace.full_record["decision_ledger"]) > 0,
                )
                .group_by(ledger_entry["recall_routing"].astext)
            )
            if until > 0:
                recall_q = recall_q.where(Trace.timestamp <= until)
            if scope_org_id:
                recall_q = recall_q.where(Trace.full_record["org_id"].astext == scope_org_id)
            if scope_tenant_id:
                recall_q = recall_q.where(Trace.tenant_id == scope_tenant_id)
            recall_rows = (await session.execute(recall_q)).all()
            recall_routing = {r.routing: r.cnt for r in recall_rows if r.routing}

            # Evidence prefetch hit rate
            prefetch_hit_q = select(func.count()).where(
                Trace.timestamp >= since,
                Trace.full_record["evidence_prefetch_hit"].astext == "true",
            )
            if until > 0:
                prefetch_hit_q = prefetch_hit_q.where(Trace.timestamp <= until)
            if scope_org_id:
                prefetch_hit_q = prefetch_hit_q.where(Trace.full_record["org_id"].astext == scope_org_id)
            if scope_tenant_id:
                prefetch_hit_q = prefetch_hit_q.where(Trace.tenant_id == scope_tenant_id)
            prefetch_hits = (await session.execute(prefetch_hit_q)).scalar_one() or 0

            return {
                "total_traces": total_traces,
                "traces_with_decision_ledger": total_with_ledger,
                "decision_paths": decision_paths,
                "escalation_count": escalation_count,
                "escalation_rate": round(escalation_count / max(total_with_ledger, 1), 4),
                "recall": {
                    "routing_distribution": recall_routing,
                    "bypass_rate": round(recall_routing.get("bypass", 0) / max(total_with_ledger, 1), 4),
                },
                "evidence": {
                    "prefetch_hits": prefetch_hits,
                    "prefetch_hit_rate": round(prefetch_hits / max(total_traces, 1), 4),
                },
                "period": {
                    "since": since,
                    "until": until if until > 0 else time.time(),
                },
            }
        except Exception:
            logger.warning("trace_store_decision_analytics_failed", exc_info=True)
            return {
                "total_traces": 0,
                "traces_with_decision_ledger": 0,
                "decision_paths": {},
                "escalation_count": 0,
                "escalation_rate": 0,
                "recall": {"routing_distribution": {}, "bypass_rate": 0},
                "evidence": {"prefetch_hits": 0, "prefetch_hit_rate": 0},
                "period": {"since": since, "until": until if until > 0 else time.time()},
            }


def _empty_stats() -> dict[str, Any]:
    return {
        "total_traces_24h": 0,
        "error_count_24h": 0,
        "error_rate": 0,
        "avg_duration_ms": 0,
        "avg_tokens": 0,
        "avg_cost_usd": 0,
        "total_cost_usd": 0,
        "traces_per_hour": 0,
    }
