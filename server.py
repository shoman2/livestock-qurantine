#!/usr/bin/env python3
"""Backend server for National Hanwoo/Beef Cattle Breeding Scale & Quarantine Calculator."""

from __future__ import annotations

import csv
import io
import json
import math
import os
import sqlite3
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from mafra_client import MafraApiError, fetch_mafra_grid, normalize_cattle_row

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "livestock_data.db"
PORT = int(os.environ.get("PORT", "8001"))

# 가축위생방역지원본부 「전국 시군별 한우·육우 사육규모 현황」 구조 기반 초기 적재 데이터셋
# (시도, 시군구, 한우 농가수, 한우 두수, 육우 농가수, 육우 두수, 기준년월)
SEED_CATTLE_DATA = [
    # 경상북도
    ("경상북도", "안동시", 1420, 48500, 18, 920, "2026-09"),
    ("경상북도", "상주시", 1680, 56200, 25, 1340, "2026-09"),
    ("경상북도", "의성군", 1310, 46800, 12, 540, "2026-09"),
    ("경상북도", "경주시", 1590, 58400, 32, 1680, "2026-09"),
    ("경상북도", "영주시", 1120, 37900, 15, 680, "2026-09"),
    ("경상북도", "예천군", 980, 34100, 9, 410, "2026-09"),
    # 전라남도
    ("전라남도", "고흥군", 1540, 49200, 14, 520, "2026-09"),
    ("전라남도", "영암군", 1290, 45600, 28, 1420, "2026-09"),
    ("전라남도", "해남군", 1410, 47800, 19, 780, "2026-09"),
    ("전라남도", "나주시", 1220, 43900, 35, 1890, "2026-09"),
    ("전라남도", "함평군", 1080, 41200, 22, 1150, "2026-09"),
    ("전라남도", "순천시", 940, 29800, 16, 690, "2026-09"),
    # 전북특별자치도
    ("전북특별자치도", "정읍시", 1480, 62400, 42, 2350, "2026-09"),
    ("전북특별자치도", "김제시", 960, 38900, 38, 2120, "2026-09"),
    ("전북특별자치도", "완주군", 890, 33400, 27, 1480, "2026-09"),
    ("전북특별자치도", "고창군", 1050, 40100, 21, 980, "2026-09"),
    ("전북특별자치도", "남원시", 1110, 39200, 15, 620, "2026-09"),
    # 충청남도
    ("충청남도", "홍성군", 1490, 58900, 68, 3940, "2026-09"),
    ("충청남도", "예산군", 1040, 38200, 45, 2410, "2026-09"),
    ("충청남도", "서산시", 920, 35600, 52, 2890, "2026-09"),
    ("충청남도", "당진시", 840, 31400, 64, 3620, "2026-09"),
    ("충청남도", "아산시", 780, 28900, 48, 2550, "2026-09"),
    ("충청남도", "논산시", 870, 32100, 39, 1980, "2026-09"),
    # 충청북도
    ("충청북도", "충주시", 1020, 33800, 31, 1540, "2026-09"),
    ("충청북도", "청주시", 1150, 39400, 46, 2320, "2026-09"),
    ("충청북도", "음성군", 790, 27600, 34, 1790, "2026-09"),
    ("충청북도", "보은군", 860, 31200, 14, 610, "2026-09"),
    # 경기도
    ("경기도", "안성시", 1280, 59800, 185, 11400, "2026-09"),
    ("경기도", "이천시", 740, 31200, 92, 5420, "2026-09"),
    ("경기도", "화성시", 690, 28400, 118, 6890, "2026-09"),
    ("경기도", "평택시", 580, 24100, 104, 6120, "2026-09"),
    ("경기도", "포천시", 610, 25900, 88, 4950, "2026-09"),
    # 강원특별자치도
    ("강원특별자치도", "횡성군", 1180, 47600, 24, 1120, "2026-09"),
    ("강원특별자치도", "홍천군", 990, 36400, 19, 840, "2026-09"),
    ("강원특별자치도", "평창군", 760, 29800, 16, 720, "2026-09"),
    ("강원특별자치도", "춘천시", 680, 24500, 22, 990, "2026-09"),
    # 경상남도
    ("경상남도", "합천군", 1260, 45200, 17, 740, "2026-09"),
    ("경상남도", "거창군", 980, 36800, 15, 650, "2026-09"),
    ("경상남도", "산청군", 890, 31400, 11, 460, "2026-09"),
    ("경상남도", "진주시", 820, 27900, 23, 1080, "2026-09"),
    # 제주특별자치도
    ("제주특별자치도", "제주시", 510, 22400, 28, 1460, "2026-09"),
    ("제주특별자치도", "서귀포시", 430, 18900, 19, 980, "2026-09"),
]

# 시군구 및 시도 중심 좌표 (지도 마커 및 방역대 반경 표시용)
SIGUNGU_COORDS: dict[str, tuple[float, float]] = {
    "안동시": (36.5684, 128.7294),
    "상주시": (36.4109, 128.1591),
    "의성군": (36.3527, 128.6970),
    "경주시": (35.8562, 129.2247),
    "영주시": (36.8057, 128.6240),
    "예천군": (36.6546, 128.4526),
    "봉화군": (36.8931, 128.7324),
    "고흥군": (34.6047, 127.2755),
    "영암군": (34.8002, 126.6968),
    "해남군": (34.5735, 126.5993),
    "나주시": (35.0158, 126.7108),
    "함평군": (35.0659, 126.5166),
    "순천시": (34.9506, 127.4872),
    "정읍시": (35.5699, 126.8559),
    "김제시": (35.8036, 126.8807),
    "완주군": (35.9048, 127.1620),
    "고창군": (35.4358, 126.7021),
    "남원시": (35.4164, 127.3904),
    "홍성군": (36.6013, 126.6608),
    "예산군": (36.6824, 126.8447),
    "서산시": (36.7845, 126.4503),
    "당진시": (36.8897, 126.6459),
    "아산시": (36.7898, 127.0018),
    "논산시": (36.1872, 127.0987),
    "충주시": (36.9910, 127.9259),
    "청주시": (36.6424, 127.4890),
    "음성군": (36.9403, 127.6905),
    "보은군": (36.4894, 127.7295),
    "안성시": (37.0080, 127.2797),
    "이천시": (37.2720, 127.4350),
    "화성시": (37.1995, 126.8312),
    "평택시": (36.9921, 127.1129),
    "포천시": (37.8949, 127.2003),
    "횡성군": (37.4918, 127.9850),
    "홍천군": (37.6970, 127.8887),
    "평창군": (37.3705, 128.3902),
    "춘천시": (37.8813, 127.7298),
    "합천군": (35.5667, 128.1658),
    "거창군": (35.6867, 127.9095),
    "산청군": (35.4156, 127.8735),
    "진주시": (35.1800, 128.1076),
    "제주시": (33.4996, 126.5312),
    "서귀포시": (33.2541, 126.5601),
}

SIDO_FALLBACK_COORDS: dict[str, tuple[float, float]] = {
    "경기도": (37.4138, 127.5183),
    "강원특별자치도": (37.8228, 128.1555),
    "충청북도": (36.6357, 127.4914),
    "충청남도": (36.6588, 126.6728),
    "전북특별자치도": (35.8203, 127.1088),
    "전라남도": (34.8161, 126.4629),
    "경상북도": (36.5760, 128.5056),
    "경상남도": (35.2383, 128.6924),
    "제주특별자치도": (33.4890, 126.4983),
}


def attach_coords(row_dict: dict) -> dict:
    coords = SIGUNGU_COORDS.get(row_dict.get("sigungu", "")) or SIDO_FALLBACK_COORDS.get(
        row_dict.get("sido", ""), (36.3504, 127.3845)
    )
    row_dict["lat"] = coords[0]
    row_dict["lon"] = coords[1]
    return row_dict


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS cattle_stats (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sido TEXT NOT NULL,
                sigungu TEXT NOT NULL,
                hanwoo_farms INTEGER NOT NULL DEFAULT 0,
                hanwoo_heads INTEGER NOT NULL DEFAULT 0,
                beef_farms INTEGER NOT NULL DEFAULT 0,
                beef_heads INTEGER NOT NULL DEFAULT 0,
                total_farms INTEGER NOT NULL DEFAULT 0,
                total_heads INTEGER NOT NULL DEFAULT 0,
                reference_month TEXT NOT NULL,
                data_source TEXT NOT NULL DEFAULT '가축위생방역지원본부(초기적재)',
                updated_at TEXT NOT NULL,
                UNIQUE(sido, sigungu)
            );

            CREATE TABLE IF NOT EXISTS simulation_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                disease_type TEXT NOT NULL,
                target_regions_json TEXT NOT NULL,
                outbreak_farms INTEGER NOT NULL,
                culling_heads INTEGER NOT NULL,
                vaccine_target_heads INTEGER NOT NULL,
                reserve_rate REAL NOT NULL,
                vaccine_doses_needed INTEGER NOT NULL,
                vial_size INTEGER NOT NULL,
                vials_needed INTEGER NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_cattle_sido ON cattle_stats(sido);
            """
        )


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def seed_cattle_data(force: bool = False) -> int:
    with get_conn() as conn:
        count = conn.execute("SELECT COUNT(*) FROM cattle_stats").fetchone()[0]
        if count > 0 and not force:
            return 0
        now = utc_now_iso()
        for sido, sigungu, h_farms, h_heads, b_farms, b_heads, ref_month in SEED_CATTLE_DATA:
            t_farms = h_farms + b_farms
            t_heads = h_heads + b_heads
            conn.execute(
                """
                INSERT INTO cattle_stats (
                    sido, sigungu, hanwoo_farms, hanwoo_heads, beef_farms, beef_heads,
                    total_farms, total_heads, reference_month, data_source, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(sido, sigungu) DO UPDATE SET
                    hanwoo_farms=excluded.hanwoo_farms,
                    hanwoo_heads=excluded.hanwoo_heads,
                    beef_farms=excluded.beef_farms,
                    beef_heads=excluded.beef_heads,
                    total_farms=excluded.total_farms,
                    total_heads=excluded.total_heads,
                    reference_month=excluded.reference_month,
                    data_source=excluded.data_source,
                    updated_at=excluded.updated_at
                """,
                (
                    sido,
                    sigungu,
                    h_farms,
                    h_heads,
                    b_farms,
                    b_heads,
                    t_farms,
                    t_heads,
                    ref_month,
                    "가축위생방역지원본부(초기적재)",
                    now,
                ),
            )
    return len(SEED_CATTLE_DATA)


def parse_int(val: str | int | float | None) -> int:
    if val is None:
        return 0
    s = str(val).strip().replace(",", "")
    if not s:
        return 0
    return max(0, int(float(s)))


def ingest_csv_bytes(raw_bytes: bytes, source_label: str = "CSV 업로드") -> int:
    text = None
    for enc in ("utf-8-sig", "cp949", "euc-kr", "utf-8"):
        try:
            text = raw_bytes.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        raise ValueError("CSV 인코딩(UTF-8/EUC-KR/CP949)을 해석할 수 없습니다.")

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValueError("CSV 헤더가 비어 있습니다.")

    now = utc_now_iso()
    upserted = 0
    with get_conn() as conn:
        for row in reader:
            sido = (row.get("시도") or row.get("시도명") or row.get("sido") or "").strip()
            sigungu = (row.get("시군") or row.get("시군구") or row.get("시군명") or row.get("sigungu") or "").strip()
            if not sido or not sigungu:
                continue

            h_farms = parse_int(row.get("한우농가수") or row.get("한우호수") or row.get("hanwoo_farms"))
            h_heads = parse_int(row.get("한우두수") or row.get("한우사육두수") or row.get("hanwoo_heads"))
            b_farms = parse_int(row.get("육우농가수") or row.get("육우호수") or row.get("beef_farms"))
            b_heads = parse_int(row.get("육우두수") or row.get("육우사육두수") or row.get("beef_heads"))
            t_farms = parse_int(row.get("전체농가수") or row.get("총농가수") or row.get("total_farms")) or (h_farms + b_farms)
            t_heads = parse_int(row.get("전체두수") or row.get("총두수") or row.get("total_heads")) or (h_heads + b_heads)
            ref_month = (row.get("기준년월") or row.get("reference_month") or datetime.now().strftime("%Y-%m")).strip()

            conn.execute(
                """
                INSERT INTO cattle_stats (
                    sido, sigungu, hanwoo_farms, hanwoo_heads, beef_farms, beef_heads,
                    total_farms, total_heads, reference_month, data_source, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(sido, sigungu) DO UPDATE SET
                    hanwoo_farms=excluded.hanwoo_farms,
                    hanwoo_heads=excluded.hanwoo_heads,
                    beef_farms=excluded.beef_farms,
                    beef_heads=excluded.beef_heads,
                    total_farms=excluded.total_farms,
                    total_heads=excluded.total_heads,
                    reference_month=excluded.reference_month,
                    data_source=excluded.data_source,
                    updated_at=excluded.updated_at
                """,
                (sido, sigungu, h_farms, h_heads, b_farms, b_heads, t_farms, t_heads, ref_month, source_label, now),
            )
            upserted += 1
    if upserted == 0:
        raise ValueError("유효한 시도/시군 행을 찾지 못했습니다. (컬럼명: 시도, 시군, 한우농가수, 한우두수, 육우농가수, 육우두수)")
    return upserted


def _pick_field(row: dict, candidates: tuple[str, ...]) -> str:
    for key in candidates:
        if key in row and row[key] not in (None, ""):
            return str(row[key]).strip()
    return ""


def ingest_openapi(api_url: str, service_key: str, per_page: int = 100) -> int:
    """Fetch records from data.go.kr / odcloud OpenAPI (JSON or XML) and upsert into SQLite."""
    api_url = api_url.strip()
    service_key = service_key.strip()
    if not api_url or not service_key:
        raise ValueError("OpenAPI URL과 인증키(serviceKey)를 모두 입력해 주세요.")

    parsed = urllib.parse.urlparse(api_url)
    qs = urllib.parse.parse_qs(parsed.query)
    qs["serviceKey"] = [service_key]
    qs.setdefault("perPage", [str(per_page)])
    qs.setdefault("numOfRows", [str(per_page)])
    qs.setdefault("page", ["1"])
    qs.setdefault("pageNo", ["1"])
    qs.setdefault("returnType", ["JSON"])

    encoded_query = urllib.parse.urlencode(qs, doseq=True)
    target_url = urllib.parse.urlunparse(parsed._replace(query=encoded_query))

    req = urllib.request.Request(target_url, headers={"User-Agent": "LivestockQuarantineApp/1.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        raw = resp.read().decode("utf-8", errors="replace")

    rows: list[dict] = []
    stripped = raw.lstrip()
    if stripped.startswith("{") or stripped.startswith("["):
        data = json.loads(raw)
        if isinstance(data, list):
            rows = data
        elif isinstance(data, dict):
            if "data" in data and isinstance(data["data"], list):
                rows = data["data"]
            elif "response" in data:
                body = data["response"].get("body", {})
                items = body.get("items", {})
                if isinstance(items, dict) and isinstance(items.get("item"), list):
                    rows = items["item"]
                elif isinstance(items, list):
                    rows = items
    elif stripped.startswith("<"):
        root = ET.fromstring(raw)
        err_msg = root.findtext(".//returnAuthMsg") or root.findtext(".//errMsg")
        if err_msg and "NORMAL" not in err_msg.upper():
            raise ValueError(f"공공데이터포털 API 오류: {err_msg}")
        for item in root.findall(".//item"):
            rows.append({child.tag: (child.text or "") for child in item})
    else:
        raise ValueError("지원하지 않는 응답 형식입니다. (JSON 또는 XML 필요)")

    if not rows:
        raise ValueError("API 응답에서 적재할 데이터 행을 찾지 못했습니다. URL/인증키를 확인해 주세요.")

    now = utc_now_iso()
    upserted = 0
    with get_conn() as conn:
        for row in rows:
            sido = _pick_field(row, ("시도", "시도명", "CTPRVN_NM", "sido"))
            sigungu = _pick_field(row, ("시군", "시군구", "시군명", "SIGNGU_NM", "sigungu"))
            if not sido or not sigungu:
                continue
            h_farms = parse_int(_pick_field(row, ("한우농가수", "한우호수", "한우사육호수", "hanwoo_farms")))
            h_heads = parse_int(_pick_field(row, ("한우두수", "한우사육두수", "hanwoo_heads")))
            b_farms = parse_int(_pick_field(row, ("육우농가수", "육우호수", "육우사육호수", "beef_farms")))
            b_heads = parse_int(_pick_field(row, ("육우두수", "육우사육두수", "beef_heads")))
            t_farms = parse_int(_pick_field(row, ("전체농가수", "총농가수", "사육호수", "total_farms"))) or (h_farms + b_farms)
            t_heads = parse_int(_pick_field(row, ("전체두수", "총두수", "사육두수", "total_heads"))) or (h_heads + b_heads)
            ref_month = _pick_field(row, ("기준년월", "기준일자", "reference_month")) or datetime.now().strftime("%Y-%m")

            conn.execute(
                """
                INSERT INTO cattle_stats (
                    sido, sigungu, hanwoo_farms, hanwoo_heads, beef_farms, beef_heads,
                    total_farms, total_heads, reference_month, data_source, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(sido, sigungu) DO UPDATE SET
                    hanwoo_farms=excluded.hanwoo_farms,
                    hanwoo_heads=excluded.hanwoo_heads,
                    beef_farms=excluded.beef_farms,
                    beef_heads=excluded.beef_heads,
                    total_farms=excluded.total_farms,
                    total_heads=excluded.total_heads,
                    reference_month=excluded.reference_month,
                    data_source=excluded.data_source,
                    updated_at=excluded.updated_at
                """,
                (sido, sigungu, h_farms, h_heads, b_farms, b_heads, t_farms, t_heads, ref_month, "공공데이터포털 OpenAPI", now),
            )
            upserted += 1

    if upserted == 0:
        raise ValueError("API 응답은 받았으나 시도/시군 필드를 매핑하지 못했습니다.")
    return upserted


def ingest_mafra_grid(
    api_key: str,
    grid_id: str,
    species_mode: str = "auto",
    extra_params: dict[str, str] | None = None,
) -> dict:
    """Fetch MAFRA Grid OpenAPI data, aggregate by (sido, sigungu), and upsert into SQLite."""
    fetched = fetch_mafra_grid(api_key=api_key, grid_id=grid_id, extra_params=extra_params)
    rows = fetched["rows"]
    if not rows:
        raise MafraApiError("MAFRA API에서 반환된 데이터 행이 없습니다.")

    # Aggregate in case dataset is broken down by herd-size brackets per sigungu
    aggregated: dict[tuple[str, str], dict] = {}
    for raw_row in rows:
        norm = normalize_cattle_row(raw_row, species_mode=species_mode)
        if not norm:
            continue
        key = (norm["sido"], norm["sigungu"])
        if key not in aggregated:
            aggregated[key] = {
                "sido": norm["sido"],
                "sigungu": norm["sigungu"],
                "hanwoo_farms": 0,
                "hanwoo_heads": 0,
                "beef_farms": 0,
                "beef_heads": 0,
                "reference_month": norm["reference_month"],
                "mode": norm["species_mode"],
            }
        agg = aggregated[key]
        agg["hanwoo_farms"] += norm["hanwoo_farms"]
        agg["hanwoo_heads"] += norm["hanwoo_heads"]
        agg["beef_farms"] += norm["beef_farms"]
        agg["beef_heads"] += norm["beef_heads"]

    if not aggregated:
        raise MafraApiError(
            f"시도/시군 필드를 매핑하지 못했습니다. 수신된 컬럼: {', '.join(fetched['sample_fields'][:10])}"
        )

    now = utc_now_iso()
    source_label = f"MAFRA({fetched['grid_id']})"
    upserted = 0

    with get_conn() as conn:
        for (sido, sigungu), agg in aggregated.items():
            existing = conn.execute(
                "SELECT * FROM cattle_stats WHERE sido = ? AND sigungu = ?", (sido, sigungu)
            ).fetchone()

            h_farms = agg["hanwoo_farms"]
            h_heads = agg["hanwoo_heads"]
            b_farms = agg["beef_farms"]
            b_heads = agg["beef_heads"]

            if existing is not None:
                if agg["mode"] == "hanwoo_only":
                    b_farms = existing["beef_farms"]
                    b_heads = existing["beef_heads"]
                elif agg["mode"] == "beef_only":
                    h_farms = existing["hanwoo_farms"]
                    h_heads = existing["hanwoo_heads"]

            t_farms = h_farms + b_farms
            t_heads = h_heads + b_heads
            conn.execute(
                """
                INSERT INTO cattle_stats (
                    sido, sigungu, hanwoo_farms, hanwoo_heads, beef_farms, beef_heads,
                    total_farms, total_heads, reference_month, data_source, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(sido, sigungu) DO UPDATE SET
                    hanwoo_farms=excluded.hanwoo_farms,
                    hanwoo_heads=excluded.hanwoo_heads,
                    beef_farms=excluded.beef_farms,
                    beef_heads=excluded.beef_heads,
                    total_farms=excluded.total_farms,
                    total_heads=excluded.total_heads,
                    reference_month=excluded.reference_month,
                    data_source=excluded.data_source,
                    updated_at=excluded.updated_at
                """,
                (
                    sido,
                    sigungu,
                    h_farms,
                    h_heads,
                    b_farms,
                    b_heads,
                    t_farms,
                    t_heads,
                    agg["reference_month"],
                    source_label,
                    now,
                ),
            )
            upserted += 1

    return {
        "grid_id": fetched["grid_id"],
        "total_rows": fetched["fetched_cnt"],
        "ingested": upserted,
        "sample_fields": fetched["sample_fields"],
        "message": f"MAFRA({fetched['grid_id']})에서 원본 {fetched['fetched_cnt']}건 수집 → {upserted}개 시군 DB 적재 완료",
    }


def run_quarantine_calculation(payload: dict) -> dict:
    region_ids = payload.get("region_ids") or []
    if not region_ids:
        raise ValueError("대상 시군을 1개 이상 선택해 주세요.")

    disease = payload.get("disease_type", "FMD")  # FMD (구제역) | LSD (럼피스킨병)
    outbreak_farms = max(1, int(payload.get("outbreak_farms", 1)))
    custom_culling_heads = payload.get("custom_culling_heads")
    vaccine_coverage_pct = min(100.0, max(0.0, float(payload.get("vaccine_coverage_pct", 100.0))))
    reserve_rate_pct = min(50.0, max(0.0, float(payload.get("reserve_rate_pct", 10.0))))
    vial_size = max(1, int(payload.get("vial_size", 50 if disease == "FMD" else 25)))

    placeholders = ",".join("?" for _ in region_ids)
    with get_conn() as conn:
        rows = conn.execute(
            f"SELECT * FROM cattle_stats WHERE id IN ({placeholders}) ORDER BY sido, sigungu",
            [int(rid) for rid in region_ids],
        ).fetchall()

    if not rows:
        raise ValueError("선택한 시군 데이터를 DB에서 찾을 수 없습니다.")

    total_farms = sum(r["total_farms"] for r in rows)
    total_heads = sum(r["total_heads"] for r in rows)
    hanwoo_heads = sum(r["hanwoo_heads"] for r in rows)
    beef_heads = sum(r["beef_heads"] for r in rows)
    avg_heads_per_farm = total_heads / total_farms if total_farms > 0 else 0.0

    # 살처분 두수 산정
    if custom_culling_heads is not None and str(custom_culling_heads).strip() != "":
        culling_heads = min(total_heads, max(0, int(custom_culling_heads)))
        culling_basis = "직접 입력 두수 기준"
    else:
        # 질병별 기본 살처분 추정: 구제역은 발생농가+인근 위험농가(기본 발생호수×호당평균), 럼피스킨은 양성개체/발생농가 중심
        if disease == "FMD":
            culling_heads = min(total_heads, round(outbreak_farms * avg_heads_per_farm))
            culling_basis = f"발생 {outbreak_farms}호 × 평균 사육두수({avg_heads_per_farm:.1f}두/호)"
        else:
            # 럼피스킨병은 선별 살처분/발생농가 기준(기본 호당 평균의 60% 또는 최소 발생호수 기준 선택 가능)
            culling_heads = min(total_heads, round(outbreak_farms * avg_heads_per_farm * 0.6))
            culling_basis = f"발생 {outbreak_farms}호 × 평균({avg_heads_per_farm:.1f}두/호) × 60%(선별 살처분 기준)"

    remaining_heads = max(0, total_heads - culling_heads)
    vaccine_target_heads = round(remaining_heads * (vaccine_coverage_pct / 100.0))
    vaccine_doses_needed = math.ceil(vaccine_target_heads * (1.0 + reserve_rate_pct / 100.0))
    vials_needed = math.ceil(vaccine_doses_needed / vial_size) if vaccine_doses_needed > 0 else 0

    region_names = [f"{r['sido']} {r['sigungu']}" for r in rows]
    now = utc_now_iso()

    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO simulation_logs (
                disease_type, target_regions_json, outbreak_farms, culling_heads,
                vaccine_target_heads, reserve_rate, vaccine_doses_needed, vial_size,
                vials_needed, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                disease,
                json.dumps(region_names, ensure_ascii=False),
                outbreak_farms,
                culling_heads,
                vaccine_target_heads,
                reserve_rate_pct,
                vaccine_doses_needed,
                vial_size,
                vials_needed,
                now,
            ),
        )
        log_id = cur.lastrowid

    return {
        "simulation_id": log_id,
        "disease_type": disease,
        "disease_label": "구제역 (FMD)" if disease == "FMD" else "럼피스킨병 (LSD)",
        "regions": [attach_coords(dict(r)) for r in rows],
        "region_summary": {
            "count": len(rows),
            "names": region_names,
            "total_farms": total_farms,
            "total_heads": total_heads,
            "hanwoo_heads": hanwoo_heads,
            "beef_heads": beef_heads,
            "avg_heads_per_farm": round(avg_heads_per_farm, 1),
        },
        "quarantine": {
            "outbreak_farms": outbreak_farms,
            "culling_heads": culling_heads,
            "culling_ratio_pct": round((culling_heads / total_heads) * 100, 2) if total_heads else 0.0,
            "culling_basis": culling_basis,
            "remaining_heads": remaining_heads,
            "vaccine_coverage_pct": vaccine_coverage_pct,
            "vaccine_target_heads": vaccine_target_heads,
            "reserve_rate_pct": reserve_rate_pct,
            "vaccine_doses_needed": vaccine_doses_needed,
            "vial_size": vial_size,
            "vials_needed": vials_needed,
        },
        "created_at": now,
    }


class QuarantineHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def send_json(self, status: int, payload: dict | list) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_body(self) -> bytes:
        length = int(self.headers.get("Content-Length", "0"))
        return self.rfile.read(length) if length > 0 else b""

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)

        if parsed.path == "/api/regions":
            sido = (params.get("sido", [""])[0] or "").strip()
            q = (params.get("q", [""])[0] or "").strip()
            sql = "SELECT * FROM cattle_stats WHERE 1=1"
            args: list = []
            if sido:
                sql += " AND sido = ?"
                args.append(sido)
            if q:
                sql += " AND (sido LIKE ? OR sigungu LIKE ?)"
                args.extend([f"%{q}%", f"%{q}%"])
            sql += " ORDER BY sido, total_heads DESC"

            with get_conn() as conn:
                items = [attach_coords(dict(r)) for r in conn.execute(sql, args).fetchall()]
                sidos = [r[0] for r in conn.execute("SELECT DISTINCT sido FROM cattle_stats ORDER BY sido").fetchall()]
                totals = dict(
                    conn.execute(
                        """
                        SELECT
                            COUNT(*) AS region_count,
                            COALESCE(SUM(total_farms), 0) AS total_farms,
                            COALESCE(SUM(total_heads), 0) AS total_heads,
                            COALESCE(SUM(hanwoo_heads), 0) AS hanwoo_heads,
                            COALESCE(SUM(beef_heads), 0) AS beef_heads
                        FROM cattle_stats
                        """
                    ).fetchone()
                )
            self.send_json(HTTPStatus.OK, {"items": items, "sidos": sidos, "totals": totals})
            return

        if parsed.path == "/api/simulations":
            with get_conn() as conn:
                rows = conn.execute(
                    "SELECT * FROM simulation_logs ORDER BY id DESC LIMIT 15"
                ).fetchall()
            items = []
            for r in rows:
                d = dict(r)
                d["target_regions"] = json.loads(d.pop("target_regions_json"))
                items.append(d)
            self.send_json(HTTPStatus.OK, {"items": items})
            return

        if parsed.path == "/api/health":
            with get_conn() as conn:
                cnt = conn.execute("SELECT COUNT(*) FROM cattle_stats").fetchone()[0]
                sim_cnt = conn.execute("SELECT COUNT(*) FROM simulation_logs").fetchone()[0]
            self.send_json(HTTPStatus.OK, {"status": "ok", "regions": cnt, "simulations": sim_cnt})
            return

        super().do_GET()

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)

        if parsed.path == "/api/calculate":
            try:
                payload = json.loads(self.read_body().decode("utf-8"))
                result = run_quarantine_calculation(payload)
                self.send_json(HTTPStatus.OK, result)
            except ValueError as exc:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            except Exception as exc:
                self.send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": f"계산 오류: {exc}"})
            return

        if parsed.path == "/api/ingest/csv":
            try:
                raw = self.read_body()
                count = ingest_csv_bytes(raw)
                self.send_json(HTTPStatus.OK, {"ingested": count, "message": f"{count}개 시군 데이터를 DB에 적재했습니다."})
            except ValueError as exc:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            except Exception as exc:
                self.send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": f"CSV 적재 오류: {exc}"})
            return

        if parsed.path == "/api/ingest/seed":
            count = seed_cattle_data(force=True)
            self.send_json(HTTPStatus.OK, {"ingested": count})
            return

        if parsed.path == "/api/ingest/openapi":
            try:
                payload = json.loads(self.read_body().decode("utf-8"))
                count = ingest_openapi(
                    api_url=payload.get("api_url", ""),
                    service_key=payload.get("service_key", ""),
                )
                self.send_json(
                    HTTPStatus.OK,
                    {"ingested": count, "message": f"공공데이터포털 OpenAPI에서 {count}개 시군 데이터를 수집·적재했습니다."},
                )
            except ValueError as exc:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            except Exception as exc:
                self.send_json(HTTPStatus.BAD_GATEWAY, {"error": f"OpenAPI 호출 실패: {exc}"})
            return

        if parsed.path == "/api/ingest/mafra":
            try:
                payload = json.loads(self.read_body().decode("utf-8"))
                result = ingest_mafra_grid(
                    api_key=payload.get("api_key", ""),
                    grid_id=payload.get("grid_id", ""),
                    species_mode=payload.get("species_mode", "auto"),
                    extra_params=payload.get("extra_params") or None,
                )
                self.send_json(HTTPStatus.OK, result)
            except MafraApiError as exc:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            except Exception as exc:
                self.send_json(HTTPStatus.BAD_GATEWAY, {"error": f"MAFRA OpenAPI 연동 실패: {exc}"})
            return

        self.send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})


def main() -> None:
    init_db()
    seeded = seed_cattle_data(force=False)
    if seeded:
        print(f"[DB] 전국 시군별 한우·육우 사육규모 {seeded}건 초기 적재 완료")
    server = ThreadingHTTPServer(("0.0.0.0", PORT), QuarantineHandler)
    print(f"Livestock Quarantine Server running at http://localhost:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
        server.server_close()


if __name__ == "__main__":
    main()
