(() => {
  "use strict";

  const TOKEN_KEY = "lq_admin_token";

  const state = {
    token: sessionStorage.getItem(TOKEN_KEY) || "",
    overview: null,
  };

  const els = {
    authGate: document.getElementById("auth-gate"),
    loginForm: document.getElementById("login-form"),
    adminPassword: document.getElementById("admin-password"),
    authError: document.getElementById("auth-error"),
    dashboard: document.getElementById("admin-dashboard"),
    collectWeatherBtn: document.getElementById("admin-collect-weather-btn"),
    refreshBtn: document.getElementById("admin-refresh-btn"),
    reseedBtn: document.getElementById("admin-reseed-btn"),
    logoutBtn: document.getElementById("admin-logout-btn"),
    alertBox: document.getElementById("admin-alert"),
    alertText: document.getElementById("admin-alert-text"),
    alertClose: document.getElementById("admin-alert-close"),
    admRegions: document.getElementById("adm-regions"),
    admHeads: document.getElementById("adm-heads"),
    admIngestions: document.getElementById("adm-ingestions"),
    admSimulations: document.getElementById("adm-simulations"),
    admLastUpdated: document.getElementById("adm-last-updated"),
    admSidoChart: document.getElementById("adm-sido-chart"),
    admDonut: document.getElementById("adm-donut"),
    admDonutTotal: document.getElementById("adm-donut-total"),
    admDonutLegend: document.getElementById("adm-donut-legend"),
    admSuccessPill: document.getElementById("adm-success-pill"),
    admWeatherCard: document.getElementById("adm-weather-card"),
    admWeatherGrid: document.getElementById("adm-weather-grid"),
    sourceGrid: document.getElementById("source-grid"),
    logsTbody: document.getElementById("logs-tbody"),
    simsTbody: document.getElementById("sims-tbody"),
    sourceFilter: document.getElementById("adm-source-filter"),
    admSearch: document.getElementById("adm-search"),
    dbTbody: document.getElementById("db-tbody"),
  };

  const fmt = (n) => Number(n || 0).toLocaleString("ko-KR");
  const fmtTime = (iso) => {
    if (!iso) return "--";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("ko-KR", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  };

  function showAlert(msg, isError = false) {
    els.alertText.textContent = msg;
    els.alertBox.classList.toggle("error", isError);
    els.alertBox.classList.remove("hidden");
  }

  function setAuthenticated(isAuthed) {
    els.authGate.classList.toggle("hidden", isAuthed);
    els.dashboard.classList.toggle("hidden", !isAuthed);
    els.collectWeatherBtn.classList.toggle("hidden", !isAuthed);
    els.refreshBtn.classList.toggle("hidden", !isAuthed);
    els.reseedBtn.classList.toggle("hidden", !isAuthed);
    els.logoutBtn.classList.toggle("hidden", !isAuthed);
  }

  async function adminFetch(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (state.token) {
      headers.Authorization = `Bearer ${state.token}`;
    }
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      sessionStorage.removeItem(TOKEN_KEY);
      state.token = "";
      setAuthenticated(false);
      throw new Error(data.error || "인증이 만료되었거나 비밀번호가 올바르지 않습니다.");
    }
    if (!res.ok) {
      throw new Error(data.error || `요청 실패 (HTTP ${res.status})`);
    }
    return data;
  }

  function renderDbTable() {
    if (!state.overview) return;
    const q = els.admSearch.value.trim().toLowerCase();
    const src = els.sourceFilter.value;

    const rows = (state.overview.regions || []).filter((r) => {
      if (src && r.data_source !== src) return false;
      if (q && !`${r.sido} ${r.sigungu}`.toLowerCase().includes(q)) return false;
      return true;
    });

    els.dbTbody.innerHTML = "";
    for (const r of rows) {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${r.sido}</td>
        <td><strong>${r.sigungu}</strong></td>
        <td class="num">${fmt(r.total_farms)}</td>
        <td class="num">${fmt(r.hanwoo_heads)}</td>
        <td class="num">${fmt(r.beef_heads)}</td>
        <td class="num"><strong>${fmt(r.total_heads)}</strong></td>
        <td>${r.reference_month}</td>
        <td><span class="pill">${r.data_source}</span></td>
        <td>${fmtTime(r.updated_at)}</td>
      `;
      els.dbTbody.appendChild(tr);
    }
  }

  function renderOverview(data) {
    state.overview = data;
    const s = data.summary || {};
    els.admRegions.textContent = `${fmt(s.total_regions)}개`;
    els.admHeads.textContent = `${fmt(s.total_heads)}두`;
    els.admIngestions.textContent = `${fmt(s.total_ingestions)}건`;
    els.admSimulations.textContent = `${fmt(s.total_simulations)}건`;
    els.admLastUpdated.textContent = `최종 갱신: ${fmtTime(s.last_updated_at)}`;

    // Admin BI: Sido Stacked Bar Chart
    if (els.admSidoChart) {
      const bySido = new Map();
      for (const r of data.regions || []) {
        if (!bySido.has(r.sido)) {
          bySido.set(r.sido, { sido: r.sido, hanwoo: 0, beef: 0, total: 0, count: 0 });
        }
        const entry = bySido.get(r.sido);
        entry.hanwoo += r.hanwoo_heads || 0;
        entry.beef += r.beef_heads || 0;
        entry.total += r.total_heads || 0;
        entry.count += 1;
      }
      const sidoList = Array.from(bySido.values()).sort((a, b) => b.total - a.total);
      const maxSido = Math.max(...sidoList.map((x) => x.total), 1);

      els.admSidoChart.innerHTML = "";
      for (const item of sidoList) {
        const hPct = (item.hanwoo / maxSido) * 100;
        const bPct = (item.beef / maxSido) * 100;
        const row = document.createElement("div");
        row.className = "sido-bar-row";
        row.innerHTML = `
          <span class="sido-bar-label">${item.sido.replace("특별자치도", "").replace("광역시", "")}</span>
          <div class="sido-bar-track">
            <div class="sido-seg-hanwoo" style="width:${hPct.toFixed(1)}%"></div>
            <div class="sido-seg-beef" style="width:${bPct.toFixed(1)}%"></div>
          </div>
          <span class="sido-bar-val">${fmt(Math.round(item.total / 1000))}천두</span>
        `;
        els.admSidoChart.appendChild(row);
      }
    }

    // Admin BI: Donut + Ingestion Success Rate
    if (els.admDonut) {
      const hanwoo = s.hanwoo_heads || 0;
      const beef = s.beef_heads || 0;
      const total = Math.max(hanwoo + beef, 1);
      const hPct = ((hanwoo / total) * 100).toFixed(1);
      const bPct = (100 - Number(hPct)).toFixed(1);

      els.admDonut.style.background = `conic-gradient(#0071e3 0% ${hPct}%, #ff9500 ${hPct}% 100%)`;
      els.admDonutTotal.textContent = `${fmt(Math.round(total / 10000))}만두`;
      els.admDonutLegend.innerHTML = `
        <div class="donut-leg-row"><i class="dot dot-normal"></i><span>한우 <strong>${fmt(hanwoo)}두</strong> (${hPct}%)</span></div>
        <div class="donut-leg-row"><i class="dot dot-zone10"></i><span>육우 <strong>${fmt(beef)}두</strong> (${bPct}%)</span></div>
        <div class="donut-leg-row"><span>총 사육 농가 <strong>${fmt(s.total_farms)}호</strong></span></div>
      `;

      const logsAll = data.ingestion_logs || [];
      const okCount = logsAll.filter((l) => l.status === "SUCCESS").length;
      const rate = logsAll.length > 0 ? Math.round((okCount / logsAll.length) * 100) : 100;
      els.admSuccessPill.textContent = `수집 성공률 ${rate}%`;
    }

    // Source breakdown
    els.sourceGrid.innerHTML = "";
    els.sourceFilter.innerHTML = '<option value="">전체 출처</option>';
    for (const src of data.sources || []) {
      const card = document.createElement("div");
      card.className = "source-card";
      card.innerHTML = `
        <div class="source-title">${src.data_source}</div>
        <div class="source-metrics">
          <strong>${fmt(src.region_count)}개 시군</strong> · ${fmt(src.total_heads)}두
        </div>
        <div class="source-time">최근 적재: ${fmtTime(src.last_updated_at)}</div>
      `;
      els.sourceGrid.appendChild(card);

      const opt = document.createElement("option");
      opt.value = src.data_source;
      opt.textContent = `${src.data_source} (${src.region_count})`;
      els.sourceFilter.appendChild(opt);
    }

    // Ingestion logs
    els.logsTbody.innerHTML = "";
    const logs = data.ingestion_logs || [];
    if (logs.length === 0) {
      els.logsTbody.innerHTML = '<tr><td colspan="7">아직 기록된 수집 로그가 없습니다. (재적재 또는 API/CSV 수집 시 기록됩니다)</td></tr>';
    } else {
      for (const log of logs) {
        const isOk = log.status === "SUCCESS";
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td>${fmtTime(log.created_at)}</td>
          <td><span class="pill">${log.source_type}</span></td>
          <td>${log.source_detail}</td>
          <td class="num">${fmt(log.total_rows)}</td>
          <td class="num">${fmt(log.upserted_regions)}</td>
          <td><span class="status-dot ${isOk ? "ok" : "err"}">${isOk ? "성공" : "실패"}</span></td>
          <td>${log.message}</td>
        `;
        els.logsTbody.appendChild(tr);
      }
    }

    // Simulation logs
    if (els.simsTbody) {
      els.simsTbody.innerHTML = "";
      const sims = data.simulations || [];
      if (sims.length === 0) {
        els.simsTbody.innerHTML = '<tr><td colspan="6">아직 저장된 시뮬레이션 이력이 없습니다.</td></tr>';
      } else {
        for (const sim of sims) {
          const tr = document.createElement("tr");
          const dLabel = sim.disease_type === "FMD" ? "구제역" : "럼피스킨병";
          const regionsText = (sim.target_regions || []).slice(0, 3).join(", ") +
            ((sim.target_regions || []).length > 3 ? ` 외 ${sim.target_regions.length - 3}곳` : "");
          tr.innerHTML = `
            <td>${fmtTime(sim.created_at)}</td>
            <td><span class="pill">${dLabel}</span></td>
            <td>${regionsText}</td>
            <td class="num">${fmt(sim.culling_heads)}</td>
            <td class="num">${fmt(sim.vaccine_doses_needed)}</td>
            <td class="num">${fmt(sim.vials_needed)}</td>
          `;
          els.simsTbody.appendChild(tr);
        }
      }
    }

    renderDbTable();
  }

  async function loadOverview() {
    const data = await adminFetch("/api/admin/overview");
    setAuthenticated(true);
    renderOverview(data);
  }

  els.loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    els.authError.classList.add("hidden");
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: els.adminPassword.value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "비밀번호가 올바르지 않습니다.");
      }
      state.token = data.token;
      sessionStorage.setItem(TOKEN_KEY, state.token);
      els.adminPassword.value = "";
      await loadOverview();
    } catch (err) {
      els.authError.textContent = err.message;
      els.authError.classList.remove("hidden");
    }
  });

  els.collectWeatherBtn.addEventListener("click", async () => {
    els.collectWeatherBtn.disabled = true;
    els.collectWeatherBtn.textContent = "수집 중...";
    try {
      const res = await adminFetch("/api/admin/collect-weather", { method: "POST" });
      els.admWeatherGrid.innerHTML = "";
      for (const item of res.items || []) {
        const w = item.risk;
        const card = document.createElement("div");
        card.className = "source-card";
        card.innerHTML = `
          <div class="source-title">${item.sigungu} (${fmt(item.total_heads)}두)</div>
          <div class="source-metrics">위험도: <strong>${w.risk_level}</strong> · ${w.temperature_c}°C · ${w.wind_speed_ms}m/s</div>
          <div class="source-time">${w.wind_direction_text}</div>
        `;
        els.admWeatherGrid.appendChild(card);
      }
      els.admWeatherCard.classList.remove("hidden");
      showAlert(`주요 밀집 거점 ${res.collected}곳의 실시간 기상 위험도를 수집했습니다.`);
      await loadOverview();
    } catch (err) {
      showAlert(err.message, true);
    } finally {
      els.collectWeatherBtn.disabled = false;
      els.collectWeatherBtn.textContent = "🌤️ 주요 거점 기상 수집";
    }
  });

  els.refreshBtn.addEventListener("click", () => {
    loadOverview().catch((err) => showAlert(err.message, true));
  });

  els.reseedBtn.addEventListener("click", async () => {
    try {
      const res = await adminFetch("/api/admin/reseed", { method: "POST" });
      showAlert(res.message);
      await loadOverview();
    } catch (err) {
      showAlert(err.message, true);
    }
  });

  els.logoutBtn.addEventListener("click", () => {
    sessionStorage.removeItem(TOKEN_KEY);
    state.token = "";
    setAuthenticated(false);
  });

  els.alertClose.addEventListener("click", () => els.alertBox.classList.add("hidden"));
  els.sourceFilter.addEventListener("change", renderDbTable);
  els.admSearch.addEventListener("input", renderDbTable);

  if (state.token) {
    loadOverview().catch(() => setAuthenticated(false));
  } else {
    setAuthenticated(false);
  }
})();
