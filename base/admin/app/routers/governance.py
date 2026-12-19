"""Governance control plane — constitutions, clauses, and standalone policy definitions."""

from __future__ import annotations

import hashlib
import json
import logging
import uuid
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Body, Depends, HTTPException, Path, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import and_, func, select, update

from ..auth import UserInfo, get_current_user
from ..db.engine import async_session
from ..db.models import (
    AdminAuditEvent,
    GovernanceClause,
    GovernanceConstitution,
    GovernancePolicyDef,
    ModelDeployment,
)
from ..internal_auth import ServicePrincipal, require_service_or_authenticated_user
from ..rbac import Role, can_manage_visibility_scope, resolve_role
from ..route_validation import SAFE_IDENTIFIER_PATTERN, validate_safe_identifier, validate_safe_text

logger = logging.getLogger("synesis.admin.governance")

router = APIRouter(prefix="/api/v1/governance", tags=["governance"])

VALID_STATUSES = {"draft", "active", "deprecated", "archived"}
VALID_SCOPES = {"platform", "org", "tenant", "project", "team"}
VALID_MATURITY_MODES = {"base", "guided", "governed", "assured"}
VALID_CATEGORIES = {"safety", "compliance", "quality", "style", "architecture", "tooling", "process"}
VALID_CONSTRAINT_KINDS = {"hard", "guiding", "advisory"}
VALID_RULE_TYPES = {"threshold", "escalation", "boundary", "routing", "reducer_config", "feature_toggle"}
VALID_LEGACY_FEATURE_TOGGLES = {"enable_reducers", "enable_validation"}

SCOPE_PRECEDENCE = {"platform": 0, "org": 1, "tenant": 2, "project": 3, "team": 4}

GovernanceStatus = Literal["draft", "active", "deprecated", "archived"]
GovernanceScope = Literal["platform", "org", "tenant", "project", "team"]
GovernanceMaturityMode = Literal["base", "guided", "governed", "assured"]
GovernanceCategory = Literal["safety", "compliance", "quality", "style", "architecture", "tooling", "process"]
GovernanceConstraintKind = Literal["hard", "guiding", "advisory"]
GovernanceRuleType = Literal["threshold", "escalation", "boundary", "routing", "reducer_config", "feature_toggle"]
CapabilityMatrixMode = Literal["enforced", "shadow"]
CapabilityMatrixSelectorType = Literal["exact_model", "model_path_prefix", "family_prefix"]

CAPABILITY_MATRIX_KIND = "capability_matrix_v1"
CAPABILITY_MATRIX_GLOBAL_ROW_TYPE = "global"
CAPABILITY_MATRIX_OVERRIDE_ROW_TYPE = "override"
CAPABILITY_MATRIX_MODES = {"enforced", "shadow"}
CAPABILITY_MATRIX_SELECTOR_TYPES = {"exact_model", "model_path_prefix", "family_prefix"}
CAPABILITY_MATRIX_KEYS = {
    "yarn.reducers_enabled",
    "yarn.transcript_prune_enabled",
    "yarn.phase_execution_policy_enabled",
    "yarn.json_compaction_enabled",
    "yarn.content_dedupe_enabled",
    "yarn.response_dedupe_enabled",
    "yarn.historical_normalize_enabled",
    "planner.context_optimizer_enabled",
    "webui.builtin_tools_enabled",
    "webui.file_context_enabled",
}
CAPABILITY_SELECTOR_PRECEDENCE = {"family_prefix": 1, "model_path_prefix": 2, "exact_model": 3}


def _audit(user: UserInfo, action: str, status: str, summary: str, detail: dict | None = None) -> AdminAuditEvent:
    return AdminAuditEvent(
        source="api",
        actor_username=user.username,
        actor_user_id=getattr(user, "user_id", ""),
        actor_role=user.role,
        action=action,
        status=status,
        summary=summary,
        detail=detail or {},
    )


def _require_platform_admin(user: UserInfo) -> None:
    if resolve_role(user) < Role.platform_admin:
        raise HTTPException(403, "Requires platform_admin role")


def _require_governance_admin(user: UserInfo) -> None:
    if resolve_role(user) < Role.org_admin:
        raise HTTPException(403, "Requires org_admin or higher")


def _scope_for_rbac(scope: str) -> str:
    return "global" if scope == "platform" else scope


def _safe_optional_org_id(value: str | None, *, field_name: str = "org_id") -> str:
    if not value:
        return ""
    try:
        return validate_safe_identifier(value, field_name=field_name, max_length=64)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


def _safe_policy_id(value: str, *, field_name: str = "policy_id") -> str:
    try:
        return validate_safe_identifier(value, field_name=field_name, max_length=64)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


def _safe_capability_selector(value: str, *, field_name: str = "selector") -> str:
    try:
        return validate_safe_text(value, field_name=field_name, max_length=256, allow_empty=False)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


def _normalize_governance_scope(
    user: UserInfo, scope: str, scope_value: str = "", org_id: str = ""
) -> tuple[str, str, str]:
    normalized_scope = (scope or "org").strip().lower()
    if normalized_scope not in VALID_SCOPES:
        raise HTTPException(400, f"Invalid scope: {normalized_scope}")
    target_org = _safe_optional_org_id(org_id or scope_value or user.org_id or "")
    if resolve_role(user) < Role.platform_admin:
        normalized_scope = "org"
        target_org = _safe_optional_org_id(user.org_id or "")
        scope_value = target_org
    elif normalized_scope == "org" and not target_org:
        raise HTTPException(400, "org_id or scope_value is required for org scope")
    if not can_manage_visibility_scope(user, visibility_scope=_scope_for_rbac(normalized_scope), org_id=target_org):
        raise HTTPException(403, "Not authorized for governance scope")
    normalized_scope_value = _safe_optional_org_id(scope_value or target_org, field_name="scope_value")
    return normalized_scope, normalized_scope_value, target_org


def _ensure_constitution_access(user: UserInfo, row: GovernanceConstitution, *, write: bool = False) -> None:
    if resolve_role(user) >= Role.platform_admin:
        return
    caller_org = (user.org_id or "").strip()
    if row.scope != "org" or row.scope_value != caller_org:
        raise HTTPException(404 if not write else 403, "Constitution not found" if not write else "Not authorized")


def _ensure_policy_access(user: UserInfo, row: GovernancePolicyDef, *, write: bool = False) -> None:
    if resolve_role(user) >= Role.platform_admin:
        return
    caller_org = (user.org_id or "").strip()
    if row.scope != "org" or row.org_id != caller_org:
        raise HTTPException(404 if not write else 403, "Policy not found" if not write else "Not authorized")


def _normalize_capability_key_map(raw: Any) -> dict[str, bool]:
    if not isinstance(raw, dict):
        raise HTTPException(400, "capabilities must be an object map of key -> boolean")
    normalized: dict[str, bool] = {}
    for key, value in raw.items():
        if key not in CAPABILITY_MATRIX_KEYS:
            raise HTTPException(400, f"Unsupported capability key: {key}")
        if not isinstance(value, bool):
            raise HTTPException(400, f"Capability '{key}' must be a boolean")
        normalized[key] = value
    return normalized


def _reject_unknown_config_keys(raw: dict[str, Any], allowed: set[str], *, rule_type: str) -> None:
    unknown = sorted(set(raw) - allowed)
    if unknown:
        raise HTTPException(400, f"Unsupported {rule_type} rule_config key: {unknown[0]}")


def _normalize_policy_rule_config(rule_type: str, raw: Any) -> dict[str, Any]:
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise HTTPException(400, "rule_config must be an object")

    normalized_rule_type = str(rule_type or "").strip().lower()
    if normalized_rule_type == "threshold":
        _reject_unknown_config_keys(raw, {"max_tool_calls"}, rule_type=normalized_rule_type)
        if not raw:
            return {}
        value = raw.get("max_tool_calls")
        if not isinstance(value, int) or isinstance(value, bool) or value < 1 or value > 1000:
            raise HTTPException(400, "rule_config.max_tool_calls must be an integer between 1 and 1000")
        return {"max_tool_calls": value}

    if normalized_rule_type in {"escalation", "boundary", "routing", "reducer_config"}:
        _reject_unknown_config_keys(raw, set(), rule_type=normalized_rule_type)
        return {}

    if normalized_rule_type == "feature_toggle":
        if raw.get("kind") == CAPABILITY_MATRIX_KIND:
            return _normalize_capability_matrix_rule_config(raw)
        allowed = VALID_LEGACY_FEATURE_TOGGLES | CAPABILITY_MATRIX_KEYS
        _reject_unknown_config_keys(raw, allowed, rule_type=normalized_rule_type)
        normalized: dict[str, Any] = {}
        for key, value in raw.items():
            if not isinstance(value, bool):
                raise HTTPException(400, f"rule_config.{key} must be a boolean")
            normalized[key] = value
        return normalized

    raise HTTPException(400, f"Invalid rule_type: {rule_type}")


def _normalize_capability_matrix_rule_config(raw: dict[str, Any]) -> dict[str, Any]:
    row_type = str(raw.get("row_type", "")).strip().lower()
    if row_type == CAPABILITY_MATRIX_GLOBAL_ROW_TYPE:
        allowed = {"kind", "row_type", "version", "mode", "global_optimizations_enabled"}
        _reject_unknown_config_keys(raw, allowed, rule_type="feature_toggle")
        mode = str(raw.get("mode", "enforced")).strip().lower()
        if mode not in CAPABILITY_MATRIX_MODES:
            raise HTTPException(400, f"Invalid capability matrix mode: {mode}")
        version = raw.get("version", 1)
        if not isinstance(version, int) or isinstance(version, bool) or version < 1:
            raise HTTPException(400, "rule_config.version must be a positive integer")
        enabled = raw.get("global_optimizations_enabled", False)
        if not isinstance(enabled, bool):
            raise HTTPException(400, "rule_config.global_optimizations_enabled must be a boolean")
        return {
            "kind": CAPABILITY_MATRIX_KIND,
            "row_type": CAPABILITY_MATRIX_GLOBAL_ROW_TYPE,
            "version": version,
            "mode": mode,
            "global_optimizations_enabled": enabled,
        }

    if row_type == CAPABILITY_MATRIX_OVERRIDE_ROW_TYPE:
        allowed = {"kind", "row_type", "version", "selector_type", "selector", "priority", "capabilities"}
        _reject_unknown_config_keys(raw, allowed, rule_type="feature_toggle")
        selector_type = str(raw.get("selector_type", "")).strip().lower()
        if selector_type not in CAPABILITY_MATRIX_SELECTOR_TYPES:
            raise HTTPException(400, f"Invalid selector_type: {selector_type}")
        selector = _safe_capability_selector(str(raw.get("selector", "") or ""))
        version = raw.get("version", 1)
        if not isinstance(version, int) or isinstance(version, bool) or version < 1:
            raise HTTPException(400, "rule_config.version must be a positive integer")
        priority = raw.get("priority", 0)
        if not isinstance(priority, int) or isinstance(priority, bool):
            raise HTTPException(400, "rule_config.priority must be an integer")
        capabilities = _normalize_capability_key_map(raw.get("capabilities", {}))
        return {
            "kind": CAPABILITY_MATRIX_KIND,
            "row_type": CAPABILITY_MATRIX_OVERRIDE_ROW_TYPE,
            "version": version,
            "selector_type": selector_type,
            "selector": selector,
            "priority": priority,
            "capabilities": capabilities,
        }

    raise HTTPException(400, f"Invalid capability matrix row_type: {row_type}")


def _is_capability_matrix_row(policy: GovernancePolicyDef) -> bool:
    cfg = policy.rule_config if isinstance(policy.rule_config, dict) else {}
    return cfg.get("kind") == CAPABILITY_MATRIX_KIND


def _capability_matrix_global_doc(row: GovernancePolicyDef | None) -> dict[str, Any]:
    if not row:
        return {
            "version": 1,
            "mode": "enforced",
            "global_optimizations_enabled": False,
            "source_policy_id": None,
            "updated_at": None,
        }
    cfg = row.rule_config if isinstance(row.rule_config, dict) else {}
    mode = str(cfg.get("mode", "enforced"))
    if mode not in CAPABILITY_MATRIX_MODES:
        mode = "enforced"
    return {
        "version": int(cfg.get("version", 1)),
        "mode": mode,
        "global_optimizations_enabled": bool(cfg.get("global_optimizations_enabled", False)),
        "source_policy_id": row.policy_id,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


def _capability_selector_rank(selector_type: str) -> int:
    return CAPABILITY_SELECTOR_PRECEDENCE.get(selector_type, 99)


def _to_capability_override(policy: GovernancePolicyDef) -> dict[str, Any] | None:
    cfg = policy.rule_config if isinstance(policy.rule_config, dict) else {}
    if cfg.get("row_type") != CAPABILITY_MATRIX_OVERRIDE_ROW_TYPE:
        return None
    selector_type = str(cfg.get("selector_type", ""))
    selector = str(cfg.get("selector", "")).strip()
    if selector_type not in CAPABILITY_MATRIX_SELECTOR_TYPES or not selector:
        return None
    capabilities = cfg.get("capabilities", {})
    if not isinstance(capabilities, dict):
        return None
    normalized_capabilities: dict[str, bool] = {}
    for key, value in capabilities.items():
        if key not in CAPABILITY_MATRIX_KEYS or not isinstance(value, bool):
            continue
        normalized_capabilities[key] = value
    return {
        "id": policy.policy_id,
        "name": policy.name,
        "enabled": bool(policy.enabled),
        "scope": policy.scope,
        "scope_value": policy.scope_value,
        "org_id": policy.org_id,
        "selector_type": selector_type,
        "selector": selector,
        "priority": int(cfg.get("priority", policy.priority or 0)),
        "capabilities": normalized_capabilities,
        "updated_at": policy.updated_at.isoformat() if policy.updated_at else None,
    }


async def _fetch_capability_matrix_rows(
    session, org_id: str | None = None
) -> tuple[GovernancePolicyDef | None, list[dict[str, Any]]]:
    org_id = _safe_optional_org_id(org_id)
    q = select(GovernancePolicyDef).where(
        GovernancePolicyDef.rule_type == "feature_toggle",
    )
    if org_id:
        q = q.where((GovernancePolicyDef.org_id == "") | (GovernancePolicyDef.org_id == org_id))
    else:
        q = q.where(GovernancePolicyDef.org_id == "")
    q = q.order_by(GovernancePolicyDef.priority.desc(), GovernancePolicyDef.updated_at.desc())
    rows = (await session.execute(q)).scalars().all()
    matrix_rows = [r for r in rows if _is_capability_matrix_row(r)]
    global_row = next(
        (
            row
            for row in matrix_rows
            if isinstance(row.rule_config, dict)
            and row.rule_config.get("row_type") == CAPABILITY_MATRIX_GLOBAL_ROW_TYPE
        ),
        None,
    )
    overrides = [
        candidate for candidate in (_to_capability_override(row) for row in matrix_rows) if candidate is not None
    ]
    overrides.sort(
        key=lambda row: (
            _capability_selector_rank(str(row["selector_type"])),
            int(row["priority"]),
            str(row["id"]),
        )
    )
    return global_row, overrides


def _compute_capability_matrix_etag(payload: dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()[:16]


def _infer_capability_family(model_ref: str) -> str:
    normalized = model_ref.lower()
    if "qwen3" in normalized and "coder" in normalized:
        return "qwen3-coder"
    if "deepseek" in normalized:
        return "deepseek"
    if "kimi" in normalized or "moonshot" in normalized:
        return "kimi"
    if "minimax" in normalized or "abab" in normalized:
        return "minimax"
    return "generic"


def _selector_preview(values: set[str], limit: int = 8) -> str:
    if not values:
        return "none"
    ordered = sorted(values)
    if len(ordered) <= limit:
        return ", ".join(ordered)
    return ", ".join(ordered[:limit]) + f" (+{len(ordered) - limit} more)"


async def _canonical_capability_selectors(session) -> dict[str, set[str]]:
    selectors: dict[str, set[str]] = {
        "exact_model": set(),
        "model_path_prefix": set(),
        "family_prefix": set(),
    }
    rows = (
        (
            await session.execute(
                select(ModelDeployment).where(ModelDeployment.is_active == True),
            )
        )
        .scalars()
        .all()
    )
    for row in rows:
        served_name = str(getattr(row, "served_name", "") or "").strip()
        backend_model = str(getattr(row, "model", "") or "").strip()
        model_ref = backend_model or served_name
        if served_name:
            selectors["exact_model"].add(served_name)
        if backend_model:
            selectors["exact_model"].add(backend_model)
            selectors["model_path_prefix"].add(backend_model)
        if model_ref:
            selectors["family_prefix"].add(_infer_capability_family(model_ref))
    return selectors


async def _ensure_selector_is_canonical(session, selector_type: str, selector: str) -> None:
    selector_value = _safe_capability_selector(selector)
    selector_sets = await _canonical_capability_selectors(session)
    valid_values = selector_sets.get(selector_type, set())
    if not valid_values:
        raise HTTPException(
            409,
            "No canonical selectors are available yet. Assign at least one model in Model Registry first.",
        )
    if selector_value in valid_values:
        return

    normalized = selector_value.lower()
    suggested = next((candidate for candidate in sorted(valid_values) if candidate.lower() == normalized), None)
    if suggested is not None:
        raise HTTPException(
            400,
            (f"Non-canonical selector for {selector_type}: '{selector_value}'. Use canonical value '{suggested}'."),
        )

    raise HTTPException(
        400,
        (
            f"Non-canonical selector for {selector_type}: '{selector_value}'. "
            f"Valid canonical values include: {_selector_preview(valid_values)}."
        ),
    )


async def _ensure_no_selector_conflict(
    session,
    selector_type: str,
    selector: str,
    org_id: str,
    exclude_policy_id: str | None = None,
) -> None:
    org_id = _safe_optional_org_id(org_id)
    selector = _safe_capability_selector(selector)
    q = select(GovernancePolicyDef).where(GovernancePolicyDef.rule_type == "feature_toggle")
    if org_id:
        q = q.where((GovernancePolicyDef.org_id == "") | (GovernancePolicyDef.org_id == org_id))
    else:
        q = q.where(GovernancePolicyDef.org_id == "")
    rows = (await session.execute(q)).scalars().all()
    selector_type_norm = selector_type.strip().lower()
    selector_norm = selector.strip().lower()
    for row in rows:
        if exclude_policy_id and row.policy_id == exclude_policy_id:
            continue
        if not _is_capability_matrix_row(row):
            continue
        cfg = row.rule_config if isinstance(row.rule_config, dict) else {}
        if cfg.get("row_type") != CAPABILITY_MATRIX_OVERRIDE_ROW_TYPE:
            continue
        row_selector_type = str(cfg.get("selector_type", "")).strip().lower()
        row_selector = str(cfg.get("selector", "")).strip().lower()
        if row_selector_type == selector_type_norm and row_selector == selector_norm:
            raise HTTPException(
                409,
                f"Selector conflict: {selector_type}:{selector} already exists as policy_id={row.policy_id}",
            )


# ---------------------------------------------------------------------------
# Constitution CRUD
# ---------------------------------------------------------------------------


class ConstitutionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=256)
    scope: GovernanceScope = Field("org")
    scope_value: str = Field("")
    precedence: int = Field(0)
    description: str = Field("")
    provenance_source: str = Field("")
    provenance_owner: str = Field("")
    maturity_mode: GovernanceMaturityMode = Field("base")
    effective_from: datetime | None = None
    effective_until: datetime | None = None


class ConstitutionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = None
    description: str | None = None
    precedence: int | None = None
    maturity_mode: GovernanceMaturityMode | None = None
    effective_from: datetime | None = None
    effective_until: datetime | None = None


def _constitution_to_dict(c: GovernanceConstitution) -> dict:
    return {
        "id": c.id,
        "constitution_id": c.constitution_id,
        "name": c.name,
        "version": c.version,
        "status": c.status,
        "scope": c.scope,
        "scope_value": c.scope_value,
        "precedence": c.precedence,
        "description": c.description,
        "provenance_source": c.provenance_source,
        "provenance_owner": c.provenance_owner,
        "provenance_checksum": c.provenance_checksum,
        "effective_from": c.effective_from.isoformat() if c.effective_from else None,
        "effective_until": c.effective_until.isoformat() if c.effective_until else None,
        "maturity_mode": c.maturity_mode,
        "created_by": c.created_by,
        "created_at": c.created_at.isoformat() if c.created_at else None,
        "updated_at": c.updated_at.isoformat() if c.updated_at else None,
    }


@router.get("/constitutions")
async def list_constitutions(
    user: UserInfo = Depends(get_current_user),
    scope: GovernanceScope | None = Query(None),
    status: GovernanceStatus | None = Query(None),
    maturity_mode: GovernanceMaturityMode | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    async with async_session() as session:
        q = select(GovernanceConstitution)
        if resolve_role(user) < Role.platform_admin:
            q = q.where(
                GovernanceConstitution.scope == "org", GovernanceConstitution.scope_value == (user.org_id or "")
            )
        if scope:
            q = q.where(GovernanceConstitution.scope == scope)
        if status:
            q = q.where(GovernanceConstitution.status == status)
        if maturity_mode:
            q = q.where(GovernanceConstitution.maturity_mode == maturity_mode)
        q = q.order_by(GovernanceConstitution.updated_at.desc()).limit(limit).offset(offset)
        result = await session.execute(q)
        rows = result.scalars().all()
    return {"constitutions": [_constitution_to_dict(r) for r in rows]}


@router.post("/constitutions", status_code=201)
async def create_constitution(body: ConstitutionCreate, user: UserInfo = Depends(get_current_user)):
    _require_governance_admin(user)
    scope, scope_value, _org_id = _normalize_governance_scope(user, body.scope, body.scope_value)
    if body.maturity_mode not in VALID_MATURITY_MODES:
        raise HTTPException(400, f"Invalid maturity_mode: {body.maturity_mode}")

    cid = str(uuid.uuid4())
    row = GovernanceConstitution(
        constitution_id=cid,
        name=body.name,
        version=1,
        status="draft",
        scope=scope,
        scope_value=scope_value,
        precedence=body.precedence,
        description=body.description,
        provenance_source=body.provenance_source,
        provenance_owner=body.provenance_owner,
        maturity_mode=body.maturity_mode,
        effective_from=body.effective_from,
        effective_until=body.effective_until,
        created_by=user.username,
    )
    async with async_session() as session:
        session.add(row)
        session.add(
            _audit(
                user,
                "governance.constitution.create",
                "ok",
                f"Created constitution '{body.name}'",
                {"constitution_id": cid},
            )
        )
        await session.commit()
        await session.refresh(row)
    return _constitution_to_dict(row)


@router.get("/constitutions/{constitution_id}")
async def get_constitution(constitution_id: str, user: UserInfo = Depends(get_current_user)):
    async with async_session() as session:
        q = select(GovernanceConstitution).where(GovernanceConstitution.constitution_id == constitution_id)
        q = q.order_by(GovernanceConstitution.version.desc()).limit(1)
        result = await session.execute(q)
        row = result.scalar_one_or_none()
        if not row:
            raise HTTPException(404, "Constitution not found")
        _ensure_constitution_access(user, row)

        cq = (
            select(GovernanceClause)
            .where(GovernanceClause.constitution_id == constitution_id)
            .order_by(GovernanceClause.priority.desc())
        )
        clause_result = await session.execute(cq)
        clauses = clause_result.scalars().all()

    return {
        **_constitution_to_dict(row),
        "clauses": [_clause_to_dict(c) for c in clauses],
    }


@router.put("/constitutions/{constitution_id}")
async def update_constitution(
    constitution_id: str, body: ConstitutionUpdate, user: UserInfo = Depends(get_current_user)
):
    _require_governance_admin(user)

    async with async_session() as session:
        q = (
            select(GovernanceConstitution)
            .where(
                GovernanceConstitution.constitution_id == constitution_id,
            )
            .order_by(GovernanceConstitution.version.desc())
            .limit(1)
        )
        result = await session.execute(q)
        row = result.scalar_one_or_none()
        if not row:
            raise HTTPException(404, "Constitution not found")
        _ensure_constitution_access(user, row, write=True)
        if row.status != "draft":
            raise HTTPException(409, "Only draft constitutions can be edited")

        if body.name is not None:
            row.name = body.name
        if body.description is not None:
            row.description = body.description
        if body.precedence is not None:
            row.precedence = body.precedence
        if body.maturity_mode is not None:
            if body.maturity_mode not in VALID_MATURITY_MODES:
                raise HTTPException(400, f"Invalid maturity_mode: {body.maturity_mode}")
            row.maturity_mode = body.maturity_mode
        if body.effective_from is not None:
            row.effective_from = body.effective_from
        if body.effective_until is not None:
            row.effective_until = body.effective_until
        row.updated_at = datetime.now(UTC)

        session.add(
            _audit(
                user,
                "governance.constitution.update",
                "ok",
                f"Updated constitution '{row.name}'",
                {"constitution_id": constitution_id},
            )
        )
        await session.commit()
        await session.refresh(row)
    return _constitution_to_dict(row)


@router.post("/constitutions/{constitution_id}/activate")
async def activate_constitution(
    constitution_id: str, user: UserInfo = Depends(get_current_user), dry_run: bool = Query(False)
):
    _require_governance_admin(user)

    async with async_session() as session:
        q = (
            select(GovernanceConstitution)
            .where(
                GovernanceConstitution.constitution_id == constitution_id,
            )
            .order_by(GovernanceConstitution.version.desc())
            .limit(1)
        )
        result = await session.execute(q)
        row = result.scalar_one_or_none()
        if not row:
            raise HTTPException(404, "Constitution not found")
        _ensure_constitution_access(user, row, write=True)
        if row.status not in ("draft", "deprecated"):
            raise HTTPException(409, f"Cannot activate constitution in status '{row.status}'")

        cq = select(GovernanceClause).where(GovernanceClause.constitution_id == constitution_id)
        clause_result = await session.execute(cq)
        clauses = clause_result.scalars().all()

        checksum = hashlib.sha256("|".join(sorted(c.clause_id for c in clauses)).encode()).hexdigest()[:32]

        if dry_run:
            return {
                "dry_run": True,
                "constitution_id": constitution_id,
                "clause_count": len(clauses),
                "checksum": checksum,
                "current_status": row.status,
                "would_activate": True,
            }

        await session.execute(
            update(GovernanceConstitution)
            .where(
                and_(
                    GovernanceConstitution.constitution_id == constitution_id,
                    GovernanceConstitution.status == "active",
                    GovernanceConstitution.id != row.id,
                )
            )
            .values(status="deprecated", updated_at=datetime.now(UTC))
        )

        row.status = "active"
        row.provenance_checksum = checksum
        row.updated_at = datetime.now(UTC)
        session.add(
            _audit(
                user,
                "governance.constitution.activate",
                "ok",
                f"Activated constitution '{row.name}' v{row.version}",
                {"constitution_id": constitution_id, "checksum": checksum},
            )
        )
        await session.commit()
        await session.refresh(row)
    return _constitution_to_dict(row)


@router.post("/constitutions/{constitution_id}/deprecate")
async def deprecate_constitution(constitution_id: str, user: UserInfo = Depends(get_current_user)):
    _require_governance_admin(user)

    async with async_session() as session:
        q = (
            select(GovernanceConstitution)
            .where(
                GovernanceConstitution.constitution_id == constitution_id,
            )
            .order_by(GovernanceConstitution.version.desc())
            .limit(1)
        )
        result = await session.execute(q)
        row = result.scalar_one_or_none()
        if not row:
            raise HTTPException(404, "Constitution not found")
        _ensure_constitution_access(user, row, write=True)
        if row.status != "active":
            raise HTTPException(409, "Only active constitutions can be deprecated")

        row.status = "deprecated"
        row.updated_at = datetime.now(UTC)
        session.add(
            _audit(
                user,
                "governance.constitution.deprecate",
                "ok",
                f"Deprecated constitution '{row.name}' v{row.version}",
                {"constitution_id": constitution_id},
            )
        )
        await session.commit()
        await session.refresh(row)
    return _constitution_to_dict(row)


@router.get("/constitutions/{constitution_id}/versions")
async def list_constitution_versions(constitution_id: str, user: UserInfo = Depends(get_current_user)):
    async with async_session() as session:
        q = (
            select(GovernanceConstitution)
            .where(GovernanceConstitution.constitution_id == constitution_id)
            .order_by(GovernanceConstitution.version.desc())
        )
        result = await session.execute(q)
        rows = result.scalars().all()
    if not rows:
        raise HTTPException(404, "Constitution not found")
    _ensure_constitution_access(user, rows[0])
    return {"versions": [_constitution_to_dict(r) for r in rows]}


@router.post("/constitutions/{constitution_id}/clone", status_code=201)
async def clone_constitution(constitution_id: str, user: UserInfo = Depends(get_current_user)):
    _require_governance_admin(user)

    async with async_session() as session:
        q = (
            select(GovernanceConstitution)
            .where(
                GovernanceConstitution.constitution_id == constitution_id,
            )
            .order_by(GovernanceConstitution.version.desc())
            .limit(1)
        )
        result = await session.execute(q)
        src = result.scalar_one_or_none()
        if not src:
            raise HTTPException(404, "Constitution not found")
        _ensure_constitution_access(user, src, write=True)

        max_ver_q = select(func.max(GovernanceConstitution.version)).where(
            GovernanceConstitution.constitution_id == constitution_id
        )
        max_ver = (await session.execute(max_ver_q)).scalar() or 0

        new_row = GovernanceConstitution(
            constitution_id=constitution_id,
            name=src.name,
            version=max_ver + 1,
            status="draft",
            scope=src.scope,
            scope_value=src.scope_value,
            precedence=src.precedence,
            description=src.description,
            provenance_source=src.provenance_source,
            provenance_owner=src.provenance_owner,
            maturity_mode=src.maturity_mode,
            effective_from=src.effective_from,
            effective_until=src.effective_until,
            created_by=user.username,
        )
        session.add(new_row)

        cq = select(GovernanceClause).where(GovernanceClause.constitution_id == constitution_id)
        clause_result = await session.execute(cq)
        for c in clause_result.scalars().all():
            session.add(
                GovernanceClause(
                    clause_id=str(uuid.uuid4()),
                    constitution_id=constitution_id,
                    category=c.category,
                    constraint_kind=c.constraint_kind,
                    statement=c.statement,
                    machine_rule=c.machine_rule,
                    applicability=c.applicability,
                    evidence_requirements=c.evidence_requirements,
                    actions=c.actions,
                    validation_recipe_id=c.validation_recipe_id,
                    enabled=c.enabled,
                    priority=c.priority,
                )
            )

        session.add(
            _audit(
                user,
                "governance.constitution.clone",
                "ok",
                f"Cloned constitution '{src.name}' to v{max_ver + 1}",
                {"constitution_id": constitution_id, "new_version": max_ver + 1},
            )
        )
        await session.commit()
        await session.refresh(new_row)
    return _constitution_to_dict(new_row)


# ---------------------------------------------------------------------------
# Clause CRUD
# ---------------------------------------------------------------------------


class ClauseCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    category: GovernanceCategory = Field("quality")
    constraint_kind: GovernanceConstraintKind = Field("guiding")
    statement: str = Field("")
    machine_rule: ClauseMachineRule | None = None
    applicability: ClauseApplicability | None = None
    evidence_requirements: ClauseEvidenceRequirements | None = None
    actions: ClauseActions | None = None
    validation_recipe_id: str | None = None
    enabled: bool = Field(True)
    priority: int = Field(0)


class ClauseUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    category: GovernanceCategory | None = None
    constraint_kind: GovernanceConstraintKind | None = None
    statement: str | None = None
    machine_rule: ClauseMachineRule | None = None
    applicability: ClauseApplicability | None = None
    evidence_requirements: ClauseEvidenceRequirements | None = None
    actions: ClauseActions | None = None
    validation_recipe_id: str | None = None
    enabled: bool | None = None
    priority: int | None = None


class ClauseMachineRule(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ClauseApplicability(BaseModel):
    model_config = ConfigDict(extra="forbid")

    languages: list[str] | None = Field(None, max_length=50)


class ClauseEvidenceRequirements(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ClauseActions(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _clause_doc_payload(doc: BaseModel | None) -> dict[str, Any] | None:
    return doc.model_dump(exclude_none=True) if doc is not None else None


def _clause_to_dict(c: GovernanceClause) -> dict:
    return {
        "id": c.id,
        "clause_id": c.clause_id,
        "constitution_id": c.constitution_id,
        "category": c.category,
        "constraint_kind": c.constraint_kind,
        "statement": c.statement,
        "machine_rule": c.machine_rule,
        "applicability": c.applicability,
        "evidence_requirements": c.evidence_requirements,
        "actions": c.actions,
        "validation_recipe_id": c.validation_recipe_id,
        "enabled": c.enabled,
        "priority": c.priority,
    }


@router.get("/constitutions/{constitution_id}/clauses")
async def list_clauses(constitution_id: str, user: UserInfo = Depends(get_current_user)):
    async with async_session() as session:
        parent = (
            await session.execute(
                select(GovernanceConstitution)
                .where(GovernanceConstitution.constitution_id == constitution_id)
                .order_by(GovernanceConstitution.version.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if not parent:
            raise HTTPException(404, "Constitution not found")
        _ensure_constitution_access(user, parent)
        q = (
            select(GovernanceClause)
            .where(GovernanceClause.constitution_id == constitution_id)
            .order_by(GovernanceClause.priority.desc())
        )
        result = await session.execute(q)
        rows = result.scalars().all()
    return {"clauses": [_clause_to_dict(r) for r in rows]}


@router.post("/constitutions/{constitution_id}/clauses", status_code=201)
async def create_clause(constitution_id: str, body: ClauseCreate, user: UserInfo = Depends(get_current_user)):
    _require_governance_admin(user)
    if body.category not in VALID_CATEGORIES:
        raise HTTPException(400, f"Invalid category: {body.category}")
    if body.constraint_kind not in VALID_CONSTRAINT_KINDS:
        raise HTTPException(400, f"Invalid constraint_kind: {body.constraint_kind}")

    cid = str(uuid.uuid4())
    row = GovernanceClause(
        clause_id=cid,
        constitution_id=constitution_id,
        category=body.category,
        constraint_kind=body.constraint_kind,
        statement=body.statement,
        machine_rule=_clause_doc_payload(body.machine_rule),
        applicability=_clause_doc_payload(body.applicability),
        evidence_requirements=_clause_doc_payload(body.evidence_requirements),
        actions=_clause_doc_payload(body.actions),
        validation_recipe_id=body.validation_recipe_id,
        enabled=body.enabled,
        priority=body.priority,
    )
    async with async_session() as session:
        parent = (
            await session.execute(
                select(GovernanceConstitution)
                .where(GovernanceConstitution.constitution_id == constitution_id)
                .order_by(GovernanceConstitution.version.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if not parent:
            raise HTTPException(404, "Constitution not found")
        _ensure_constitution_access(user, parent, write=True)
        session.add(row)
        session.add(
            _audit(
                user,
                "governance.clause.create",
                "ok",
                f"Created clause in constitution {constitution_id}",
                {"clause_id": cid, "constitution_id": constitution_id},
            )
        )
        await session.commit()
        await session.refresh(row)
    return _clause_to_dict(row)


@router.put("/clauses/{clause_id}")
async def update_clause(clause_id: str, body: ClauseUpdate, user: UserInfo = Depends(get_current_user)):
    _require_governance_admin(user)

    async with async_session() as session:
        q = select(GovernanceClause).where(GovernanceClause.clause_id == clause_id)
        result = await session.execute(q)
        row = result.scalar_one_or_none()
        if not row:
            raise HTTPException(404, "Clause not found")
        parent = (
            await session.execute(
                select(GovernanceConstitution)
                .where(GovernanceConstitution.constitution_id == row.constitution_id)
                .order_by(GovernanceConstitution.version.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if parent:
            _ensure_constitution_access(user, parent, write=True)

        if body.category is not None:
            if body.category not in VALID_CATEGORIES:
                raise HTTPException(400, f"Invalid category: {body.category}")
            row.category = body.category
        if body.constraint_kind is not None:
            if body.constraint_kind not in VALID_CONSTRAINT_KINDS:
                raise HTTPException(400, f"Invalid constraint_kind: {body.constraint_kind}")
            row.constraint_kind = body.constraint_kind
        if body.statement is not None:
            row.statement = body.statement
        if body.machine_rule is not None:
            row.machine_rule = _clause_doc_payload(body.machine_rule)
        if body.applicability is not None:
            row.applicability = _clause_doc_payload(body.applicability)
        if body.evidence_requirements is not None:
            row.evidence_requirements = _clause_doc_payload(body.evidence_requirements)
        if body.actions is not None:
            row.actions = _clause_doc_payload(body.actions)
        if body.validation_recipe_id is not None:
            row.validation_recipe_id = body.validation_recipe_id
        if body.enabled is not None:
            row.enabled = body.enabled
        if body.priority is not None:
            row.priority = body.priority

        session.add(
            _audit(user, "governance.clause.update", "ok", f"Updated clause {clause_id}", {"clause_id": clause_id})
        )
        await session.commit()
        await session.refresh(row)
    return _clause_to_dict(row)


@router.delete("/clauses/{clause_id}")
async def delete_clause(clause_id: str, user: UserInfo = Depends(get_current_user)):
    _require_governance_admin(user)

    async with async_session() as session:
        q = select(GovernanceClause).where(GovernanceClause.clause_id == clause_id)
        result = await session.execute(q)
        row = result.scalar_one_or_none()
        if not row:
            raise HTTPException(404, "Clause not found")
        parent = (
            await session.execute(
                select(GovernanceConstitution)
                .where(GovernanceConstitution.constitution_id == row.constitution_id)
                .order_by(GovernanceConstitution.version.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if parent:
            _ensure_constitution_access(user, parent, write=True)
        await session.delete(row)
        session.add(
            _audit(user, "governance.clause.delete", "ok", f"Deleted clause {clause_id}", {"clause_id": clause_id})
        )
        await session.commit()
    return {"deleted": clause_id}


# ---------------------------------------------------------------------------
# Standalone Policy CRUD
# ---------------------------------------------------------------------------


class PolicyDefCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(..., min_length=1, max_length=256)
    description: str = Field("", max_length=8192)
    scope: GovernanceScope = Field("org")
    scope_value: str = Field("", max_length=64)
    org_id: str = Field("", max_length=64)
    category: GovernanceCategory = Field("quality")
    constraint_kind: GovernanceConstraintKind = Field("guiding")
    rule_type: GovernanceRuleType = Field("threshold")
    rule_config: dict[str, Any] = Field(default_factory=dict)
    enabled: bool = Field(True)
    priority: int = Field(0, ge=-1_000_000, le=1_000_000)

    @field_validator("name", mode="after")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return validate_safe_text(value, field_name="name", max_length=256, allow_empty=False)

    @field_validator("scope_value", "org_id", mode="after")
    @classmethod
    def validate_scope_selectors(cls, value: str) -> str:
        return validate_safe_identifier(value, field_name="scope selector", max_length=64) if value else ""


class PolicyDefUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str | None = Field(None, min_length=1, max_length=256)
    description: str | None = Field(None, max_length=8192)
    rule_config: dict[str, Any] | None = None
    enabled: bool | None = None
    priority: int | None = Field(None, ge=-1_000_000, le=1_000_000)
    category: GovernanceCategory | None = None
    constraint_kind: GovernanceConstraintKind | None = None

    @field_validator("name", mode="after")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return validate_safe_text(value, field_name="name", max_length=256, allow_empty=False)


def _policy_to_dict(p: GovernancePolicyDef) -> dict:
    return {
        "id": p.id,
        "policy_id": p.policy_id,
        "name": p.name,
        "description": p.description,
        "scope": p.scope,
        "scope_value": p.scope_value,
        "org_id": p.org_id,
        "category": p.category,
        "constraint_kind": p.constraint_kind,
        "rule_type": p.rule_type,
        "rule_config": p.rule_config,
        "enabled": p.enabled,
        "priority": p.priority,
        "created_by": p.created_by,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
    }


@router.get("/policies")
async def list_policies(
    user: UserInfo = Depends(get_current_user),
    scope: GovernanceScope | None = Query(None),
    category: GovernanceCategory | None = Query(None),
    rule_type: GovernanceRuleType | None = Query(None),
    org_id: str | None = Query(None, max_length=64),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    org_id = _safe_optional_org_id(org_id)
    async with async_session() as session:
        q = select(GovernancePolicyDef)
        if resolve_role(user) < Role.platform_admin:
            q = q.where(GovernancePolicyDef.scope == "org", GovernancePolicyDef.org_id == (user.org_id or ""))
        if scope:
            q = q.where(GovernancePolicyDef.scope == scope)
        if category:
            q = q.where(GovernancePolicyDef.category == category)
        if rule_type:
            q = q.where(GovernancePolicyDef.rule_type == rule_type)
        if org_id:
            if resolve_role(user) < Role.platform_admin and org_id != (user.org_id or "").strip():
                raise HTTPException(403, "Not authorized for org scope")
            q = q.where(GovernancePolicyDef.org_id == org_id)
        q = q.order_by(GovernancePolicyDef.priority.desc()).limit(limit).offset(offset)
        result = await session.execute(q)
        rows = result.scalars().all()
    return {"policies": [_policy_to_dict(r) for r in rows]}


@router.post("/policies", status_code=201)
async def create_policy(body: PolicyDefCreate, user: UserInfo = Depends(get_current_user)):
    _require_governance_admin(user)
    scope, scope_value, org_id = _normalize_governance_scope(user, body.scope, body.scope_value, body.org_id)
    if body.category not in VALID_CATEGORIES:
        raise HTTPException(400, f"Invalid category: {body.category}")
    if body.constraint_kind not in VALID_CONSTRAINT_KINDS:
        raise HTTPException(400, f"Invalid constraint_kind: {body.constraint_kind}")
    if body.rule_type not in VALID_RULE_TYPES:
        raise HTTPException(400, f"Invalid rule_type: {body.rule_type}")
    rule_config = _normalize_policy_rule_config(body.rule_type, body.rule_config)

    pid = str(uuid.uuid4())
    row = GovernancePolicyDef(
        policy_id=pid,
        name=body.name,
        description=body.description,
        scope=scope,
        scope_value=scope_value,
        org_id=org_id if scope == "org" else "",
        category=body.category,
        constraint_kind=body.constraint_kind,
        rule_type=body.rule_type,
        rule_config=rule_config,
        enabled=body.enabled,
        priority=body.priority,
        created_by=user.username,
    )
    async with async_session() as session:
        session.add(row)
        session.add(_audit(user, "governance.policy.create", "ok", f"Created policy '{body.name}'", {"policy_id": pid}))
        await session.commit()
        await session.refresh(row)
    return _policy_to_dict(row)


@router.put("/policies/{policy_id}")
async def update_policy(
    policy_id: str = Path(..., min_length=1, max_length=64, pattern=SAFE_IDENTIFIER_PATTERN),
    body: PolicyDefUpdate = Body(...),
    user: UserInfo = Depends(get_current_user),
):
    _require_governance_admin(user)
    policy_id = _safe_policy_id(policy_id)

    async with async_session() as session:
        q = select(GovernancePolicyDef).where(GovernancePolicyDef.policy_id == policy_id)
        result = await session.execute(q)
        row = result.scalar_one_or_none()
        if not row:
            raise HTTPException(404, "Policy not found")
        _ensure_policy_access(user, row, write=True)

        if body.name is not None:
            row.name = body.name
        if body.description is not None:
            row.description = body.description
        if body.rule_config is not None:
            row.rule_config = _normalize_policy_rule_config(row.rule_type, body.rule_config)
        if body.enabled is not None:
            row.enabled = body.enabled
        if body.priority is not None:
            row.priority = body.priority
        if body.category is not None:
            if body.category not in VALID_CATEGORIES:
                raise HTTPException(400, f"Invalid category: {body.category}")
            row.category = body.category
        if body.constraint_kind is not None:
            if body.constraint_kind not in VALID_CONSTRAINT_KINDS:
                raise HTTPException(400, f"Invalid constraint_kind: {body.constraint_kind}")
            row.constraint_kind = body.constraint_kind
        row.updated_at = datetime.now(UTC)

        session.add(
            _audit(user, "governance.policy.update", "ok", f"Updated policy '{row.name}'", {"policy_id": policy_id})
        )
        await session.commit()
        await session.refresh(row)
    return _policy_to_dict(row)


@router.delete("/policies/{policy_id}")
async def delete_policy(
    policy_id: str = Path(..., min_length=1, max_length=64, pattern=SAFE_IDENTIFIER_PATTERN),
    user: UserInfo = Depends(get_current_user),
):
    _require_governance_admin(user)
    policy_id = _safe_policy_id(policy_id)

    async with async_session() as session:
        q = select(GovernancePolicyDef).where(GovernancePolicyDef.policy_id == policy_id)
        result = await session.execute(q)
        row = result.scalar_one_or_none()
        if not row:
            raise HTTPException(404, "Policy not found")
        _ensure_policy_access(user, row, write=True)
        await session.delete(row)
        session.add(
            _audit(user, "governance.policy.delete", "ok", f"Deleted policy '{row.name}'", {"policy_id": policy_id})
        )
        await session.commit()
    return {"deleted": policy_id}


# ---------------------------------------------------------------------------
# Effective governance — runtime query endpoint
# ---------------------------------------------------------------------------


@router.get("/effective")
async def get_effective_governance(
    request: Request,
    response: Response,
    _principal: ServicePrincipal | UserInfo = Depends(require_service_or_authenticated_user),
    org_id: str | None = Query(None, max_length=64),
    scope: GovernanceScope | None = Query(None),
    category: GovernanceCategory | None = Query(None),
    language: str | None = Query(None),
):
    """Merged active constitutions + standalone policies for a given org/scope.

    Returns a flat, prioritized list of active rules. Supports ETag for
    efficient polling by runtime consumers (Relay, Planner, MCP-TS).
    """
    org_id = _safe_optional_org_id(org_id)
    capability_matrix_payload: dict[str, Any]
    async with async_session() as session:
        cq = select(GovernanceConstitution).where(GovernanceConstitution.status == "active")
        if org_id:
            cq = cq.where((GovernanceConstitution.scope == "platform") | (GovernanceConstitution.scope_value == org_id))
        if scope:
            cq = cq.where(GovernanceConstitution.scope == scope)
        const_result = await session.execute(cq)
        constitutions = const_result.scalars().all()

        rules: list[dict] = []

        for c in constitutions:
            clq = select(GovernanceClause).where(
                GovernanceClause.constitution_id == c.constitution_id,
                GovernanceClause.enabled == True,
            )
            if category:
                clq = clq.where(GovernanceClause.category == category)
            cl_result = await session.execute(clq)
            for cl in cl_result.scalars().all():
                if language and cl.applicability:
                    langs = cl.applicability.get("languages", [])
                    if langs and language.lower() not in [l.lower() for l in langs]:
                        continue
                rules.append(
                    {
                        "source": "constitution",
                        "constitution_id": c.constitution_id,
                        "constitution_name": c.name,
                        "maturity_mode": c.maturity_mode,
                        "scope": c.scope,
                        "scope_precedence": SCOPE_PRECEDENCE.get(c.scope, 99),
                        "precedence": c.precedence,
                        "clause_id": cl.clause_id,
                        "category": cl.category,
                        "constraint_kind": cl.constraint_kind,
                        "statement": cl.statement,
                        "machine_rule": cl.machine_rule,
                        "applicability": cl.applicability,
                        "evidence_requirements": cl.evidence_requirements,
                        "actions": cl.actions,
                        "priority": cl.priority,
                    }
                )

        pq = select(GovernancePolicyDef).where(GovernancePolicyDef.enabled == True)
        if org_id:
            pq = pq.where((GovernancePolicyDef.org_id == "") | (GovernancePolicyDef.org_id == org_id))
        if scope:
            pq = pq.where(GovernancePolicyDef.scope == scope)
        if category:
            pq = pq.where(GovernancePolicyDef.category == category)
        pol_result = await session.execute(pq)
        for p in pol_result.scalars().all():
            rules.append(
                {
                    "source": "policy",
                    "policy_id": p.policy_id,
                    "policy_name": p.name,
                    "scope": p.scope,
                    "scope_precedence": SCOPE_PRECEDENCE.get(p.scope, 99),
                    "precedence": p.priority,
                    "category": p.category,
                    "constraint_kind": p.constraint_kind,
                    "rule_type": p.rule_type,
                    "rule_config": p.rule_config,
                    "priority": p.priority,
                }
            )
        matrix_global_row, matrix_overrides = await _fetch_capability_matrix_rows(session, org_id)
        matrix_global_doc = _capability_matrix_global_doc(matrix_global_row)
        capability_matrix_payload = {
            "version": 1,
            "mode": matrix_global_doc["mode"],
            "global_optimizations_enabled": matrix_global_doc["global_optimizations_enabled"],
            "source_policy_id": matrix_global_doc["source_policy_id"],
            "supported_capabilities": sorted(CAPABILITY_MATRIX_KEYS),
            "overrides": matrix_overrides,
        }

    rules.sort(
        key=lambda r: (
            0 if r["constraint_kind"] == "hard" else (1 if r["constraint_kind"] == "guiding" else 2),
            r["scope_precedence"],
            -r["precedence"],
            -r["priority"],
        )
    )

    etag = _compute_capability_matrix_etag(
        {
            "rules": rules,
            "capability_matrix": capability_matrix_payload,
        }
    )
    response.headers["ETag"] = f'"{etag}"'

    if_none_match = request.headers.get("if-none-match", "").strip('"')
    if if_none_match == etag:
        response.status_code = 304
        return None

    return {
        "rules": rules,
        "total": len(rules),
        "capability_matrix": capability_matrix_payload,
        "etag": etag,
    }


# ---------------------------------------------------------------------------
# Capability matrix control plane
# ---------------------------------------------------------------------------


class CapabilityMatrixGlobalUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    mode: CapabilityMatrixMode = Field("enforced")
    global_optimizations_enabled: bool = Field(False)
    org_id: str = Field("", max_length=64)

    @field_validator("org_id", mode="after")
    @classmethod
    def validate_org_id(cls, value: str) -> str:
        return validate_safe_identifier(value, field_name="org_id", max_length=64) if value else ""


class CapabilityMatrixOverrideUpsert(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str | None = Field(None, min_length=1, max_length=256)
    org_id: str = Field("", max_length=64)
    scope: GovernanceScope = Field("platform")
    scope_value: str = Field("", max_length=64)
    enabled: bool = Field(True)
    selector_type: CapabilityMatrixSelectorType = Field(...)
    selector: str = Field(..., min_length=1, max_length=256)
    priority: int = Field(0, ge=-1_000_000, le=1_000_000)
    capabilities: dict[str, bool] = Field(default_factory=dict)

    @field_validator("name", mode="after")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return validate_safe_text(value, field_name="name", max_length=256, allow_empty=False)

    @field_validator("org_id", "scope_value", mode="after")
    @classmethod
    def validate_scope_selectors(cls, value: str) -> str:
        return validate_safe_identifier(value, field_name="scope selector", max_length=64) if value else ""

    @field_validator("selector", mode="after")
    @classmethod
    def validate_selector(cls, value: str) -> str:
        return validate_safe_text(value, field_name="selector", max_length=256, allow_empty=False)


@router.get("/capability-matrix/effective")
async def get_effective_capability_matrix(
    request: Request,
    response: Response,
    _principal: ServicePrincipal | UserInfo = Depends(require_service_or_authenticated_user),
    org_id: str | None = Query(None, max_length=64),
):
    org_id = _safe_optional_org_id(org_id)
    async with async_session() as session:
        global_row, overrides = await _fetch_capability_matrix_rows(session, org_id)
    payload = {
        "version": 1,
        "mode": _capability_matrix_global_doc(global_row)["mode"],
        "global_optimizations_enabled": _capability_matrix_global_doc(global_row)["global_optimizations_enabled"],
        "source_policy_id": _capability_matrix_global_doc(global_row)["source_policy_id"],
        "supported_capabilities": sorted(CAPABILITY_MATRIX_KEYS),
        "overrides": overrides,
    }
    etag = _compute_capability_matrix_etag(payload)
    response.headers["ETag"] = f'"{etag}"'
    if_none_match = request.headers.get("if-none-match", "").strip('"')
    if if_none_match == etag:
        response.status_code = 304
        return None
    payload["etag"] = etag
    payload["total"] = len(overrides)
    return payload


@router.put("/capability-matrix/global")
async def upsert_capability_matrix_global(
    body: CapabilityMatrixGlobalUpdate,
    user: UserInfo = Depends(get_current_user),
):
    _require_platform_admin(user)
    mode = str(body.mode).strip().lower()
    if mode not in CAPABILITY_MATRIX_MODES:
        raise HTTPException(400, f"Invalid mode: {body.mode}")
    org_id = _safe_optional_org_id(body.org_id)
    async with async_session() as session:
        global_row, _ = await _fetch_capability_matrix_rows(session, org_id or None)
        if global_row is None:
            global_row = GovernancePolicyDef(
                policy_id=str(uuid.uuid4()),
                name="Capability Matrix Global",
                description="Global posture for model capability matrix",
                scope="platform",
                scope_value="",
                org_id=org_id,
                category="tooling",
                constraint_kind="hard",
                rule_type="feature_toggle",
                rule_config={},
                enabled=True,
                priority=0,
                created_by=user.username,
            )
            session.add(global_row)
        global_row.enabled = True
        global_row.scope = "platform"
        global_row.scope_value = ""
        global_row.org_id = org_id
        global_row.rule_type = "feature_toggle"
        global_row.rule_config = {
            "kind": CAPABILITY_MATRIX_KIND,
            "row_type": CAPABILITY_MATRIX_GLOBAL_ROW_TYPE,
            "version": 1,
            "mode": mode,
            "global_optimizations_enabled": bool(body.global_optimizations_enabled),
        }
        global_row.updated_at = datetime.now(UTC)
        session.add(
            _audit(
                user,
                "governance.capability_matrix.global.upsert",
                "ok",
                f"Updated capability matrix global posture mode={mode}",
                {
                    "policy_id": global_row.policy_id,
                    "org_id": org_id,
                    "mode": mode,
                    "global_optimizations_enabled": bool(body.global_optimizations_enabled),
                },
            )
        )
        await session.commit()
        await session.refresh(global_row)
    return {
        "policy_id": global_row.policy_id,
        "mode": mode,
        "global_optimizations_enabled": bool(body.global_optimizations_enabled),
    }


@router.post("/capability-matrix/overrides", status_code=201)
async def create_capability_matrix_override(
    body: CapabilityMatrixOverrideUpsert,
    user: UserInfo = Depends(get_current_user),
):
    _require_platform_admin(user)
    selector_type = str(body.selector_type).strip().lower()
    if selector_type not in CAPABILITY_MATRIX_SELECTOR_TYPES:
        raise HTTPException(400, f"Invalid selector_type: {body.selector_type}")
    if body.scope not in VALID_SCOPES:
        raise HTTPException(400, f"Invalid scope: {body.scope}")
    selector = _safe_capability_selector(body.selector)
    org_id = _safe_optional_org_id(body.org_id)
    capabilities = _normalize_capability_key_map(body.capabilities)
    policy_id = str(uuid.uuid4())
    policy_name = validate_safe_text(
        body.name or f"Capability Override: {selector_type}:{selector}",
        field_name="name",
        max_length=256,
        allow_empty=False,
    )
    async with async_session() as session:
        await _ensure_selector_is_canonical(
            session,
            selector_type=selector_type,
            selector=selector,
        )
        await _ensure_no_selector_conflict(
            session,
            selector_type=selector_type,
            selector=selector,
            org_id=org_id,
        )
        row = GovernancePolicyDef(
            policy_id=policy_id,
            name=policy_name,
            description="Capability matrix override row",
            scope=body.scope,
            scope_value=body.scope_value,
            org_id=org_id,
            category="tooling",
            constraint_kind="hard",
            rule_type="feature_toggle",
            rule_config={
                "kind": CAPABILITY_MATRIX_KIND,
                "row_type": CAPABILITY_MATRIX_OVERRIDE_ROW_TYPE,
                "version": 1,
                "selector_type": selector_type,
                "selector": selector,
                "priority": int(body.priority),
                "capabilities": capabilities,
            },
            enabled=bool(body.enabled),
            priority=int(body.priority),
            created_by=user.username,
        )
        session.add(row)
        session.add(
            _audit(
                user,
                "governance.capability_matrix.override.create",
                "ok",
                f"Created capability matrix override {selector_type}:{selector}",
                {
                    "policy_id": policy_id,
                    "selector_type": selector_type,
                    "selector": selector,
                    "priority": int(body.priority),
                    "org_id": org_id,
                },
            )
        )
        await session.commit()
        await session.refresh(row)
    override = _to_capability_override(row)
    if not override:
        raise HTTPException(500, "Failed to materialize override")
    return override


@router.put("/capability-matrix/overrides/{policy_id}")
async def upsert_capability_matrix_override(
    policy_id: str = Path(..., min_length=1, max_length=64, pattern=SAFE_IDENTIFIER_PATTERN),
    body: CapabilityMatrixOverrideUpsert = Body(...),
    user: UserInfo = Depends(get_current_user),
):
    _require_platform_admin(user)
    policy_id = _safe_policy_id(policy_id)
    selector_type = str(body.selector_type).strip().lower()
    if selector_type not in CAPABILITY_MATRIX_SELECTOR_TYPES:
        raise HTTPException(400, f"Invalid selector_type: {body.selector_type}")
    if body.scope not in VALID_SCOPES:
        raise HTTPException(400, f"Invalid scope: {body.scope}")
    selector = _safe_capability_selector(body.selector)
    org_id = _safe_optional_org_id(body.org_id)
    capabilities = _normalize_capability_key_map(body.capabilities)
    async with async_session() as session:
        q = select(GovernancePolicyDef).where(GovernancePolicyDef.policy_id == policy_id)
        existing = (await session.execute(q)).scalar_one_or_none()
        if not existing:
            raise HTTPException(404, "Capability matrix override not found")
        if not _is_capability_matrix_row(existing):
            raise HTTPException(409, "Policy exists but is not a capability matrix row")
        await _ensure_selector_is_canonical(
            session,
            selector_type=selector_type,
            selector=selector,
        )
        await _ensure_no_selector_conflict(
            session,
            selector_type=selector_type,
            selector=selector,
            org_id=org_id,
            exclude_policy_id=policy_id,
        )
        existing.name = validate_safe_text(
            body.name or existing.name or f"Capability Override: {selector_type}:{selector}",
            field_name="name",
            max_length=256,
            allow_empty=False,
        )
        existing.description = "Capability matrix override row"
        existing.scope = body.scope
        existing.scope_value = body.scope_value
        existing.org_id = org_id
        existing.category = "tooling"
        existing.constraint_kind = "hard"
        existing.rule_type = "feature_toggle"
        existing.enabled = bool(body.enabled)
        existing.priority = int(body.priority)
        existing.rule_config = {
            "kind": CAPABILITY_MATRIX_KIND,
            "row_type": CAPABILITY_MATRIX_OVERRIDE_ROW_TYPE,
            "version": 1,
            "selector_type": selector_type,
            "selector": selector,
            "priority": int(body.priority),
            "capabilities": capabilities,
        }
        existing.updated_at = datetime.now(UTC)
        session.add(
            _audit(
                user,
                "governance.capability_matrix.override.update",
                "ok",
                f"Updated capability matrix override {selector_type}:{selector}",
                {
                    "policy_id": policy_id,
                    "selector_type": selector_type,
                    "selector": selector,
                    "priority": int(body.priority),
                    "org_id": org_id,
                },
            )
        )
        await session.commit()
        await session.refresh(existing)
    override = _to_capability_override(existing)
    if not override:
        raise HTTPException(500, "Failed to materialize override")
    return override


@router.delete("/capability-matrix/overrides/{policy_id}")
async def delete_capability_matrix_override(
    policy_id: str = Path(..., min_length=1, max_length=64, pattern=SAFE_IDENTIFIER_PATTERN),
    user: UserInfo = Depends(get_current_user),
):
    _require_platform_admin(user)
    policy_id = _safe_policy_id(policy_id)
    async with async_session() as session:
        q = select(GovernancePolicyDef).where(GovernancePolicyDef.policy_id == policy_id)
        existing = (await session.execute(q)).scalar_one_or_none()
        if not existing:
            raise HTTPException(404, "Capability matrix override not found")
        if not _is_capability_matrix_row(existing):
            raise HTTPException(409, "Policy exists but is not a capability matrix row")
        cfg = existing.rule_config if isinstance(existing.rule_config, dict) else {}
        if cfg.get("row_type") != CAPABILITY_MATRIX_OVERRIDE_ROW_TYPE:
            raise HTTPException(409, "Global row cannot be deleted from override endpoint")
        await session.delete(existing)
        session.add(
            _audit(
                user,
                "governance.capability_matrix.override.delete",
                "ok",
                f"Deleted capability matrix override {policy_id}",
                {"policy_id": policy_id},
            )
        )
        await session.commit()
    return {"deleted": policy_id}


# ---------------------------------------------------------------------------
# Overview / summary
# ---------------------------------------------------------------------------


@router.get("/summary")
async def governance_summary(user: UserInfo = Depends(get_current_user)):
    """Dashboard summary: counts by status, maturity mode distribution, recent changes."""
    async with async_session() as session:
        status_q = select(
            GovernanceConstitution.status,
            func.count(GovernanceConstitution.id),
        ).group_by(GovernanceConstitution.status)
        status_result = await session.execute(status_q)
        status_counts = {row[0]: row[1] for row in status_result.all()}

        maturity_q = (
            select(
                GovernanceConstitution.maturity_mode,
                func.count(GovernanceConstitution.id),
            )
            .where(GovernanceConstitution.status == "active")
            .group_by(GovernanceConstitution.maturity_mode)
        )
        maturity_result = await session.execute(maturity_q)
        maturity_counts = {row[0]: row[1] for row in maturity_result.all()}

        policy_count_q = select(func.count(GovernancePolicyDef.id))
        policy_count = (await session.execute(policy_count_q)).scalar() or 0

        recent_q = select(GovernanceConstitution).order_by(GovernanceConstitution.updated_at.desc()).limit(5)
        recent_result = await session.execute(recent_q)
        recent = recent_result.scalars().all()

    return {
        "constitution_status_counts": status_counts,
        "active_maturity_modes": maturity_counts,
        "total_policies": policy_count,
        "recent_constitutions": [_constitution_to_dict(r) for r in recent],
    }
