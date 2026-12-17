(() => {
  "use strict";

  const state = {
    regions: [],
    selectedIds: new Set(),
    map: null,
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
    simLogs: document.getElementById("sim-logs"),
  };

  const fmt = (n) => Number(n || 0).toLocaleString("ko-KR");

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

    const selectedLatLngs = [];

    for (const r of state.regions) {
      if (r.lat === undefined || r.lon === undefined) continue;
      const isSelected = state.selectedIds.has(r.id);
      const radius = Math.max(6, Math.min(18, Math.sqrt(r.total_heads / 280)));

      if (isSelected) {
        selectedLatLngs.push([r.lat, r.lon]);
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

      const marker = window.L.circleMarker([r.lat, r.lon], {
        radius,
        color: isSelected ? "#c41e14" : "#0071e3",
        weight: isSelected ? 2.5 : 1.5,
        fillColor: isSelected ? "#ff3b30" : "#0071e3",
        fillOpacity: isSelected ? 0.92 : 0.65,
      });

      marker.bindTooltip(`${r.sigungu} (${fmt(r.total_heads)}두)`, { direction: "top" });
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
        renderMap(false);
      });

      marker.addTo(state.markersLayer);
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
  els.sidoFilter.addEventListener("change", loadRegions);
  els.regionSearch.addEventListener("input", loadRegions);

  els.selectAllChk.addEventListener("change", () => {
    if (els.selectAllChk.checked) {
      state.regions.forEach((r) => state.selectedIds.add(r.id));
    } else {
      state.regions.forEach((r) => state.selectedIds.delete(r.id));
    }
    renderRegions();
    renderMap(false);
  });

  els.clearSelectBtn.addEventListener("click", () => {
    state.selectedIds.clear();
    els.selectAllChk.checked = false;
    renderRegions();
    renderMap(false);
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

  // Init
  initMap();
  Promise.all([loadRegions(), loadSimulations()]).catch((err) => showAlert(err.message, true));
})();
