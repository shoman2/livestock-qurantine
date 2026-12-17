#!/usr/bin/env python3
"""MAFRA (data.mafra.go.kr) & data.go.kr OpenAPI client module for livestock statistics."""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from typing import Any

MAFRA_BASE_URL = "http://211.237.50.150:7080/openapi"


class MafraApiError(RuntimeError):
    """Raised when MAFRA or data.go.kr OpenAPI returns an error."""


def parse_int(val: Any) -> int:
    if val is None:
        return 0
    s = str(val).strip().replace(",", "")
    if not s:
        return 0
    try:
        return max(0, int(float(s)))
    except ValueError:
        return 0


def _pick(row: dict[str, Any], candidates: tuple[str, ...]) -> str:
    lower_map = {str(k).lower(): v for k, v in row.items()}
    for key in candidates:
        if key in row and row[key] not in (None, ""):
            return str(row[key]).strip()
        lk = key.lower()
        if lk in lower_map and lower_map[lk] not in (None, ""):
            return str(lower_map[lk]).strip()
    return ""


def _parse_mafra_response(raw_text: str, grid_id: str) -> tuple[list[dict[str, Any]], int]:
    stripped = raw_text.lstrip()
    if stripped.startswith("{"):
        payload = json.loads(raw_text)
        # MAFRA Grid JSON: { "<grid_id>": { "totalCnt": N, "result": {"code": "INFO-000", ...}, "row": [...] } }
        container = payload.get(grid_id)
        if container is None and payload:
            # Fallback to first dict value if grid_id key differs in case
            for val in payload.values():
                if isinstance(val, dict) and ("row" in val or "result" in val):
                    container = val
                    break
        if not isinstance(container, dict):
            # Might be top-level result error
            res = payload.get("result") or {}
            msg = res.get("message") or payload.get("message") or "알 수 없는 응답 형식"
            raise MafraApiError(f"MAFRA API 응답 오류: {msg}")

        res = container.get("result") or {}
        code = str(res.get("code", ""))
        if code and code != "INFO-000":
            raise MafraApiError(f"MAFRA API 오류 ({code}): {res.get('message', '')}")

        rows = container.get("row") or []
        total_cnt = int(container.get("totalCnt") or len(rows))
        return rows, total_cnt

    if stripped.startswith("<"):
        root = ET.fromstring(raw_text)
        code = (root.findtext(".//result/code") or root.findtext(".//code") or "").strip()
        msg = (root.findtext(".//result/message") or root.findtext(".//message") or "").strip()
        if code and code != "INFO-000":
            raise MafraApiError(f"MAFRA API 오류 ({code}): {msg}")
        total_cnt = parse_int(root.findtext(".//totalCnt"))
        rows = []
        for item in root.findall(".//row"):
            rows.append({child.tag: (child.text or "") for child in item})
        return rows, total_cnt or len(rows)

    raise MafraApiError("MAFRA API 응답이 JSON 또는 XML 형식이 아닙니다.")


def fetch_mafra_grid(
    api_key: str,
    grid_id: str,
    response_type: str = "json",
    extra_params: dict[str, str] | None = None,
    page_size: int = 1000,
    max_pages: int = 10,
    timeout: int = 15,
) -> dict[str, Any]:
    """Fetch all pages (up to max_pages) from a MAFRA Grid OpenAPI endpoint."""
    api_key = (api_key or os.environ.get("MAFRA_API_KEY", "")).strip()
    grid_id = grid_id.strip()
    if not api_key:
        raise MafraApiError("농림축산식품부(data.mafra.go.kr) API Key를 입력해 주세요.")
    if not grid_id:
        raise MafraApiError("Grid 서비스 ID (예: Grid_20240626000000000668_1)를 입력해 주세요.")

    # Allow user to paste a full MAFRA URL instead of just Grid ID
    if grid_id.startswith("http://") or grid_id.startswith("https://"):
        parsed = urllib.parse.urlparse(grid_id)
        parts = [p for p in parsed.path.split("/") if p]
        for part in parts:
            if part.startswith("Grid_"):
                grid_id = part
                break

    all_rows: list[dict[str, Any]] = []
    total_cnt = 0
    query_str = ""
    if extra_params:
        cleaned = {k: v for k, v in extra_params.items() if str(v).strip()}
        if cleaned:
            query_str = "?" + urllib.parse.urlencode(cleaned)

    for page_idx in range(max_pages):
        start = page_idx * page_size + 1
        end = (page_idx + 1) * page_size
        url = f"{MAFRA_BASE_URL}/{urllib.parse.quote(api_key)}/{response_type}/{urllib.parse.quote(grid_id)}/{start}/{end}{query_str}"

        req = urllib.request.Request(
            url,
            headers={"User-Agent": "LivestockQuarantineApp/1.0", "Accept": "application/json, application/xml"},
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw_text = resp.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as exc:
            raise MafraApiError(f"MAFRA API HTTP 오류 ({exc.code}): {exc.reason}") from exc
        except urllib.error.URLError as exc:
            raise MafraApiError(f"MAFRA API 연결 실패: {exc.reason}") from exc

        rows, page_total = _parse_mafra_response(raw_text, grid_id)
        total_cnt = max(total_cnt, page_total)
        all_rows.extend(rows)

        if not rows or len(all_rows) >= total_cnt or len(rows) < page_size:
            break

    return {
        "grid_id": grid_id,
        "total_cnt": total_cnt,
        "fetched_cnt": len(all_rows),
        "rows": all_rows,
        "sample_fields": list(all_rows[0].keys()) if all_rows else [],
    }


def normalize_cattle_row(row: dict[str, Any], species_mode: str = "auto") -> dict[str, Any] | None:
    """Map heterogeneous MAFRA/KAHIS/odcloud row fields into unified cattle_stats structure."""
    sido = _pick(row, ("CTPRVN_NM", "SIDO_NM", "SIDO", "시도", "시도명", "시_도", "도명"))
    sigungu = _pick(row, ("SIGNGU_NM", "SIGUNGU_NM", "SGG_NM", "SIGUNGU", "시군", "시군구", "시군명", "시군구명", "시_군"))
    if not sido or not sigungu:
        return None

    ref_month = (
        _pick(row, ("STDR_YM", "STD_YM", "EXAMIN_DE", "BASE_YM", "기준년월", "기준일자", "조사일자", "기준년"))
        or "최신"
    )

    h_farms = parse_int(_pick(row, ("HANWOO_FAMS", "HANWOO_FRMHS_CO", "한우농가수", "한우호수", "한우사육호수", "한우_호수")))
    h_heads = parse_int(_pick(row, ("HANWOO_HEAD_CNT", "HANWOO_BRD_CO", "한우두수", "한우사육두수", "한우_두수")))
    b_farms = parse_int(_pick(row, ("BEEF_FAMS", "YUKWOO_FRMHS_CO", "육우농가수", "육우호수", "육우사육호수", "육우_호수")))
    b_heads = parse_int(_pick(row, ("BEEF_HEAD_CNT", "YUKWOO_BRD_CO", "육우두수", "육우사육두수", "육우_두수")))

    # Some MAFRA datasets have generic 농가수(호수)/두수 + 축종(LVSTCK_KND) or separate Grids per species
    generic_farms = parse_int(_pick(row, ("FRMHS_CO", "FARM_CNT", "HO_CO", "농가수", "호수", "사육호수", "사육농가수", "전체농가수")))
    generic_heads = parse_int(_pick(row, ("BRD_CO", "HEAD_CNT", "LVSTCK_CO", "두수", "사육두수", "마릿수", "전체두수")))
    species_raw = _pick(row, ("LVSTCK_KND", "SPCS_NM", "축종", "축종명", "품종"))

    mode = species_mode
    if mode == "auto" and species_raw:
        if "한우" in species_raw:
            mode = "hanwoo_only"
        elif "육우" in species_raw:
            mode = "beef_only"

    if mode == "hanwoo_only":
        h_farms = h_farms or generic_farms
        h_heads = h_heads or generic_heads
    elif mode == "beef_only":
        b_farms = b_farms or generic_farms
        b_heads = b_heads or generic_heads
    else:
        if h_farms == 0 and b_farms == 0 and generic_farms > 0:
            h_farms = generic_farms
        if h_heads == 0 and b_heads == 0 and generic_heads > 0:
            h_heads = generic_heads

    return {
        "sido": sido,
        "sigungu": sigungu,
        "hanwoo_farms": h_farms,
        "hanwoo_heads": h_heads,
        "beef_farms": b_farms,
        "beef_heads": b_heads,
        "reference_month": ref_month,
        "species_mode": mode,
    }
