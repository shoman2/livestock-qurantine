(() => {
  "use strict";

  const state = {
    regions: [],
    selectedIds: new Set(),
    lastNearbyIds: [],
    mapMode: "both", // "both" | "heat" | "marker"
    map: null,
    heatLayer: null,
    markersLayer: null,
    zonesLayer: null,
  };

  const els = {
    alertBox: document.getElementById("alert-box"),
    alertText: document.getElementById("alert-text"),
    alertClose: document.getElementById("alert-close"),
    kpiRegions: document.getElementById("kpi-regions"),
    kpiFarms: document.getElementById("kpi-farms"),
    kpiHanwoo: document.getElementById("kpi-hanwoo"),
    kpiBeef: document.getElementById("kpi-beef"),
    sidoBiChart: document.getElementById("sido-bi-chart"),
    speciesDonut: document.getElementById("species-donut"),
    donutTotal: document.getElementById("donut-total"),
    donutLegend: document.getElementById("donut-legend"),
    topChart: document.getElementById("top-chart"),
    toggleIngestBtn: document.getElementById("toggle-ingest-btn"),
    ingestPanel: document.getElementById("ingest-panel"),
    reseedBtn: document.getElementById("reseed-btn"),
    csvFileInput: document.getElementById("csv-file-input"),
    csvUploadBtn: document.getElementById("csv-upload-btn"),
    sampleCsvBtn: document.getElementById("sample-csv-btn"),
    mafraKey: document.getElementById("mafra-key"),
    mafraGrid: document.getElementById("mafra-grid"),
    mafraSpecies: document.getElementById("mafra-species"),
    mafraFetchBtn: document.getElementById("mafra-fetch-btn"),
    sidoFilter: document.getElementById("sido-filter"),
    regionSearch: document.getElementById("region-search"),
    selectedChipsBar: document.getElementById("selected-chips-bar"),
    selectAllChk: document.getElementById("select-all-chk"),
    clearSelectBtn: document.getElementById("clear-select-btn"),
    selectedCount: document.getElementById("selected-count"),
    regionTbody: document.getElementById("region-tbody"),
    calcForm: document.getElementById("calc-form"),
    outbreakFarms: document.getElementById("outbreak-farms"),
    customCulling: document.getElementById("custom-culling"),
    vaccineCoverage: document.getElementById("vaccine-coverage"),
    reserveRate: document.getElementById("reserve-rate"),
    vialSize: document.getElementById("vial-size"),
    resultCard: document.getElementById("result-card"),
    resultTitle: document.getElementById("result-title"),
    resultSimId: document.getElementById("result-sim-id"),
    resultRegions: document.getElementById("result-regions"),
    resCulling: document.getElementById("res-culling"),
    resCullingSub: document.getElementById("res-culling-sub"),
    resTarget: document.getElementById("res-target"),
    resTargetSub: document.getElementById("res-target-sub"),
    resDoses: document.getElementById("res-doses"),
    resVials: document.getElementById("res-vials"),
    resBasis: document.getElementById("res-basis"),
    resTeams: document.getElementById("res-teams"),
    resTeamDays: document.getElementById("res-team-days"),
    resDisinfectant: document.getElementById("res-disinfectant"),
    resBudget: document.getElementById("res-budget"),
    resBudgetSub: document.getElementById("res-budget-sub"),
    weatherRiskBox: document.getElementById("weather-risk-box"),
    riskBadge: document.getElementById("risk-badge"),
    riskMetrics: document.getElementById("risk-metrics"),
    riskComment: document.getElementById("risk-comment"),
    airWorkLine: document.getElementById("air-work-line"),
    scheduleBox: document.getElementById("schedule-box"),
    scheduleSummary: document.getElementById("schedule-summary"),
    scheduleStrip: document.getElementById("schedule-strip"),
    geoBtn: document.getElementById("geo-quarantine-btn"),
    newsGrid: document.getElementById("news-grid"),
    nearbyBox: document.getElementById("nearby-box"),
    nearbyChips: document.getElementById("nearby-chips"),
    addNearbyBtn: document.getElementById("add-nearby-btn"),
    simLogs: document.getElementById("sim-logs"),
  };

  const fmt = (n) => Number(n || 0).toLocaleString("ko-KR");
  const fmtKrw = (won) => {
    const eok = Math.floor(won / 100000000);
    const man = Math.round((won % 100000000) / 10000);
    if (eok > 0 && man > 0) return `${fmt(eok)}억 ${fmt(man)}만원`;
    if (eok > 0) return `${fmt(eok)}억원`;
    return `${fmt(man)}만원`;
  };

  function showAlert(msg, isError = false) {
    els.alertText.textContent = msg;
    els.alertBox.classList.toggle("error", isError);
    els.alertBox.classList.remove("hidden");
  }

  function hideAlert() {
    els.alertBox.classList.add("hidden");
  }

  async function apiJson(url, options = {}) {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `요청 실패 (HTTP ${res.status})`);
    }
    return data;
  }

  function updateSelectedBadge() {
    els.selectedCount.textContent = `${state.selectedIds.size}개 선택`;
    if (!els.selectedChipsBar) return;
    if (state.selectedIds.size === 0) {
      els.selectedChipsBar.classList.add("hidden");
      els.selectedChipsBar.innerHTML = "";
      return;
    }
    els.selectedChipsBar.classList.remove("hidden");
    els.selectedChipsBar.innerHTML = "";
    for (const id of state.selectedIds) {
      const region = state.regions.find((r) => r.id === id);
      if (!region) continue;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "sel-chip";
      chip.innerHTML = `<span>${region.sigungu}</span><span aria-hidden="true">×</span>`;
      chip.addEventListener("click", () => {
        state.selectedIds.delete(id);
        renderRegions();
        renderTopChart();
        renderMap(false);
      });
      els.selectedChipsBar.appendChild(chip);
    }
  }

  function renderTopChart() {
    if (!els.topChart) return;
    const top8 = [...state.regions]
      .sort((a, b) => b.total_heads - a.total_heads)
      .slice(0, 8);
    const maxHeads = Math.max(...top8.map((r) => r.total_heads), 1);

    els.topChart.innerHTML = "";
    for (const r of top8) {
      const pct = Math.max(8, (r.total_heads / maxHeads) * 100);
      const isSelected = state.selectedIds.has(r.id);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `top-bar-item${isSelected ? " active" : ""}`;
      btn.innerHTML = `
        <span class="top-bar-name">${r.sigungu}</span>
        <div class="top-bar-track"><div class="top-bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
        <span class="top-bar-val">${fmt(r.total_heads)}두</span>
      `;
      btn.addEventListener("click", () => {
        state.selectedIds.clear();
        state.selectedIds.add(r.id);
        renderRegions();
        renderTopChart();
        els.calcForm.requestSubmit();
      });
      els.topChart.appendChild(btn);
    }
  }

  function renderBiCharts(totals) {
    // 1) Sido Stacked Bar Chart
    if (els.sidoBiChart) {
      const bySido = new Map();
      for (const r of state.regions) {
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
      const maxSido = Math.max(...sidoList.map((s) => s.total), 1);

      els.sidoBiChart.innerHTML = "";
      for (const s of sidoList) {
        const hPct = (s.hanwoo / maxSido) * 100;
        const bPct = (s.beef / maxSido) * 100;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "sido-bar-row";
        btn.title = `${s.sido} (${s.count}개 시군): 한우 ${fmt(s.hanwoo)}두 / 육우 ${fmt(s.beef)}두`;
        btn.innerHTML = `
          <span class="sido-bar-label">${s.sido.replace("특별자치도", "").replace("광역시", "")}</span>
          <div class="sido-bar-track">
            <div class="sido-seg-hanwoo" style="width:${hPct.toFixed(1)}%"></div>
            <div class="sido-seg-beef" style="width:${bPct.toFixed(1)}%"></div>
          </div>
          <span class="sido-bar-val">${fmt(Math.round(s.total / 1000))}천두</span>
        `;
        btn.addEventListener("click", () => {
          els.sidoFilter.value = els.sidoFilter.value === s.sido ? "" : s.sido;
          loadRegions();
        });
        els.sidoBiChart.appendChild(btn);
      }
    }

    // 2) Species Donut Chart
    if (els.speciesDonut && totals) {
      const hanwoo = totals.hanwoo_heads || 0;
      const beef = totals.beef_heads || 0;
      const total = Math.max(hanwoo + beef, 1);
      const hPct = ((hanwoo / total) * 100).toFixed(1);
      const bPct = (100 - Number(hPct)).toFixed(1);

      els.speciesDonut.style.background = `conic-gradient(#0071e3 0% ${hPct}%, #ff9500 ${hPct}% 100%)`;
      els.donutTotal.textContent = `${fmt(Math.round(total / 10000))}만두`;
      els.donutLegend.innerHTML = `
        <div class="donut-leg-row"><i class="dot dot-normal"></i><span>한우 <strong>${fmt(hanwoo)}두</strong> (${hPct}%)</span></div>
        <div class="donut-leg-row"><i class="dot dot-zone10"></i><span>육우 <strong>${fmt(beef)}두</strong> (${bPct}%)</span></div>
        <div class="donut-leg-row"><span>총 사육 농가 <strong>${fmt(totals.total_farms)}호</strong></span></div>
      `;
    }
  }

  function initMap() {
    if (typeof window.L === "undefined") return;
    const mapEl = document.getElementById("quarantine-map");
    if (!mapEl) return;

    state.map = window.L.map(mapEl, { scrollWheelZoom: true }).setView([36.35, 127.85], 7);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 18,
    }).addTo(state.map);

    state.zonesLayer = window.L.layerGroup().addTo(state.map);
    state.markersLayer = window.L.layerGroup().addTo(state.map);
  }

  function renderMap(fitSelected = false) {
    if (!state.map || !state.markersLayer || !state.zonesLayer) return;

    state.markersLayer.clearLayers();
    state.zonesLayer.clearLayers();
    if (state.heatLayer) {
      state.map.removeLayer(state.heatLayer);
      state.heatLayer = null;
    }

    const showHeat = state.mapMode === "both" || state.mapMode === "heat";
    const showMarkers = state.mapMode === "both" || state.mapMode === "marker";

    // Build HeatMap points weighted by total_heads
    if (showHeat && typeof window.L.heatLayer === "function" && state.regions.length > 0) {
      const maxHeads = Math.max(...state.regions.map((r) => r.total_heads || 0), 1);
      const heatPoints = state.regions
        .filter((r) => r.lat !== undefined && r.lon !== undefined)
        .map((r) => [r.lat, r.lon, Math.max(0.25, (r.total_heads || 0) / maxHeads)]);

      state.heatLayer = window.L.heatLayer(heatPoints, {
        radius: 36,
        blur: 24,
        maxZoom: 10,
        gradient: {
          0.2: "#38bdf8",
          0.45: "#34c759",
          0.65: "#ffcc00",
          0.85: "#ff9500",
          1.0: "#ff3b30",
        },
      }).addTo(state.map);
    }

    const selectedLatLngs = [];
    const nearbySet = new Set(state.lastNearbyIds || []);
    const selectedCoords = [];

    for (const r of state.regions) {
      if (r.lat === undefined || r.lon === undefined) continue;
      const isSelected = state.selectedIds.has(r.id);
      const isNearby = !isSelected && nearbySet.has(r.id);
      const radius = Math.max(6, Math.min(18, Math.sqrt(r.total_heads / 280)));

      if (isSelected) {
        selectedLatLngs.push([r.lat, r.lon]);
        selectedCoords.push([r.lat, r.lon]);
        // 10km 보호지역
        window.L.circle([r.lat, r.lon], {
          radius: 10000,
          color: "#ff9500",
          weight: 1.5,
          fillColor: "#ff9500",
          fillOpacity: 0.12,
        }).addTo(state.zonesLayer);

        // 3km 관리지역
        window.L.circle([r.lat, r.lon], {
          radius: 3000,
          color: "#ff3b30",
          weight: 2,
          fillColor: "#ff3b30",
          fillOpacity: 0.2,
        }).addTo(state.zonesLayer);
      }

      if (showMarkers || isSelected || isNearby) {
        const strokeColor = isSelected ? "#c41e14" : isNearby ? "#d97706" : "#0071e3";
        const fillColor = isSelected ? "#ff3b30" : isNearby ? "#ff9500" : "#0071e3";

        const marker = window.L.circleMarker([r.lat, r.lon], {
          radius,
          color: strokeColor,
          weight: isSelected || isNearby ? 2.5 : 1.5,
          fillColor,
          fillOpacity: isSelected ? 0.92 : isNearby ? 0.85 : 0.65,
        });

        marker.bindTooltip(
          `${r.sigungu} (${fmt(r.total_heads)}두)${isNearby ? " · 인접 위험" : ""}`,
          { direction: "top" }
        );
        marker.bindPopup(
          `<strong>${r.sido} ${r.sigungu}</strong><br/>` +
          `총 농가: ${fmt(r.total_farms)}호<br/>` +
          `한우: ${fmt(r.hanwoo_heads)}두 / 육우: ${fmt(r.beef_heads)}두<br/>` +
          `합계: <strong>${fmt(r.total_heads)}두</strong>`
        );

        marker.on("click", () => {
          if (state.selectedIds.has(r.id)) {
            state.selectedIds.delete(r.id);
          } else {
            state.selectedIds.add(r.id);
          }
          renderRegions();
          renderTopChart();
          renderMap(false);
        });

        marker.addTo(state.markersLayer);
      }
    }

    // Draw dashed spread-link lines from primary selected region to 40km nearby regions
    if (selectedCoords.length > 0 && nearbySet.size > 0) {
      const origin = selectedCoords[0];
      for (const r of state.regions) {
        if (nearbySet.has(r.id) && r.lat !== undefined && r.lon !== undefined) {
          window.L.polyline([origin, [r.lat, r.lon]], {
            color: "#ff9500",
            weight: 2,
            dashArray: "6 6",
            opacity: 0.75,
          }).addTo(state.zonesLayer);
        }
      }
    }

    if (fitSelected && selectedLatLngs.length > 0) {
      if (selectedLatLngs.length === 1) {
        state.map.setView(selectedLatLngs[0], 10);
      } else {
        state.map.fitBounds(selectedLatLngs, { padding: [40, 40], maxZoom: 10 });
      }
    }
  }

  function renderRegions() {
    els.regionTbody.innerHTML = "";
    for (const r of state.regions) {
      const checked = state.selectedIds.has(r.id);
      const tr = document.createElement("tr");
      if (checked) tr.classList.add("selected");
      tr.innerHTML = `
        <td><input type="checkbox" ${checked ? "checked" : ""} aria-label="${r.sido} ${r.sigungu} 선택" /></td>
        <td>
          <strong>${r.sigungu}</strong>
          <span class="sido-sub">${r.sido} · ${r.reference_month}</span>
        </td>
        <td class="num">${fmt(r.total_farms)}</td>
        <td class="num">${fmt(r.hanwoo_heads)}</td>
        <td class="num">${fmt(r.beef_heads)}</td>
        <td class="num"><strong>${fmt(r.total_heads)}</strong></td>
      `;
      tr.addEventListener("click", (e) => {
        if (e.target.tagName !== "INPUT") {
          const chk = tr.querySelector("input[type=checkbox]");
          chk.checked = !chk.checked;
        }
        const isNowChecked = tr.querySelector("input[type=checkbox]").checked;
        if (isNowChecked) {
          state.selectedIds.add(r.id);
          tr.classList.add("selected");
        } else {
          state.selectedIds.delete(r.id);
          tr.classList.remove("selected");
        }
        updateSelectedBadge();
        renderMap(false);
      });
      els.regionTbody.appendChild(tr);
    }
    updateSelectedBadge();
  }

  async function loadRegions() {
    const params = new URLSearchParams();
    if (els.sidoFilter.value) params.set("sido", els.sidoFilter.value);
    if (els.regionSearch.value.trim()) params.set("q", els.regionSearch.value.trim());

    const data = await apiJson(`/api/regions?${params.toString()}`);
    state.regions = data.items || [];

    // Populate sido dropdown once or preserve selection
    const currentSido = els.sidoFilter.value;
    els.sidoFilter.innerHTML = '<option value="">전체 시도</option>';
    for (const s of data.sidos || []) {
      const opt = document.createElement("option");
      opt.value = s;
      opt.textContent = s;
      if (s === currentSido) opt.selected = true;
      els.sidoFilter.appendChild(opt);
    }

    const t = data.totals || {};
    els.kpiRegions.textContent = `${fmt(t.region_count)}개`;
    els.kpiFarms.textContent = `${fmt(t.total_farms)}호`;
    els.kpiHanwoo.textContent = `${fmt(t.hanwoo_heads)}두`;
    els.kpiBeef.textContent = `${fmt(t.beef_heads)}두`;

    renderRegions();
    renderTopChart();
    renderBiCharts(t);
    renderMap(false);
  }

  async function loadSimulations() {
    const data = await apiJson("/api/simulations");
    const items = data.items || [];
    els.simLogs.innerHTML = "";
    if (items.length === 0) {
      els.simLogs.innerHTML = '<p class="help-text">아직 저장된 방역 시뮬레이션 기록이 없습니다.</p>';
      return;
    }
    for (const item of items) {
      const div = document.createElement("div");
      div.className = "log-item";
      const diseaseLabel = item.disease_type === "FMD" ? "구제역" : "럼피스킨병";
      const regionsText = (item.target_regions || []).slice(0, 3).join(", ") +
        (item.target_regions.length > 3 ? ` 외 ${item.target_regions.length - 3}곳` : "");
      const timeStr = new Date(item.created_at).toLocaleString("ko-KR", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
      div.innerHTML = `
        <div>
          <div class="log-title">[${diseaseLabel}] ${regionsText}</div>
          <div class="log-meta">살처분 ${fmt(item.culling_heads)}두 · 백신 ${fmt(item.vaccine_doses_needed)}도즈 (${fmt(item.vials_needed)}병)</div>
        </div>
        <div class="log-meta">${timeStr}</div>
      `;
      els.simLogs.appendChild(div);
    }
  }

  // Event Listeners
  els.toggleIngestBtn.addEventListener("click", () => {
    els.ingestPanel.classList.toggle("hidden");
  });

  els.alertClose.addEventListener("click", hideAlert);

  els.addNearbyBtn.addEventListener("click", () => {
    if (!state.lastNearbyIds.length) return;
    state.lastNearbyIds.forEach((id) => state.selectedIds.add(id));
    renderRegions();
    renderMap(true);
    els.calcForm.requestSubmit();
  });
  els.sidoFilter.addEventListener("change", loadRegions);
  els.regionSearch.addEventListener("input", loadRegions);

  els.selectAllChk.addEventListener("change", () => {
    if (els.selectAllChk.checked) {
      state.regions.forEach((r) => state.selectedIds.add(r.id));
    } else {
      state.regions.forEach((r) => state.selectedIds.delete(r.id));
    }
    renderRegions();
    renderTopChart();
    renderBiCharts(t);
    renderMap(false);
  });

  els.clearSelectBtn.addEventListener("click", () => {
    state.selectedIds.clear();
    els.selectAllChk.checked = false;
    renderRegions();
    renderTopChart();
    renderBiCharts(t);
    renderMap(false);
  });

  // Map mode toggle
  document.querySelectorAll('input[name="map-mode"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      state.mapMode = radio.value;
      renderMap(false);
    });
  });

  // Map reset button (view whole Korea)
  const mapResetBtn = document.getElementById("map-reset-btn");
  if (mapResetBtn) {
    mapResetBtn.addEventListener("click", () => {
      if (state.map) state.map.setView([36.35, 127.85], 7);
    });
  }

  // Quick scenario preset buttons
  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const names = (btn.dataset.preset || "").split(",").map((s) => s.trim()).filter(Boolean);
      state.selectedIds.clear();
      for (const r of state.regions) {
        if (names.includes(r.sigungu)) state.selectedIds.add(r.id);
      }
      renderRegions();
      renderTopChart();
      renderMap(true);
      if (state.selectedIds.size > 0) els.calcForm.requestSubmit();
    });
  });

  // Auto switch default vial size when disease changes
  document.querySelectorAll('input[name="disease"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      els.vialSize.value = radio.value === "FMD" ? "50" : "25";
    });
  });

  els.calcForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    hideAlert();
    if (state.selectedIds.size === 0) {
      showAlert("좌측 목록에서 발생 시군을 1개 이상 선택해 주세요.", true);
      return;
    }

    const disease = document.querySelector('input[name="disease"]:checked').value;
    try {
      const result = await apiJson("/api/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          region_ids: Array.from(state.selectedIds),
          disease_type: disease,
          outbreak_farms: Number(els.outbreakFarms.value),
          custom_culling_heads: els.customCulling.value,
          vaccine_coverage_pct: Number(els.vaccineCoverage.value),
          reserve_rate_pct: Number(els.reserveRate.value),
          vial_size: Number(els.vialSize.value),
        }),
      });

      const q = result.quarantine;
      const rs = result.region_summary;

      els.resultTitle.textContent = `${result.disease_label} 방역 소요량 산출 결과`;
      els.resultSimId.textContent = `시뮬레이션 #${result.simulation_id}`;
      els.resultRegions.textContent = `대상 지역(${rs.count}곳): ${rs.names.join(", ")} · 총 ${fmt(rs.total_farms)}호 / ${fmt(rs.total_heads)}두`;
      els.resCulling.textContent = `${fmt(q.culling_heads)}두`;
      els.resCullingSub.textContent = `전체 사육두수의 ${q.culling_ratio_pct}%`;
      els.resTarget.textContent = `${fmt(q.vaccine_target_heads)}두`;
      els.resTargetSub.textContent = `잔여 ${fmt(q.remaining_heads)}두 중 ${q.vaccine_coverage_pct}% 접종`;
      els.resDoses.textContent = `${fmt(q.vaccine_doses_needed)} 도즈`;
      els.resVials.textContent = `필요 바이알: ${fmt(q.vials_needed)}병 (${q.vial_size}두분/병, 여유율 ${q.reserve_rate_pct}%)`;
      els.resBasis.textContent = q.culling_basis;

      // Resources & Budget
      const resInfo = result.resources || {};
      els.resTeams.textContent = `${fmt(resInfo.recommended_teams_3d)}개 반`;
      els.resTeamDays.textContent = `총 ${fmt(resInfo.team_days)}반·일 (120두/일)`;
      els.resDisinfectant.textContent = `${fmt(resInfo.disinfectant_liters)} L`;
      const totalCost = (resInfo.estimated_compensation_krw || 0) + (resInfo.disposal_cost_krw || 0);
      els.resBudget.textContent = fmtKrw(totalCost);
      els.resBudgetSub.textContent = `보상 ${fmtKrw(resInfo.estimated_compensation_krw || 0)} + 처리 ${fmtKrw(resInfo.disposal_cost_krw || 0)}`;

      // Weather Risk Hero Banner
      const wr = result.weather_risk;
      if (wr) {
        const levelCls = wr.risk_level === "높음" ? "high" : wr.risk_level === "낮음" ? "low" : "mid";
        els.weatherRiskBox.className = `risk-hero ${levelCls}`;
        els.weatherRiskBox.classList.remove("hidden");
        els.riskBadge.textContent = `전파 위험도: ${wr.risk_level}`;
        els.riskMetrics.textContent = `기온 ${wr.temperature_c}°C · 습도 ${wr.humidity_pct}% · 풍속 ${wr.wind_speed_ms}m/s · ${wr.wind_direction_text}`;
        els.riskComment.textContent = wr.comment;

        // Air Quality work grade
        if (wr.air_quality && els.airWorkLine) {
          const aq = wr.air_quality;
          els.airWorkLine.textContent = `야외 방역 작업환경: ${aq.work_grade} (PM10 ${aq.pm10 ?? "--"}㎍/㎥ · PM2.5 ${aq.pm2_5 ?? "--"}㎍/㎥ · AQI ${aq.us_aqi ?? "--"})`;
          els.airWorkLine.classList.remove("hidden");
        } else if (els.airWorkLine) {
          els.airWorkLine.classList.add("hidden");
        }

        // 7-day optimal schedule
        const sched = wr.schedule_7d || [];
        if (sched.length > 0 && els.scheduleBox && els.scheduleStrip) {
          const okDays = sched.filter((d) => d.suitable).length;
          els.scheduleSummary.textContent = `향후 7일 중 최적 작업일 ${okDays}일`;
          els.scheduleStrip.innerHTML = "";
          for (const d of sched) {
            const dt = new Date(`${d.date}T00:00:00`);
            const label = dt.toLocaleDateString("ko-KR", { month: "numeric", day: "numeric", weekday: "short" });
            const div = document.createElement("div");
            div.className = `sched-day ${d.suitable ? "ok" : "warn"}`;
            div.innerHTML = `
              <span class="sched-date">${label}</span>
              <span>강수 ${d.pop_pct}%</span>
              <span>풍속 ${d.max_wind_ms}m/s</span>
              <span class="sched-tag">${d.label}</span>
            `;
            els.scheduleStrip.appendChild(div);
          }
          els.scheduleBox.classList.remove("hidden");
        } else if (els.scheduleBox) {
          els.scheduleBox.classList.add("hidden");
        }
      } else {
        els.weatherRiskBox.classList.add("hidden");
        if (els.scheduleBox) els.scheduleBox.classList.add("hidden");
      }

      // Nearby Regions
      const nearby = result.nearby_regions || [];
      state.lastNearbyIds = nearby.map((n) => n.id);
      if (nearby.length > 0) {
        els.nearbyBox.classList.remove("hidden");
        els.nearbyChips.innerHTML = "";
        for (const n of nearby) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "nearby-chip";
          btn.textContent = `${n.sigungu} (${n.distance_km}km · ${fmt(n.total_heads)}두)`;
          btn.addEventListener("click", () => {
            state.selectedIds.add(n.id);
            renderRegions();
            renderMap(true);
            els.calcForm.requestSubmit();
          });
          els.nearbyChips.appendChild(btn);
        }
      } else {
        els.nearbyBox.classList.add("hidden");
      }

      els.resultCard.classList.remove("hidden");
      renderMap(true);
      await loadSimulations();
    } catch (err) {
      showAlert(err.message, true);
    }
  });

  els.csvUploadBtn.addEventListener("click", async () => {
    const file = els.csvFileInput.files?.[0];
    if (!file) {
      showAlert("업로드할 CSV 파일을 선택해 주세요.", true);
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const res = await apiJson("/api/ingest/csv", {
        method: "POST",
        headers: { "Content-Type": "text/csv" },
        body: buf,
      });
      showAlert(res.message);
      await loadRegions();
    } catch (err) {
      showAlert(err.message, true);
    }
  });

  els.sampleCsvBtn.addEventListener("click", () => {
    const sample = "\uFEFF시도,시군,한우농가수,한우두수,육우농가수,육우두수,기준년월\n경상북도,봉화군,620,21500,8,340,2026-12\n";
    const blob = new Blob([sample], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "한우_육우_사육규모_업로드양식.csv";
    a.click();
  });

  els.mafraFetchBtn.addEventListener("click", async () => {
    els.mafraFetchBtn.disabled = true;
    els.mafraFetchBtn.textContent = "수집 중...";
    try {
      const res = await apiJson("/api/ingest/mafra", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: els.mafraKey.value,
          grid_id: els.mafraGrid.value,
          species_mode: els.mafraSpecies.value,
        }),
      });
      showAlert(res.message);
      await loadRegions();
    } catch (err) {
      showAlert(err.message, true);
    } finally {
      els.mafraFetchBtn.disabled = false;
      els.mafraFetchBtn.textContent = "MAFRA API 수집 및 적재";
    }
  });

  els.reseedBtn.addEventListener("click", async () => {
    try {
      const res = await apiJson("/api/ingest/seed", { method: "POST" });
      showAlert(`초기 전국 주요 시군 데이터 ${res.ingested}건을 DB에 복원·적재했습니다.`);
      await loadRegions();
    } catch (err) {
      showAlert(err.message, true);
    }
  });

  function initAppleMotionEffects() {
    // 1) Mouse spotlight tracking (rAF-throttled)
    let pointerRaf = 0;
    window.addEventListener(
      "pointermove",
      (e) => {
        if (pointerRaf) return;
        pointerRaf = window.requestAnimationFrame(() => {
          document.body.style.setProperty("--mx", `${e.clientX}px`);
          document.body.style.setProperty("--my", `${e.clientY}px`);
          pointerRaf = 0;
        });
      },
      { passive: true }
    );

    // 2) Scroll parallax & sticky frosted header
    let scrollRaf = 0;
    const onScroll = () => {
      if (scrollRaf) return;
      scrollRaf = window.requestAnimationFrame(() => {
        const y = window.scrollY || 0;
        document.body.style.setProperty("--scroll-y", `${y}px`);
        document.body.classList.toggle("is-scrolled", y > 24);
        scrollRaf = 0;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    // 3) Scroll-reveal for cards & KPIs
    const targets = document.querySelectorAll(".kpi-card, .card");
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-visible");
              io.unobserve(entry.target);
            }
          }
        },
        { threshold: 0.08, rootMargin: "0px 0px -24px 0px" }
      );
      targets.forEach((el, idx) => {
        el.classList.add("reveal-on-scroll");
        el.style.transitionDelay = `${Math.min(idx * 35, 220)}ms`;
        io.observe(el);
      });
    }
  }

  async function loadNews() {
    if (!els.newsGrid) return;
    try {
      const data = await apiJson("/api/news");
      const items = data.items || [];
      els.newsGrid.innerHTML = "";
      if (items.length === 0) {
        els.newsGrid.innerHTML = '<p class="help-text">현재 불러올 수 있는 뉴스가 없습니다.</p>';
        return;
      }
      for (const n of items) {
        const a = document.createElement("a");
        a.className = "news-card";
        a.href = n.link;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        const dateText = n.pub_date
          ? new Date(n.pub_date).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })
          : "";
        a.innerHTML = `
          <div class="news-title">${n.title}</div>
          <div class="news-meta">${n.source}${dateText ? ` · ${dateText}` : ""}</div>
        `;
        els.newsGrid.appendChild(a);
      }
    } catch {
      els.newsGrid.innerHTML = '<p class="help-text">뉴스 피드를 불러오지 못했습니다.</p>';
    }
  }

  function haversineDist(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  if (els.geoBtn) {
    els.geoBtn.addEventListener("click", () => {
      if (!("geolocation" in navigator)) {
        showAlert("이 브라우저는 위치 정보(Geolocation)를 지원하지 않습니다.", true);
        return;
      }
      els.geoBtn.disabled = true;
      els.geoBtn.textContent = "위치 확인 중...";
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords;
          let closest = null;
          let minD = Infinity;
          for (const r of state.regions) {
            if (r.lat === undefined || r.lon === undefined) continue;
            const d = haversineDist(latitude, longitude, r.lat, r.lon);
            if (d < minD) {
              minD = d;
              closest = r;
            }
          }
          els.geoBtn.disabled = false;
          els.geoBtn.textContent = "📍 내 위치 방역";
          if (!closest) {
            showAlert("가장 가까운 시군을 찾지 못했습니다.", true);
            return;
          }
          state.selectedIds.clear();
          state.selectedIds.add(closest.id);
          renderRegions();
          renderTopChart();
          renderMap(true);
          showAlert(`현재 위치에서 가장 가까운 '${closest.sido} ${closest.sigungu}' (약 ${minD.toFixed(1)}km) 기준으로 방역 시뮬레이션을 실행합니다.`);
          els.calcForm.requestSubmit();
        },
        () => {
          els.geoBtn.disabled = false;
          els.geoBtn.textContent = "📍 내 위치 방역";
          showAlert("브라우저 위치 권한이 거부되었거나 확인할 수 없습니다.", true);
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    });
  }

  // Init
  initAppleMotionEffects();
  initMap();
  loadNews();
  Promise.all([loadRegions(), loadSimulations()])
    .then(() => {
      // Auto-select 안동시 (or first region) on load so impact is immediately visible
      if (state.regions.length > 0 && state.selectedIds.size === 0) {
        const defaultRegion = state.regions.find((r) => r.sigungu === "안동시") || state.regions[0];
        state.selectedIds.add(defaultRegion.id);
        renderRegions();
        renderTopChart();
        els.calcForm.requestSubmit();
      }
    })
    .catch((err) => showAlert(err.message, true));
})();
