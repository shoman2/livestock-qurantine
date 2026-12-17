// Cloudflare Worker + D1 Backend for Livestock Quarantine Calculator

const MAFRA_BASE_URL = "http://211.237.50.150:7080/openapi";
const DEFAULT_ADMIN_PASSWORD = "ax_123";

async function hmacSign(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function createAdminToken(secret) {
  const exp = Date.now() + 12 * 60 * 60 * 1000; // 12 hours
  const payload = `admin:${exp}`;
  const sig = await hmacSign(secret, payload);
  return `${payload}:${sig}`;
}

async function verifyAdminToken(request, env) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  const token = auth.slice(7).trim();
  const parts = token.split(":");
  if (parts.length !== 3 || parts[0] !== "admin") return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const secret = env.ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD;
  const expected = await hmacSign(secret, `${parts[0]}:${parts[1]}`);
  return parts[2] === expected;
}

async function recordIngestionLog(db, { source_type, source_detail, total_rows = 0, upserted_regions = 0, status = "SUCCESS", message = "" }) {
  try {
    await db
      .prepare(
        `INSERT INTO ingestion_logs (source_type, source_detail, total_rows, upserted_regions, status, message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(source_type, source_detail, total_rows, upserted_regions, status, message, new Date().toISOString())
      .run();
  } catch {
    // Do not break main flow if logging fails
  }
}

const SEED_CATTLE_DATA = [
  ["경상북도", "안동시", 1420, 48500, 18, 920, "2026-09"],
  ["경상북도", "상주시", 1680, 56200, 25, 1340, "2026-09"],
  ["경상북도", "의성군", 1310, 46800, 12, 540, "2026-09"],
  ["경상북도", "경주시", 1590, 58400, 32, 1680, "2026-09"],
  ["경상북도", "영주시", 1120, 37900, 15, 680, "2026-09"],
  ["경상북도", "예천군", 980, 34100, 9, 410, "2026-09"],
  ["전라남도", "고흥군", 1540, 49200, 14, 520, "2026-09"],
  ["전라남도", "영암군", 1290, 45600, 28, 1420, "2026-09"],
  ["전라남도", "해남군", 1410, 47800, 19, 780, "2026-09"],
  ["전라남도", "나주시", 1220, 43900, 35, 1890, "2026-09"],
  ["전라남도", "함평군", 1080, 41200, 22, 1150, "2026-09"],
  ["전라남도", "순천시", 940, 29800, 16, 690, "2026-09"],
  ["전북특별자치도", "정읍시", 1480, 62400, 42, 2350, "2026-09"],
  ["전북특별자치도", "김제시", 960, 38900, 38, 2120, "2026-09"],
  ["전북특별자치도", "완주군", 890, 33400, 27, 1480, "2026-09"],
  ["전북특별자치도", "고창군", 1050, 40100, 21, 980, "2026-09"],
  ["전북특별자치도", "남원시", 1110, 39200, 15, 620, "2026-09"],
  ["충청남도", "홍성군", 1490, 58900, 68, 3940, "2026-09"],
  ["충청남도", "예산군", 1040, 38200, 45, 2410, "2026-09"],
  ["충청남도", "서산시", 920, 35600, 52, 2890, "2026-09"],
  ["충청남도", "당진시", 840, 31400, 64, 3620, "2026-09"],
  ["충청남도", "아산시", 780, 28900, 48, 2550, "2026-09"],
  ["충청남도", "논산시", 870, 32100, 39, 1980, "2026-09"],
  ["충청북도", "충주시", 1020, 33800, 31, 1540, "2026-09"],
  ["충청북도", "청주시", 1150, 39400, 46, 2320, "2026-09"],
  ["충청북도", "음성군", 790, 27600, 34, 1790, "2026-09"],
  ["충청북도", "보은군", 860, 31200, 14, 610, "2026-09"],
  ["경기도", "안성시", 1280, 59800, 185, 11400, "2026-09"],
  ["경기도", "이천시", 740, 31200, 92, 5420, "2026-09"],
  ["경기도", "화성시", 690, 28400, 118, 6890, "2026-09"],
  ["경기도", "평택시", 580, 24100, 104, 6120, "2026-09"],
  ["경기도", "포천시", 610, 25900, 88, 4950, "2026-09"],
  ["강원특별자치도", "횡성군", 1180, 47600, 24, 1120, "2026-09"],
  ["강원특별자치도", "홍천군", 990, 36400, 19, 840, "2026-09"],
  ["강원특별자치도", "평창군", 760, 29800, 16, 720, "2026-09"],
  ["강원특별자치도", "춘천시", 680, 24500, 22, 990, "2026-09"],
  ["경상남도", "합천군", 1260, 45200, 17, 740, "2026-09"],
  ["경상남도", "거창군", 980, 36800, 15, 650, "2026-09"],
  ["경상남도", "산청군", 890, 31400, 11, 460, "2026-09"],
  ["경상남도", "진주시", 820, 27900, 23, 1080, "2026-09"],
  ["제주특별자치도", "제주시", 510, 22400, 28, 1460, "2026-09"],
  ["제주특별자치도", "서귀포시", 430, 18900, 19, 980, "2026-09"],
];

const SIGUNGU_COORDS = {
  "안동시": [36.5684, 128.7294], "상주시": [36.4109, 128.1591], "의성군": [36.3527, 128.6970],
  "경주시": [35.8562, 129.2247], "영주시": [36.8057, 128.6240], "예천군": [36.6546, 128.4526],
  "봉화군": [36.8931, 128.7324], "고흥군": [34.6047, 127.2755], "영암군": [34.8002, 126.6968],
  "해남군": [34.5735, 126.5993], "나주시": [35.0158, 126.7108], "함평군": [35.0659, 126.5166],
  "순천시": [34.9506, 127.4872], "정읍시": [35.5699, 126.8559], "김제시": [35.8036, 126.8807],
  "완주군": [35.9048, 127.1620], "고창군": [35.4358, 126.7021], "남원시": [35.4164, 127.3904],
  "홍성군": [36.6013, 126.6608], "예산군": [36.6824, 126.8447], "서산시": [36.7845, 126.4503],
  "당진시": [36.8897, 126.6459], "아산시": [36.7898, 127.0018], "논산시": [36.1872, 127.0987],
  "충주시": [36.9910, 127.9259], "청주시": [36.6424, 127.4890], "음성군": [36.9403, 127.6905],
  "보은군": [36.4894, 127.7295], "안성시": [37.0080, 127.2797], "이천시": [37.2720, 127.4350],
  "화성시": [37.1995, 126.8312], "평택시": [36.9921, 127.1129], "포천시": [37.8949, 127.2003],
  "횡성군": [37.4918, 127.9850], "홍천군": [37.6970, 127.8887], "평창군": [37.3705, 128.3902],
  "춘천시": [37.8813, 127.7298], "합천군": [35.5667, 128.1658], "거창군": [35.6867, 127.9095],
  "산청군": [35.4156, 127.8735], "진주시": [35.1800, 128.1076], "제주시": [33.4996, 126.5312],
  "서귀포시": [33.2541, 126.5601],
};

const SIDO_FALLBACK_COORDS = {
  "경기도": [37.4138, 127.5183], "강원특별자치도": [37.8228, 128.1555],
  "충청북도": [36.6357, 127.4914], "충청남도": [36.6588, 126.6728],
  "전북특별자치도": [35.8203, 127.1088], "전라남도": [34.8161, 126.4629],
  "경상북도": [36.5760, 128.5056], "경상남도": [35.2383, 128.6924],
  "제주특별자치도": [33.4890, 126.4983],
};

function attachCoords(row) {
  const coords = SIGUNGU_COORDS[row.sigungu] || SIDO_FALLBACK_COORDS[row.sido] || [36.3504, 127.3845];
  return { ...row, lat: coords[0], lon: coords[1] };
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function windDegToKorean(deg) {
  if (deg === null || deg === undefined || Number.isNaN(Number(deg))) return "미상";
  const dirs = ["북풍", "북동풍", "동풍", "남동풍", "남풍", "남서풍", "서풍", "북서풍"];
  const spread = ["남쪽", "남서쪽", "서쪽", "북서쪽", "북쪽", "북동쪽", "동쪽", "남동쪽"];
  const idx = Math.round(((Number(deg) % 360) / 45)) % 8;
  return `${dirs[idx]} (${spread[idx]} 확산 주의)`;
}

async function fetchSpreadWeatherRisk(lat, lon, disease) {
  try {
    const forecastUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max` +
      `&wind_speed_unit=ms&timezone=Asia%2FSeoul&forecast_days=7`;
    const airUrl =
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}` +
      `&current=pm10,pm2_5,us_aqi&timezone=Asia%2FSeoul`;

    const [forecastRes, airRes] = await Promise.all([
      fetch(forecastUrl),
      fetch(airUrl).catch(() => null),
    ]);
    if (!forecastRes.ok) return null;
    const data = await forecastRes.json();
    const cur = data.current || {};
    const daily = data.daily || {};

    let airQuality = null;
    if (airRes && airRes.ok) {
      const airData = await airRes.json().catch(() => null);
      const ac = airData?.current;
      if (ac) {
        const aqi = Number(ac.us_aqi ?? 0);
        const workGrade = aqi <= 50 ? "쾌적" : aqi <= 100 ? "보통" : "주의 (마스크 권장)";
        airQuality = {
          pm10: ac.pm10 ?? null,
          pm2_5: ac.pm2_5 ?? null,
          us_aqi: ac.us_aqi ?? null,
          work_grade: workGrade,
        };
      }
    }

    const temp = Number(cur.temperature_2m ?? 0);
    const humidity = Number(cur.relative_humidity_2m ?? 0);
    const windSpeed = Number(cur.wind_speed_10m ?? 0);
    const windDirText = windDegToKorean(cur.wind_direction_10m);

    let riskLevel = "보통";
    let comment = "";

    if (disease === "FMD") {
      if (windSpeed >= 5 || (humidity >= 70 && temp <= 10)) {
        riskLevel = "높음";
        comment = "저온·고습 또는 강풍 조건으로 구제역 에어로졸·비말 장거리 전파 위험이 높습니다.";
      } else if (windSpeed < 2.5 && temp > 20) {
        riskLevel = "낮음";
        comment = "풍속이 약하고 기온이 높아 공기 중 바이러스 생존·확산 위험이 비교적 낮습니다.";
      } else {
        riskLevel = "보통";
        comment = "표준 방역대 소독 및 축사 출입 통제가 필요한 기상 조건입니다.";
      }
    } else {
      if (temp >= 15 && temp <= 30 && windSpeed < 4) {
        riskLevel = "높음";
        comment = "흡혈곤충(모기·쇠파리) 활동이 활발한 기온·풍속으로 매개체 방제가 시급합니다.";
      } else if (temp < 10 || windSpeed >= 6) {
        riskLevel = "낮음";
        comment = "저온 또는 강풍으로 흡혈곤충 비행 활동이 둔화된 상태입니다.";
      } else {
        riskLevel = "보통";
        comment = "매개체 서식지(물웅덩이·퇴비장) 소독 및 방충망 점검이 권장됩니다.";
      }
    }

    // Build 7-day schedule recommendations (optimal if pop < 45% and max wind < 7 m/s)
    const scheduleDays = [];
    const times = daily.time || [];
    for (let i = 0; i < times.length; i++) {
      const pop = Number(daily.precipitation_probability_max?.[i] ?? 0);
      const maxWind = Number(daily.wind_speed_10m_max?.[i] ?? 0);
      const tMax = Number(daily.temperature_2m_max?.[i] ?? 0);
      const tMin = Number(daily.temperature_2m_min?.[i] ?? 0);
      const suitable = pop < 45 && maxWind < 7;
      scheduleDays.push({
        date: times[i],
        pop_pct: pop,
        max_wind_ms: maxWind,
        temp_min: tMin,
        temp_max: tMax,
        suitable,
        label: suitable ? "접종·소독 최적" : pop >= 45 ? "강수 주의" : "강풍 주의",
      });
    }

    return {
      temperature_c: temp,
      humidity_pct: humidity,
      wind_speed_ms: windSpeed,
      wind_direction_text: windDirText,
      risk_level: riskLevel,
      comment,
      air_quality: airQuality,
      schedule_7d: scheduleDays,
    };
  } catch {
    return null;
  }
}

function decodeXmlEntities(str) {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

async function handleNewsFeed() {
  const rssUrl =
    "https://news.google.com/rss/search?q=" +
    encodeURIComponent("구제역 OR 럼피스킨병 OR 가축방역") +
    "&hl=ko&gl=KR&ceid=KR:ko";
  try {
    const res = await fetch(rssUrl, { headers: { "User-Agent": "AegisFarm/1.0" } });
    if (!res.ok) return jsonResponse({ items: [] });
    const xml = await res.text();
    const items = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let match;
    while ((match = itemRegex.exec(xml)) !== null && items.length < 6) {
      const block = match[1];
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/);
      const pubMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
      const srcMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/);
      if (titleMatch && linkMatch) {
        items.push({
          title: decodeXmlEntities(titleMatch[1]).trim(),
          link: linkMatch[1].trim(),
          pub_date: pubMatch ? pubMatch[1].trim() : "",
          source: srcMatch ? decodeXmlEntities(srcMatch[1]).trim() : "뉴스",
        });
      }
    }
    return jsonResponse({ items });
  } catch {
    return jsonResponse({ items: [] });
  }
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function parseIntSafe(val) {
  if (val === null || val === undefined) return 0;
  const s = String(val).trim().replace(/,/g, "");
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
}

function pickField(row, candidates) {
  const lowerMap = {};
  for (const [k, v] of Object.entries(row)) {
    lowerMap[k.toLowerCase()] = v;
  }
  for (const key of candidates) {
    if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== "") {
      return String(row[key]).trim();
    }
    const lk = key.toLowerCase();
    if (lowerMap[lk] !== undefined && lowerMap[lk] !== null && String(lowerMap[lk]).trim() !== "") {
      return String(lowerMap[lk]).trim();
    }
  }
  return "";
}

function normalizeCattleRow(row, speciesMode = "auto") {
  const sido = pickField(row, ["CTPRVN_NM", "SIDO_NM", "SIDO", "시도", "시도명", "시_도", "도명"]);
  const sigungu = pickField(row, ["SIGNGU_NM", "SIGUNGU_NM", "SGG_NM", "SIGUNGU", "시군", "시군구", "시군명", "시군구명", "시_군"]);
  if (!sido || !sigungu) return null;

  const reference_month = pickField(row, ["STDR_YM", "STD_YM", "EXAMIN_DE", "BASE_YM", "기준년월", "기준일자", "조사일자"]) || "최신";

  let hFarms = parseIntSafe(pickField(row, ["HANWOO_FAMS", "HANWOO_FRMHS_CO", "한우농가수", "한우호수", "한우사육호수", "한우_호수"]));
  let hHeads = parseIntSafe(pickField(row, ["HANWOO_HEAD_CNT", "HANWOO_BRD_CO", "한우두수", "한우사육두수", "한우_두수"]));
  let bFarms = parseIntSafe(pickField(row, ["BEEF_FAMS", "YUKWOO_FRMHS_CO", "육우농가수", "육우호수", "육우사육호수", "육우_호수"]));
  let bHeads = parseIntSafe(pickField(row, ["BEEF_HEAD_CNT", "YUKWOO_BRD_CO", "육우두수", "육우사육두수", "육우_두수"]));

  const genericFarms = parseIntSafe(pickField(row, ["FRMHS_CO", "FARM_CNT", "HO_CO", "농가수", "호수", "사육호수", "사육농가수", "전체농가수"]));
  const genericHeads = parseIntSafe(pickField(row, ["BRD_CO", "HEAD_CNT", "LVSTCK_CO", "두수", "사육두수", "마릿수", "전체두수"]));
  const speciesRaw = pickField(row, ["LVSTCK_KND", "SPCS_NM", "축종", "축종명", "품종"]);

  let mode = speciesMode;
  if (mode === "auto" && speciesRaw) {
    if (speciesRaw.includes("한우")) mode = "hanwoo_only";
    else if (speciesRaw.includes("육우")) mode = "beef_only";
  }

  if (mode === "hanwoo_only") {
    hFarms = hFarms || genericFarms;
    hHeads = hHeads || genericHeads;
  } else if (mode === "beef_only") {
    bFarms = bFarms || genericFarms;
    bHeads = bHeads || genericHeads;
  } else {
    if (hFarms === 0 && bFarms === 0 && genericFarms > 0) hFarms = genericFarms;
    if (hHeads === 0 && bHeads === 0 && genericHeads > 0) hHeads = genericHeads;
  }

  return {
    sido,
    sigungu,
    hanwoo_farms: hFarms,
    hanwoo_heads: hHeads,
    beef_farms: bFarms,
    beef_heads: bHeads,
    reference_month,
    species_mode: mode,
  };
}

function parseCsvLine(line) {
  const result = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

function decodeCsvBytes(buf) {
  try {
    const utf8 = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return utf8.replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("euc-kr").decode(buf);
  }
}

async function seedDatabase(db) {
  const now = new Date().toISOString();
  const stmt = db.prepare(`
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
  `);

  const batch = SEED_CATTLE_DATA.map(([sido, sigungu, hf, hh, bf, bh, refMonth]) =>
    stmt.bind(sido, sigungu, hf, hh, bf, bh, hf + bf, hh + bh, refMonth, "가축위생방역지원본부(초기적재)", now)
  );
  await db.batch(batch);
  await recordIngestionLog(db, {
    source_type: "SEED",
    source_detail: "가축위생방역지원본부(초기적재)",
    total_rows: SEED_CATTLE_DATA.length,
    upserted_regions: SEED_CATTLE_DATA.length,
    status: "SUCCESS",
    message: `초기 전국 주요 시군 ${SEED_CATTLE_DATA.length}건 적재 완료`,
  });
  return SEED_CATTLE_DATA.length;
}

async function handleRegions(url, db) {
  const sido = (url.searchParams.get("sido") || "").trim();
  const q = (url.searchParams.get("q") || "").trim();

  let sql = "SELECT * FROM cattle_stats WHERE 1=1";
  const args = [];
  if (sido) {
    sql += " AND sido = ?";
    args.push(sido);
  }
  if (q) {
    sql += " AND (sido LIKE ? OR sigungu LIKE ?)";
    args.push(`%${q}%`, `%${q}%`);
  }
  sql += " ORDER BY sido, total_heads DESC";

  const itemsRes = await db.prepare(sql).bind(...args).all();
  const sidosRes = await db.prepare("SELECT DISTINCT sido FROM cattle_stats ORDER BY sido").all();
  const totals = await db
    .prepare(
      `SELECT
        COUNT(*) AS region_count,
        COALESCE(SUM(total_farms), 0) AS total_farms,
        COALESCE(SUM(total_heads), 0) AS total_heads,
        COALESCE(SUM(hanwoo_heads), 0) AS hanwoo_heads,
        COALESCE(SUM(beef_heads), 0) AS beef_heads
      FROM cattle_stats`
    )
    .first();

  return jsonResponse({
    items: (itemsRes.results || []).map(attachCoords),
    sidos: (sidosRes.results || []).map((r) => r.sido),
    totals: totals || { region_count: 0, total_farms: 0, total_heads: 0, hanwoo_heads: 0, beef_heads: 0 },
  });
}

async function handleCalculate(request, db) {
  const payload = await request.json();
  const regionIds = payload.region_ids || [];
  if (!Array.isArray(regionIds) || regionIds.length === 0) {
    return jsonResponse({ error: "대상 시군을 1개 이상 선택해 주세요." }, 400);
  }

  const disease = payload.disease_type === "LSD" ? "LSD" : "FMD";
  const outbreakFarms = Math.max(1, parseIntSafe(payload.outbreak_farms) || 1);
  const customCulling = payload.custom_culling_heads;
  const vaccineCoveragePct = Math.min(100, Math.max(0, Number(payload.vaccine_coverage_pct ?? 100)));
  const reserveRatePct = Math.min(50, Math.max(0, Number(payload.reserve_rate_pct ?? 10)));
  const vialSize = Math.max(1, parseIntSafe(payload.vial_size) || (disease === "FMD" ? 50 : 25));

  const placeholders = regionIds.map(() => "?").join(",");
  const rowsRes = await db
    .prepare(`SELECT * FROM cattle_stats WHERE id IN (${placeholders}) ORDER BY sido, sigungu`)
    .bind(...regionIds.map((id) => Number(id)))
    .all();

  const rows = rowsRes.results || [];
  if (rows.length === 0) {
    return jsonResponse({ error: "선택한 시군 데이터를 DB에서 찾을 수 없습니다." }, 400);
  }

  const totalFarms = rows.reduce((s, r) => s + r.total_farms, 0);
  const totalHeads = rows.reduce((s, r) => s + r.total_heads, 0);
  const hanwooHeads = rows.reduce((s, r) => s + r.hanwoo_heads, 0);
  const beefHeads = rows.reduce((s, r) => s + r.beef_heads, 0);
  const avgHeadsPerFarm = totalFarms > 0 ? totalHeads / totalFarms : 0;

  let cullingHeads = 0;
  let cullingBasis = "";
  if (customCulling !== null && customCulling !== undefined && String(customCulling).trim() !== "") {
    cullingHeads = Math.min(totalHeads, parseIntSafe(customCulling));
    cullingBasis = "직접 입력 두수 기준";
  } else if (disease === "FMD") {
    cullingHeads = Math.min(totalHeads, Math.round(outbreakFarms * avgHeadsPerFarm));
    cullingBasis = `발생 ${outbreakFarms}호 × 평균 사육두수(${avgHeadsPerFarm.toFixed(1)}두/호)`;
  } else {
    cullingHeads = Math.min(totalHeads, Math.round(outbreakFarms * avgHeadsPerFarm * 0.6));
    cullingBasis = `발생 ${outbreakFarms}호 × 평균(${avgHeadsPerFarm.toFixed(1)}두/호) × 60%(선별 살처분 기준)`;
  }

  const remainingHeads = Math.max(0, totalHeads - cullingHeads);
  const vaccineTargetHeads = Math.round(remainingHeads * (vaccineCoveragePct / 100));
  const vaccineDosesNeeded = Math.ceil(vaccineTargetHeads * (1 + reserveRatePct / 100));
  const vialsNeeded = vaccineDosesNeeded > 0 ? Math.ceil(vaccineDosesNeeded / vialSize) : 0;
  const regionNames = rows.map((r) => `${r.sido} ${r.sigungu}`);
  const now = new Date().toISOString();
  const rowsWithCoords = rows.map(attachCoords);

  // 1) Find nearby regions within 40km of any selected outbreak region
  const allRegionsRes = await db.prepare("SELECT * FROM cattle_stats").all();
  const selectedIdSet = new Set(rows.map((r) => r.id));
  const nearbyMap = new Map();

  for (const candRaw of allRegionsRes.results || []) {
    if (selectedIdSet.has(candRaw.id)) continue;
    const cand = attachCoords(candRaw);
    let minDist = Infinity;
    for (const sel of rowsWithCoords) {
      const d = haversineKm(sel.lat, sel.lon, cand.lat, cand.lon);
      if (d < minDist) minDist = d;
    }
    if (minDist <= 40) {
      nearbyMap.set(cand.id, {
        id: cand.id,
        sido: cand.sido,
        sigungu: cand.sigungu,
        total_farms: cand.total_farms,
        total_heads: cand.total_heads,
        distance_km: Number(minDist.toFixed(1)),
      });
    }
  }
  const nearbyRegions = Array.from(nearbyMap.values()).sort((a, b) => a.distance_km - b.distance_km);

  // 2) Fetch Open-Meteo real-time weather spread risk for primary outbreak region
  const primaryLoc = rowsWithCoords[0];
  const weatherRisk = await fetchSpreadWeatherRisk(primaryLoc.lat, primaryLoc.lon, disease);

  // 3) Estimate quarantine resources & budget
  // 1 vaccination team (2 people) handles ~120 heads/day
  const teamDays = vaccineTargetHeads > 0 ? Math.ceil(vaccineTargetHeads / 120) : 0;
  const recommendedTeams = teamDays > 0 ? Math.max(1, Math.ceil(teamDays / 3)) : 0; // 3일 내 완료 기준 투입 반 수
  const disinfectantLiters = totalFarms * 20; // 호당 소독약 20L
  const estimatedCompensationKrw = cullingHeads * 7500000; // 두당 평균 750만원 추정
  const disposalCostKrw = cullingHeads * 800000; // 두당 처리비 80만원 추정

  const insertRes = await db
    .prepare(
      `INSERT INTO simulation_logs (
        disease_type, target_regions_json, outbreak_farms, culling_heads,
        vaccine_target_heads, reserve_rate, vaccine_doses_needed, vial_size,
        vials_needed, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      disease,
      JSON.stringify(regionNames),
      outbreakFarms,
      cullingHeads,
      vaccineTargetHeads,
      reserveRatePct,
      vaccineDosesNeeded,
      vialSize,
      vialsNeeded,
      now
    )
    .run();

  return jsonResponse({
    simulation_id: insertRes.meta?.last_row_id ?? 0,
    disease_type: disease,
    disease_label: disease === "FMD" ? "구제역 (FMD)" : "럼피스킨병 (LSD)",
    regions: rowsWithCoords,
    region_summary: {
      count: rows.length,
      names: regionNames,
      total_farms: totalFarms,
      total_heads: totalHeads,
      hanwoo_heads: hanwooHeads,
      beef_heads: beefHeads,
      avg_heads_per_farm: Number(avgHeadsPerFarm.toFixed(1)),
    },
    quarantine: {
      outbreak_farms: outbreakFarms,
      culling_heads: cullingHeads,
      culling_ratio_pct: totalHeads ? Number(((cullingHeads / totalHeads) * 100).toFixed(2)) : 0,
      culling_basis: cullingBasis,
      remaining_heads: remainingHeads,
      vaccine_coverage_pct: vaccineCoveragePct,
      vaccine_target_heads: vaccineTargetHeads,
      reserve_rate_pct: reserveRatePct,
      vaccine_doses_needed: vaccineDosesNeeded,
      vial_size: vialSize,
      vials_needed: vialsNeeded,
    },
    resources: {
      team_days: teamDays,
      recommended_teams_3d: recommendedTeams,
      disinfectant_liters: disinfectantLiters,
      estimated_compensation_krw: estimatedCompensationKrw,
      disposal_cost_krw: disposalCostKrw,
    },
    nearby_regions: nearbyRegions,
    weather_risk: weatherRisk,
    created_at: now,
  });
}

async function upsertAggregatedRows(db, aggregated, sourceLabel) {
  const now = new Date().toISOString();
  const stmt = db.prepare(`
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
  `);

  const batch = [];
  for (const agg of aggregated.values()) {
    let hFarms = agg.hanwoo_farms;
    let hHeads = agg.hanwoo_heads;
    let bFarms = agg.beef_farms;
    let bHeads = agg.beef_heads;

    if (agg.mode === "hanwoo_only" || agg.mode === "beef_only") {
      const existing = await db
        .prepare("SELECT beef_farms, beef_heads, hanwoo_farms, hanwoo_heads FROM cattle_stats WHERE sido = ? AND sigungu = ?")
        .bind(agg.sido, agg.sigungu)
        .first();
      if (existing) {
        if (agg.mode === "hanwoo_only") {
          bFarms = existing.beef_farms;
          bHeads = existing.beef_heads;
        } else {
          hFarms = existing.hanwoo_farms;
          hHeads = existing.hanwoo_heads;
        }
      }
    }

    batch.push(
      stmt.bind(
        agg.sido,
        agg.sigungu,
        hFarms,
        hHeads,
        bFarms,
        bHeads,
        hFarms + bFarms,
        hHeads + bHeads,
        agg.reference_month,
        sourceLabel,
        now
      )
    );
  }

  if (batch.length > 0) {
    await db.batch(batch);
  }
  return batch.length;
}

async function handleCsvIngest(request, db) {
  const buf = await request.arrayBuffer();
  const text = decodeCsvBytes(buf);
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return jsonResponse({ error: "CSV 헤더와 데이터 행이 필요합니다." }, 400);
  }

  const headers = parseCsvLine(lines[0]);
  const aggregated = new Map();

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const row = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? "";
    });
    const norm = normalizeCattleRow(row, "auto");
    if (!norm) continue;
    const key = `${norm.sido}::${norm.sigungu}`;
    if (!aggregated.has(key)) {
      aggregated.set(key, { ...norm, hanwoo_farms: 0, hanwoo_heads: 0, beef_farms: 0, beef_heads: 0, mode: norm.species_mode });
    }
    const agg = aggregated.get(key);
    agg.hanwoo_farms += norm.hanwoo_farms;
    agg.hanwoo_heads += norm.hanwoo_heads;
    agg.beef_farms += norm.beef_farms;
    agg.beef_heads += norm.beef_heads;
  }

  if (aggregated.size === 0) {
    await recordIngestionLog(db, {
      source_type: "CSV",
      source_detail: "CSV 업로드",
      total_rows: lines.length - 1,
      upserted_regions: 0,
      status: "ERROR",
      message: "유효한 시도/시군 행을 찾지 못했습니다.",
    });
    return jsonResponse({ error: "유효한 시도/시군 행을 찾지 못했습니다." }, 400);
  }

  const count = await upsertAggregatedRows(db, aggregated, "CSV 업로드");
  await recordIngestionLog(db, {
    source_type: "CSV",
    source_detail: "CSV 업로드",
    total_rows: lines.length - 1,
    upserted_regions: count,
    status: "SUCCESS",
    message: `${count}개 시군 데이터를 D1 DB에 적재했습니다.`,
  });
  return jsonResponse({ ingested: count, message: `${count}개 시군 데이터를 D1 DB에 적재했습니다.` });
}

async function handleMafraIngest(request, env) {
  const payload = await request.json();
  const apiKey = (payload.api_key || env.MAFRA_API_KEY || "").trim();
  let gridId = (payload.grid_id || "").trim();
  const speciesMode = payload.species_mode || "auto";

  if (!apiKey) return jsonResponse({ error: "농림축산식품부(data.mafra.go.kr) API Key를 입력해 주세요." }, 400);
  if (!gridId) return jsonResponse({ error: "Grid 서비스 ID (예: Grid_20240626000000000668_1)를 입력해 주세요." }, 400);

  if (gridId.startsWith("http://") || gridId.startsWith("https://")) {
    const parts = new URL(gridId).pathname.split("/").filter(Boolean);
    const found = parts.find((p) => p.startsWith("Grid_"));
    if (found) gridId = found;
  }

  const allRows = [];
  const pageSize = 1000;
  let totalCnt = 0;

  for (let page = 0; page < 5; page++) {
    const start = page * pageSize + 1;
    const end = (page + 1) * pageSize;
    const apiUrl = `${MAFRA_BASE_URL}/${encodeURIComponent(apiKey)}/json/${encodeURIComponent(gridId)}/${start}/${end}`;

    const resp = await fetch(apiUrl, { headers: { Accept: "application/json" } });
    if (!resp.ok) {
      return jsonResponse({ error: `MAFRA API HTTP 오류 (${resp.status})` }, 502);
    }

    const data = await resp.json();
    let container = data[gridId];
    if (!container) {
      container = Object.values(data).find((v) => v && typeof v === "object" && ("row" in v || "result" in v));
    }
    if (!container) {
      return jsonResponse({ error: "MAFRA API 응답 형식을 해석할 수 없습니다." }, 502);
    }
    if (container.result?.code && container.result.code !== "INFO-000") {
      return jsonResponse({ error: `MAFRA API 오류 (${container.result.code}): ${container.result.message || ""}` }, 400);
    }

    const rows = container.row || [];
    totalCnt = Math.max(totalCnt, Number(container.totalCnt || rows.length));
    allRows.push(...rows);
    if (rows.length === 0 || allRows.length >= totalCnt || rows.length < pageSize) break;
  }

  if (allRows.length === 0) {
    return jsonResponse({ error: "MAFRA API에서 반환된 데이터 행이 없습니다." }, 400);
  }

  const sampleFields = Object.keys(allRows[0]);
  const aggregated = new Map();

  for (const raw of allRows) {
    const norm = normalizeCattleRow(raw, speciesMode);
    if (!norm) continue;
    const key = `${norm.sido}::${norm.sigungu}`;
    if (!aggregated.has(key)) {
      aggregated.set(key, { ...norm, hanwoo_farms: 0, hanwoo_heads: 0, beef_farms: 0, beef_heads: 0, mode: norm.species_mode });
    }
    const agg = aggregated.get(key);
    agg.hanwoo_farms += norm.hanwoo_farms;
    agg.hanwoo_heads += norm.hanwoo_heads;
    agg.beef_farms += norm.beef_farms;
    agg.beef_heads += norm.beef_heads;
  }

  if (aggregated.size === 0) {
    const errMsg = `시도/시군 필드를 매핑하지 못했습니다. 수신된 컬럼: ${sampleFields.slice(0, 10).join(", ")}`;
    await recordIngestionLog(env.DB, {
      source_type: "MAFRA",
      source_detail: gridId,
      total_rows: allRows.length,
      upserted_regions: 0,
      status: "ERROR",
      message: errMsg,
    });
    return jsonResponse({ error: errMsg }, 400);
  }

  const count = await upsertAggregatedRows(env.DB, aggregated, `MAFRA(${gridId})`);
  const okMsg = `MAFRA(${gridId})에서 원본 ${allRows.length}건 수집 → ${count}개 시군 D1 DB 적재 완료`;
  await recordIngestionLog(env.DB, {
    source_type: "MAFRA",
    source_detail: gridId,
    total_rows: allRows.length,
    upserted_regions: count,
    status: "SUCCESS",
    message: okMsg,
  });
  return jsonResponse({
    grid_id: gridId,
    total_rows: allRows.length,
    ingested: count,
    sample_fields: sampleFields,
    message: okMsg,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    try {
      if (pathname === "/api/regions" && request.method === "GET") {
        return await handleRegions(url, env.DB);
      }
      if (pathname === "/api/news" && request.method === "GET") {
        return await handleNewsFeed();
      }
      if (pathname === "/api/simulations" && request.method === "GET") {
        const res = await env.DB.prepare("SELECT * FROM simulation_logs ORDER BY id DESC LIMIT 15").all();
        const items = (res.results || []).map((r) => {
          const { target_regions_json, ...rest } = r;
          return { ...rest, target_regions: JSON.parse(target_regions_json || "[]") };
        });
        return jsonResponse({ items });
      }
      if (pathname === "/api/health" && request.method === "GET") {
        const c = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM cattle_stats").first();
        const s = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM simulation_logs").first();
        return jsonResponse({ status: "ok", backend: "Cloudflare Workers + D1", regions: c?.cnt || 0, simulations: s?.cnt || 0 });
      }
      if (pathname === "/api/calculate" && request.method === "POST") {
        return await handleCalculate(request, env.DB);
      }
      if (pathname === "/api/ingest/csv" && request.method === "POST") {
        return await handleCsvIngest(request, env.DB);
      }
      if (pathname === "/api/ingest/mafra" && request.method === "POST") {
        return await handleMafraIngest(request, env);
      }
      if (pathname === "/api/ingest/seed" && request.method === "POST") {
        const count = await seedDatabase(env.DB);
        return jsonResponse({ ingested: count });
      }

      if (pathname === "/api/admin/login" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const expected = env.ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD;
        if (String(body.password || "") !== expected) {
          return jsonResponse({ error: "비밀번호가 올바르지 않습니다." }, 401);
        }
        const token = await createAdminToken(expected);
        return jsonResponse({ token });
      }

      if (pathname === "/api/admin/overview" && request.method === "GET") {
        if (!(await verifyAdminToken(request, env))) {
          return jsonResponse({ error: "관리자 인증이 필요합니다." }, 401);
        }
        const summary = await env.DB.prepare(
          `SELECT
            COUNT(*) AS total_regions,
            COALESCE(SUM(total_farms), 0) AS total_farms,
            COALESCE(SUM(total_heads), 0) AS total_heads,
            COALESCE(SUM(hanwoo_heads), 0) AS hanwoo_heads,
            COALESCE(SUM(beef_heads), 0) AS beef_heads,
            MAX(updated_at) AS last_updated_at
          FROM cattle_stats`
        ).first();
        const logCount = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM ingestion_logs").first();
        const simCount = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM simulation_logs").first();
        const sourcesRes = await env.DB.prepare(
          `SELECT data_source, COUNT(*) AS region_count, COALESCE(SUM(total_heads), 0) AS total_heads, MAX(updated_at) AS last_updated_at
           FROM cattle_stats GROUP BY data_source ORDER BY region_count DESC`
        ).all();
        const logsRes = await env.DB.prepare(
          "SELECT * FROM ingestion_logs ORDER BY id DESC LIMIT 30"
        ).all();
        const simsRes = await env.DB.prepare(
          "SELECT * FROM simulation_logs ORDER BY id DESC LIMIT 20"
        ).all();
        const regionsRes = await env.DB.prepare(
          "SELECT * FROM cattle_stats ORDER BY updated_at DESC, sido, sigungu"
        ).all();

        const simulations = (simsRes.results || []).map((r) => {
          const { target_regions_json, ...rest } = r;
          return { ...rest, target_regions: JSON.parse(target_regions_json || "[]") };
        });

        return jsonResponse({
          summary: {
            ...(summary || {}),
            total_ingestions: logCount?.cnt || 0,
            total_simulations: simCount?.cnt || 0,
          },
          sources: sourcesRes.results || [],
          ingestion_logs: logsRes.results || [],
          simulations,
          regions: regionsRes.results || [],
        });
      }

      if (pathname === "/api/admin/reseed" && request.method === "POST") {
        if (!(await verifyAdminToken(request, env))) {
          return jsonResponse({ error: "관리자 인증이 필요합니다." }, 401);
        }
        const count = await seedDatabase(env.DB);
        return jsonResponse({ ingested: count, message: `초기 데이터 ${count}건을 재적재했습니다.` });
      }

      if (pathname === "/api/admin/collect-weather" && request.method === "POST") {
        if (!(await verifyAdminToken(request, env))) {
          return jsonResponse({ error: "관리자 인증이 필요합니다." }, 401);
        }
        const topRes = await env.DB.prepare(
          "SELECT * FROM cattle_stats ORDER BY total_heads DESC LIMIT 8"
        ).all();
        const hubs = (topRes.results || []).map(attachCoords);
        const results = await Promise.all(
          hubs.map(async (h) => {
            const risk = await fetchSpreadWeatherRisk(h.lat, h.lon, "FMD");
            return { sido: h.sido, sigungu: h.sigungu, total_heads: h.total_heads, risk };
          })
        );
        const valid = results.filter((r) => r.risk !== null);
        await recordIngestionLog(env.DB, {
          source_type: "WEATHER",
          source_detail: "Open-Meteo 주요 8대 거점",
          total_rows: hubs.length,
          upserted_regions: valid.length,
          status: valid.length > 0 ? "SUCCESS" : "ERROR",
          message: `전국 주요 밀집 거점 ${valid.length}곳 실시간 기상·전파위험도 수집 완료`,
        });
        return jsonResponse({ collected: valid.length, items: valid });
      }

      if (env.ASSETS) {
        if (pathname === "/admin" || pathname === "/admin/") {
          return await env.ASSETS.fetch(new Request(new URL("/admin.html", request.url), request));
        }
        return await env.ASSETS.fetch(request);
      }
      return new Response("Not Found", { status: 404 });
    } catch (err) {
      return jsonResponse({ error: err?.message || "Internal Server Error" }, 500);
    }
  },
};
