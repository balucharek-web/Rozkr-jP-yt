/*
 * Rozszerzenia Pro (Etap 2) — zintegrowane wizualnie 1:1 z oryginalnym CSS aplikacji:
 *  - Zapisywanie i otwieranie projektów użytkownika (localStorage + eksport/import JSON)
 *  - Wiele materiałów / grubości w jednym zleceniu
 *  - Import / eksport CSV oraz wklejanie prosto z Excela
 *  - Kompensacja grubości okleiny (wymiar netto vs wymiar cięcia)
 *  - Odblokowane cele optymalizacji (produkcja / min. odpad / min. płyt / resztki)
 *  - Osobne podcięcie wstępne każdej krawędzi (L / P / G / D)
 *  - Kalkulator kosztów zlecenia (płyta, cięcie, okleina, marża)
 *  - Etykiety PDF na formatki (A4, pełny UTF-8 z polskimi znakami, schemat okleiny i kod kreskowy)
 */
(function () {
  'use strict';

  var LS_PROJECTS_KEY = 'krp_pro_projects_v1';
  var LS_CURRENT_PROJECT_ID = 'krp_pro_current_project_id_v1';

  var currentProject = null;
  var activeMaterialId = null;
  var lastCsvPreviewRows = [];
  var saveDebounceTimer = null;
  var cloudSaveTimer = null;
  var cloudSyncedUid = null;

  function isCloudSignedIn() {
    var fb = window.CutlistFirebase;
    var u = fb && typeof fb.getCurrentUser === 'function' ? fb.getCurrentUser() : null;
    return Boolean(u && u.emailVerified);
  }

  function syncProjectToCloud(project, notify) {
    if (!project || !isCloudSignedIn()) return Promise.resolve(false);
    return window.CutlistFirebase.saveProject(project)
      .then(function () {
        project.source = 'cloud';
        if (notify) showProToast('Projekt zapisany w chmurze: ' + project.name);
        return true;
      })
      .catch(function (err) {
        console.warn('[pro] Nie udało się zsynchronizować projektu z Firestore:', err);
        if (notify) showProToast('Zapisano lokalnie (brak połączenia z chmurą)');
        return false;
      });
  }

  function scheduleCloudSave() {
    if (!isCloudSignedIn()) return;
    clearTimeout(cloudSaveTimer);
    cloudSaveTimer = setTimeout(function () {
      if (currentProject) syncProjectToCloud(currentProject, false);
    }, 2800);
  }

  function loadCloudProjectsAndMerge() {
    if (!isCloudSignedIn()) return Promise.resolve();
    return window.CutlistFirebase.listProjects()
      .then(function (cloudList) {
        if (!Array.isArray(cloudList) || !cloudList.length) return;
        var localList = loadProjectsList();
        var byId = {};
        localList.forEach(function (p) { if (p && p.id) byId[p.id] = p; });
        cloudList.forEach(function (cp) {
          if (!cp || !cp.id) return;
          var existing = byId[cp.id];
          if (!existing || new Date(cp.updatedAt).getTime() >= new Date(existing.updatedAt || 0).getTime()) {
            byId[cp.id] = cp;
          } else {
            existing.source = 'cloud';
          }
        });
        var merged = Object.keys(byId).map(function (k) { return byId[k]; });
        saveProjectsList(merged);
        var modal = document.getElementById('proProjectsModal');
        if (modal && modal.style.display !== 'none') {
          renderProjectsList();
        }
        showProToast('Zsynchronizowano projekty z chmurą (' + cloudList.length + ')');
      })
      .catch(function (err) {
        console.warn('[pro] Nie udało się pobrać projektów z chmury:', err);
      });
  }

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function escapeHtml(val) {
    var d = document.createElement('div');
    d.textContent = val == null ? '' : String(val);
    return d.innerHTML;
  }

  function defaultCosts() {
    return {
      sheetPriceMode: 'sheet', // 'sheet' | 'm2'
      sheetPrice: 0,
      cutPriceMode: 'cut_m',   // 'cut_m' | 'sheet'
      cutPrice: 0,
      edgePricePerM: 0,
      marginPct: 0
    };
  }

  function emptyMaterial(name, thicknessMm) {
    return {
      id: uid('mat'),
      name: name || 'Płyta laminowana 18 mm',
      thicknessMm: Number(thicknessMm) || 18,
      costs: defaultCosts(),
      state: {
        kerf: 3,
        sheetTrim: 0,
        sheetGrainEnabled: false,
        sheetGrainDirection: 'horizontal',
        optimizationMode: 'auto',
        optimizationTarget: 'production',
        availableSheets: [],
        itemGroups: [],
        items: [],
        sheets: [],
        skipped: 0,
        edgeThicknessMm: 0,
        trimPerEdge: { l: 0, r: 0, t: 0, b: 0 }
      }
    };
  }

  function createNewProjectObj(name) {
    var mat = emptyMaterial('Płyta laminowana 18 mm', 18);
    return {
      id: uid('proj'),
      name: name || 'Nowy projekt',
      updatedAt: new Date().toISOString(),
      activeMaterialId: mat.id,
      materials: [mat]
    };
  }

  function loadProjectsList() {
    try {
      var raw = localStorage.getItem(LS_PROJECTS_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveProjectsList(list) {
    try {
      localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify(list));
    } catch (err) {
      console.warn('[pro] Nie udało się zapisać projektów w przeglądarce:', err);
    }
  }

  function getActiveMaterial() {
    if (!currentProject || !Array.isArray(currentProject.materials)) return null;
    var found = currentProject.materials.find(function (m) { return m.id === activeMaterialId; });
    if (!found) {
      found = currentProject.materials[0];
      activeMaterialId = found ? found.id : null;
    }
    return found || null;
  }

  function captureActiveMaterialState() {
    var mat = getActiveMaterial();
    if (!mat || !window.CutlistProBridge) return;
    mat.state = window.CutlistProBridge.getStateSnapshot();
    var edgeSel = document.getElementById('edgeThicknessSelect');
    if (edgeSel) mat.state.edgeThicknessMm = Math.max(0, Number(edgeSel.value) || 0);
    var tSel = document.getElementById('optimizationTargetSelect');
    if (tSel) mat.state.optimizationTarget = tSel.value;
    var tl = document.getElementById('trimLeftInput');
    var tr = document.getElementById('trimRightInput');
    var tt = document.getElementById('trimTopInput');
    var tb = document.getElementById('trimBottomInput');
    mat.state.trimPerEdge = {
      l: tl ? Math.max(0, Number(tl.value) || 0) : 0,
      r: tr ? Math.max(0, Number(tr.value) || 0) : 0,
      t: tt ? Math.max(0, Number(tt.value) || 0) : 0,
      b: tb ? Math.max(0, Number(tb.value) || 0) : 0
    };
  }

  function persistCurrentProject(silent) {
    if (!currentProject) return;
    captureActiveMaterialState();
    currentProject.updatedAt = new Date().toISOString();
    currentProject.activeMaterialId = activeMaterialId;
    var list = loadProjectsList();
    var idx = list.findIndex(function (p) { return p.id === currentProject.id; });
    if (idx >= 0) list[idx] = currentProject;
    else list.unshift(currentProject);
    saveProjectsList(list);
    try { localStorage.setItem(LS_CURRENT_PROJECT_ID, currentProject.id); } catch (_) {}
    updateProjectIndicator();
    if (!silent) {
      if (isCloudSignedIn()) {
        syncProjectToCloud(currentProject, true);
      } else {
        showProToast('Projekt zapisany: ' + currentProject.name);
      }
    } else {
      scheduleCloudSave();
    }
  }

  function scheduleAutosave() {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = setTimeout(function () {
      persistCurrentProject(true);
    }, 900);
  }

  function showProToast(text) {
    var toast = document.getElementById('proToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'proToast';
      toast.className = 'pro-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = text;
    toast.classList.add('is-visible');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toast.classList.remove('is-visible'); }, 2400);
  }

  function applyMaterialToEngine(mat) {
    if (!mat || !window.CutlistProBridge) return;
    activeMaterialId = mat.id;
    currentProject.activeMaterialId = mat.id;
    window.__edgeThicknessMm = Number(mat.state && mat.state.edgeThicknessMm || 0);
    window.__trimPerEdge = Object.assign({ l: 0, r: 0, t: 0, b: 0 }, mat.state && mat.state.trimPerEdge || {});
    window.CutlistProBridge.applyStateSnapshot(mat.state);

    var edgeSel = document.getElementById('edgeThicknessSelect');
    if (edgeSel) edgeSel.value = String(window.__edgeThicknessMm);
    var tSel = document.getElementById('optimizationTargetSelect');
    if (tSel) tSel.value = (mat.state && mat.state.optimizationTarget) || 'production';
    var tl = document.getElementById('trimLeftInput');
    var tr = document.getElementById('trimRightInput');
    var tt = document.getElementById('trimTopInput');
    var tb = document.getElementById('trimBottomInput');
    if (tl) tl.value = window.__trimPerEdge.l || '';
    if (tr) tr.value = window.__trimPerEdge.r || '';
    if (tt) tt.value = window.__trimPerEdge.t || '';
    if (tb) tb.value = window.__trimPerEdge.b || '';

    renderMaterialTabs();
    renderCostInputsFromMaterial();
    updateCostCalculation();
    updateEdgeCompNotice();
    updateProjectIndicator();
  }

  // ── UI: pasek materiałów & projektów ─────────────────────────────────────
  function updateProjectIndicator() {
    var btn = document.getElementById('proProjectsBtnLabel');
    if (btn && currentProject) {
      btn.textContent = currentProject.name.length > 22
        ? currentProject.name.slice(0, 20) + '…'
        : currentProject.name;
    }
  }

  function renderMaterialTabs() {
    var wrap = document.getElementById('proMaterialTabs');
    if (!wrap || !currentProject) return;
    var html = currentProject.materials.map(function (m) {
      var active = m.id === activeMaterialId ? ' active' : '';
      var count = (m.state && Array.isArray(m.state.itemGroups))
        ? m.state.itemGroups.reduce(function (s, g) { return s + Math.max(1, Number(g.qty) || 1); }, 0)
        : 0;
      if (m.id === activeMaterialId && window.CutlistProBridge) {
        count = window.CutlistProBridge.getItemGroups().reduce(function (s, g) { return s + Math.max(1, Number(g.qty) || 1); }, 0);
      }
      return '<button type="button" class="pro-mat-tab' + active + '" data-mat-id="' + escapeHtml(m.id) + '" title="' + escapeHtml(m.name) + '">' +
        '<span>' + escapeHtml(m.name) + '</span>' +
        (count > 0 ? '<span class="pro-mat-count">' + count + '</span>' : '') +
        '</button>';
    }).join('');
    html += '<button type="button" class="pro-mat-tab pro-mat-add" id="proAddMaterialBtn" title="Dodaj kolejny materiał / grubość">+ Materiał</button>';
    if (currentProject.materials.length > 1) {
      html += '<button type="button" class="pro-mat-tab pro-mat-edit" id="proManageMaterialBtn" title="Zmień nazwę lub usuń aktywny materiał">✎</button>';
    }
    wrap.innerHTML = html;

    wrap.querySelectorAll('[data-mat-id]').forEach(function (el) {
      el.addEventListener('click', function () {
        var nextId = el.getAttribute('data-mat-id');
        if (nextId === activeMaterialId) return;
        captureActiveMaterialState();
        var nextMat = currentProject.materials.find(function (m) { return m.id === nextId; });
        if (nextMat) {
          applyMaterialToEngine(nextMat);
          persistCurrentProject(true);
        }
      });
    });

    var addBtn = document.getElementById('proAddMaterialBtn');
    if (addBtn) {
      addBtn.addEventListener('click', function () {
        openMaterialModal('add');
      });
    }
    var editBtn = document.getElementById('proManageMaterialBtn');
    if (editBtn) {
      editBtn.addEventListener('click', function () {
        openMaterialModal('edit');
      });
    }
  }

  function updateEdgeCompNotice() {
    var note = document.getElementById('edgeCompNotice');
    if (!note || !window.CutlistProBridge) return;
    var t = Number(window.__edgeThicknessMm || 0);
    if (t <= 0) {
      note.style.display = 'none';
      return;
    }
    var groups = window.CutlistProBridge.getItemGroups();
    var affected = groups.filter(function (g) {
      var e = g.edges || {};
      return e.l || e.r || e.t || e.b;
    }).length;
    note.style.display = 'block';
    note.textContent = 'Kompensacja ' + t.toFixed(1) + ' mm aktywna' +
      (affected > 0 ? ' — ' + affected + ' grup ma przeliczony wymiar cięcia (PDF, CSV, etykiety).' : ' — oznacz krawędzie do okleinowania.');
  }

  // ── UI: Kalkulator kosztów w karcie podsumowania ─────────────────────────
  function renderCostInputsFromMaterial() {
    var mat = getActiveMaterial();
    if (!mat) return;
    var c = Object.assign(defaultCosts(), mat.costs || {});
    mat.costs = c;
    var setVal = function (id, v) { var el = document.getElementById(id); if (el) el.value = v; };
    setVal('costSheetMode', c.sheetPriceMode);
    setVal('costSheetPrice', c.sheetPrice || '');
    setVal('costCutMode', c.cutPriceMode);
    setVal('costCutPrice', c.cutPrice || '');
    setVal('costEdgePrice', c.edgePricePerM || '');
    setVal('costMarginPct', c.marginPct || '');
  }

  function readCostInputsToMaterial() {
    var mat = getActiveMaterial();
    if (!mat) return defaultCosts();
    var num = function (id) {
      var el = document.getElementById(id);
      return el ? Math.max(0, Number(String(el.value).replace(',', '.')) || 0) : 0;
    };
    var str = function (id, fb) {
      var el = document.getElementById(id);
      return el ? el.value : fb;
    };
    mat.costs = {
      sheetPriceMode: str('costSheetMode', 'sheet'),
      sheetPrice: num('costSheetPrice'),
      cutPriceMode: str('costCutMode', 'cut_m'),
      cutPrice: num('costCutPrice'),
      edgePricePerM: num('costEdgePrice'),
      marginPct: num('costMarginPct')
    };
    return mat.costs;
  }

  function fmtPln(v) {
    return (Number(v) || 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' zł';
  }

  function updateCostCalculation() {
    var out = document.getElementById('proCostBreakdown');
    if (!out || !window.CutlistProBridge) return;
    var stats = window.CutlistProBridge.getSummaryStats();
    var c = readCostInputsToMaterial();
    var matCost = c.sheetPriceMode === 'm2'
      ? stats.sheetAreaM2 * c.sheetPrice
      : stats.sheetsCount * c.sheetPrice;
    var cutCost = c.cutPriceMode === 'sheet'
      ? stats.sheetsCount * c.cutPrice
      : stats.cutLengthM * c.cutPrice;
    var edgeCost = stats.edgeM * c.edgePricePerM;
    var subtotal = matCost + cutCost + edgeCost;
    var total = subtotal * (1 + c.marginPct / 100);

    var totalBadge = document.getElementById('proCostTotalValue');
    if (totalBadge) totalBadge.textContent = fmtPln(total);
    out.innerHTML =
      '<div class="pro-cost-line"><span>Płyty (' + (c.sheetPriceMode === 'm2' ? stats.sheetAreaM2.toFixed(2) + ' m²' : stats.sheetsCount + ' szt.') + '):</span><b>' + fmtPln(matCost) + '</b></div>' +
      '<div class="pro-cost-line"><span>Cięcie (' + (c.cutPriceMode === 'sheet' ? stats.sheetsCount + ' szt.' : stats.cutLengthM.toFixed(1) + ' mb') + '):</span><b>' + fmtPln(cutCost) + '</b></div>' +
      '<div class="pro-cost-line"><span>Okleinowanie (' + stats.edgeM.toFixed(2) + ' mb):</span><b>' + fmtPln(edgeCost) + '</b></div>' +
      (c.marginPct > 0 ? '<div class="pro-cost-line"><span>Narzut / marża (' + c.marginPct + '%):</span><b>' + fmtPln(total - subtotal) + '</b></div>' : '') +
      '<div class="pro-cost-line pro-cost-line-total"><span>Razem (szacunek):</span><b>' + fmtPln(total) + '</b></div>';
  }

  // ── CSV Parser & Exporter ────────────────────────────────────────────────
  function parseNumberPl(str) {
    var cleaned = String(str || '').trim().replace(/\s+/g, '').replace(',', '.');
    var n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  }

  function parseBoolFlag(str) {
    var s = String(str || '').trim().toLowerCase();
    return s === '1' || s === 'tak' || s === 'yes' || s === 'true' || s === 'x' || s === 't' || s === 'y';
  }

  function parseGrainFlag(str) {
    var s = String(str || '').trim().toLowerCase();
    if (/^(h|poz|poziom|horizontal|szer)/.test(s)) return 'horizontal';
    if (/^(v|pio|pion|vertical|wys)/.test(s)) return 'vertical';
    return 'any';
  }

  function parseEdgesCode(str) {
    var s = String(str || '').trim().toUpperCase();
    if (!s || s === '-' || s === '0' || s === 'BRAK') return { l: false, r: false, t: false, b: false };
    if (s === 'ALL' || s === 'WSZ' || s === '4') return { l: true, r: true, t: true, b: true };
    return {
      l: s.includes('L'),
      r: s.includes('P') || s.includes('R'),
      t: s.includes('G') || s.includes('T'),
      b: s.includes('D') || s.includes('B')
    };
  }

  function parseCsvText(rawText) {
    var lines = String(rawText || '').replace(/^\uFEFF/, '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    if (!lines.length) return [];
    var sample = lines[0];
    var delim = sample.includes('\t') ? '\t' : (sample.split(';').length >= sample.split(',').length ? ';' : ',');

    var rows = lines.map(function (line) {
      return line.split(delim).map(function (cell) { return cell.trim().replace(/^"(.*)"$/, '$1'); });
    });

    // Wykryj czy pierwszy wiersz to nagłówek
    var first = rows[0].map(function (c) { return c.toLowerCase(); });
    var hasHeader = first.some(function (c) {
      return /dług|dlug|szer|wys|width|height|length|ilość|ilosc|qty|nazwa|name|oklein|edge|słoj|sloj|grain/.test(c);
    });

    var startIdx = hasHeader ? 1 : 0;
    var map = { w: 0, h: 1, qty: 2, name: 3, edges: 4, grain: 5, l: -1, r: -1, t: -1, b: -1 };
    if (hasHeader) {
      map = { w: -1, h: -1, qty: -1, name: -1, edges: -1, grain: -1, l: -1, r: -1, t: -1, b: -1 };
      first.forEach(function (col, i) {
        if (map.w === -1 && /dług|dlug|length|width|^w$|^l$/.test(col)) map.w = i;
        else if (map.h === -1 && /szer|wys|height|^h$/.test(col)) map.h = i;
        else if (map.qty === -1 && /ilość|ilosc|qty|szt|count/.test(col)) map.qty = i;
        else if (map.name === -1 && /nazwa|name|opis|etykieta|element/.test(col)) map.name = i;
        else if (map.l === -1 && /^l$|lewa|left/.test(col)) map.l = i;
        else if (map.r === -1 && /^p$|^r$|prawa|right/.test(col)) map.r = i;
        else if (map.t === -1 && /^g$|^t$|góra|gora|top/.test(col)) map.t = i;
        else if (map.b === -1 && /^d$|^b$|dół|dol|bottom/.test(col)) map.b = i;
        else if (map.edges === -1 && /oklein|obrzeż|obrzez|edge/.test(col)) map.edges = i;
        else if (map.grain === -1 && /słoj|sloj|słój|grain|kierunek/.test(col)) map.grain = i;
      });
      if (map.w === -1) map.w = 0;
      if (map.h === -1) map.h = 1;
      if (map.qty === -1) map.qty = 2;
    }

    var parsed = [];
    for (var i = startIdx; i < rows.length; i++) {
      var r = rows[i];
      var w = parseNumberPl(r[map.w]);
      var h = parseNumberPl(r[map.h]);
      var qty = Math.max(1, Math.round(parseNumberPl(map.qty >= 0 ? r[map.qty] : '1') || 1));
      if (w <= 0 || h <= 0) continue;
      var edges = (map.l >= 0 || map.r >= 0 || map.t >= 0 || map.b >= 0)
        ? {
            l: map.l >= 0 && parseBoolFlag(r[map.l]),
            r: map.r >= 0 && parseBoolFlag(r[map.r]),
            t: map.t >= 0 && parseBoolFlag(r[map.t]),
            b: map.b >= 0 && parseBoolFlag(r[map.b])
          }
        : parseEdgesCode(map.edges >= 0 ? r[map.edges] : '');
      parsed.push({
        w: w,
        h: h,
        qty: qty,
        name: map.name >= 0 ? String(r[map.name] || '').trim() : '',
        edges: edges,
        grain: parseGrainFlag(map.grain >= 0 ? r[map.grain] : '')
      });
    }
    return parsed;
  }

  function exportCsv() {
    if (!window.CutlistProBridge) return;
    var groups = window.CutlistProBridge.getItemGroups();
    if (!groups.length) { alert('Brak formatek do wyeksportowania.'); return; }
    var mat = getActiveMaterial();
    var lines = ['Materiał;Nazwa;Długość netto (mm);Szerokość netto (mm);Długość cięcia (mm);Szerokość cięcia (mm);Ilość;Okleina;Grubość okleiny (mm);Usłojenie'];
    groups.forEach(function (g, i) {
      var d = window.CutlistProBridge.getCutDims(g);
      var edgesCode = [d.edges.l ? 'L' : '', d.edges.r ? 'P' : '', d.edges.t ? 'G' : '', d.edges.b ? 'D' : ''].join('') || '-';
      var grainLabel = window.CutlistProBridge.formatCutlistGrainLabel(g.grain);
      var safeName = String(g.name || 'Formatka ' + (i + 1)).replace(/;/g, ',');
      var safeMat = String(mat ? mat.name : '').replace(/;/g, ',');
      lines.push([safeMat, safeName, d.finW, d.finH, d.cutW, d.cutH, g.qty, edgesCode, d.edgeThicknessMm, grainLabel].join(';'));
    });
    downloadTextFile(
      '\uFEFF' + lines.join('\r\n'),
      slugify((currentProject ? currentProject.name : 'rozkroj') + '-' + (mat ? mat.name : '')) + '.csv',
      'text/csv;charset=utf-8'
    );
    showProToast('Wyeksportowano CSV (gotowy do Excela)');
  }

  function slugify(s) {
    return String(s || 'projekt')
      .toLowerCase()
      .replace(/[ą]/g, 'a').replace(/[ć]/g, 'c').replace(/[ę]/g, 'e')
      .replace(/[ł]/g, 'l').replace(/[ń]/g, 'n').replace(/[ó]/g, 'o')
      .replace(/[ś]/g, 's').replace(/[źż]/g, 'z')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'projekt';
  }

  function downloadTextFile(content, filename, mime) {
    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // ── Etykiety PDF na formatki (A4, 3×8 = 24 szt. / stronę, pełny UTF-8) ────
  function drawDeterministicBarcode(pdf, x, y, w, h, seed) {
    var hash = 2166136261;
    var str = String(seed || 'KRP');
    for (var i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    pdf.setFillColor(15, 23, 42);
    var bars = 26;
    var step = w / bars;
    // Start/stop marker
    pdf.rect(x, y, step * 0.7, h, 'F');
    pdf.rect(x + w - step * 0.7, y, step * 0.7, h, 'F');
    for (var b = 1; b < bars - 1; b++) {
      hash = (hash * 1664525 + 1013904223) >>> 0;
      if ((hash & 3) !== 0) {
        var bw = ((hash >>> 4) & 1) ? step * 0.72 : step * 0.42;
        pdf.rect(x + b * step, y, bw, h, 'F');
      }
    }
  }

  async function exportLabelsPdf() {
    if (!window.CutlistProBridge) return;
    var groups = window.CutlistProBridge.getItemGroups();
    if (!groups.length) { alert('Brak formatek do wydruku etykiet!'); return; }
    var jsPDF = window.CutlistProBridge.getJsPdfConstructor();
    var pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    await window.CutlistProBridge.ensurePdfUnicodeFont(pdf);
    var hasUtf8 = Boolean(pdf.__hasUnicodeFont);
    var fontName = hasUtf8 ? 'DejaVuSans' : 'helvetica';
    var mat = getActiveMaterial();
    var projName = currentProject ? currentProject.name : 'Projekt';

    // Rozwiń wszystkie sztuki do etykiet
    var labels = [];
    groups.forEach(function (g, gi) {
      var qty = Math.max(1, Math.round(Number(g.qty) || 1));
      var d = window.CutlistProBridge.getCutDims(g);
      for (var q = 1; q <= qty; q++) {
        labels.push({
          title: g.name || ('Formatka ' + (gi + 1)),
          pieceNo: q + '/' + qty,
          dims: d,
          grain: g.grain || 'any',
          code: (gi + 1) + '-' + q + '-' + Math.round(d.cutW) + 'x' + Math.round(d.cutH)
        });
      }
    });

    var cols = 3, rows = 8;
    var marginX = 6, marginY = 8;
    var gapX = 3, gapY = 2.5;
    var cardW = (210 - marginX * 2 - gapX * (cols - 1)) / cols;
    var cardH = (297 - marginY * 2 - gapY * (rows - 1)) / rows;
    var perPage = cols * rows;

    labels.forEach(function (lbl, idx) {
      if (idx > 0 && idx % perPage === 0) pdf.addPage();
      var pos = idx % perPage;
      var col = pos % cols;
      var row = Math.floor(pos / cols);
      var x = marginX + col * (cardW + gapX);
      var y = marginY + row * (cardH + gapY);

      pdf.setDrawColor(203, 213, 225);
      pdf.setLineWidth(0.25);
      pdf.roundedRect(x, y, cardW, cardH, 1.5, 1.5, 'S');

      // Projekt + materiał
      pdf.setFont(fontName, 'normal');
      pdf.setFontSize(6);
      pdf.setTextColor(100, 116, 139);
      pdf.text(String(projName + ' • ' + (mat ? mat.name : '')).slice(0, 42), x + 2.5, y + 4);

      // Nazwa formatki + nr sztuki
      pdf.setFont(fontName, 'bold');
      pdf.setFontSize(8.5);
      pdf.setTextColor(15, 23, 42);
      pdf.text(String(lbl.title).slice(0, 24), x + 2.5, y + 8.5);
      pdf.setFontSize(6.5);
      pdf.setTextColor(71, 85, 105);
      pdf.text(lbl.pieceNo, x + cardW - 2.5, y + 8.5, { align: 'right' });

      // Wymiary cięcia & netto
      pdf.setFont(fontName, 'bold');
      pdf.setFontSize(9.5);
      pdf.setTextColor(15, 23, 42);
      pdf.text(lbl.dims.cutW + ' × ' + lbl.dims.cutH + ' mm', x + 2.5, y + 14);
      pdf.setFont(fontName, 'normal');
      pdf.setFontSize(6);
      pdf.setTextColor(71, 85, 105);
      var subLine = lbl.dims.edgeThicknessMm > 0 && (lbl.dims.cutW !== lbl.dims.finW || lbl.dims.cutH !== lbl.dims.finH)
        ? 'Cięcie (netto: ' + lbl.dims.finW + '×' + lbl.dims.finH + ', okleina ' + lbl.dims.edgeThicknessMm + ' mm)'
        : 'Wymiar gotowy = cięcie';
      pdf.text(subLine, x + 2.5, y + 17.5);

      // Mini schemat okleiny (L/P/G/D)
      var bx = x + cardW - 15.5, by = y + 11.5, bw = 13, bh = 8.5;
      pdf.setDrawColor(148, 163, 184);
      pdf.setLineWidth(0.25);
      pdf.rect(bx, by, bw, bh, 'S');
      pdf.setDrawColor(15, 23, 42);
      pdf.setLineWidth(0.95);
      if (lbl.dims.edges.t) pdf.line(bx, by, bx + bw, by);
      if (lbl.dims.edges.b) pdf.line(bx, by + bh, bx + bw, by + bh);
      if (lbl.dims.edges.l) pdf.line(bx, by, bx, by + bh);
      if (lbl.dims.edges.r) pdf.line(bx + bw, by, bx + bw, by + bh);

      // Opis okleiny i usłojenia
      var edgeTags = [lbl.dims.edges.l ? 'L' : '', lbl.dims.edges.r ? 'P' : '', lbl.dims.edges.t ? 'G' : '', lbl.dims.edges.b ? 'D' : ''].filter(Boolean).join(', ') || 'brak';
      var grainTag = lbl.grain === 'horizontal' ? '→ poz.' : (lbl.grain === 'vertical' ? '↓ pion.' : '⟲ dowolne');
      pdf.setFontSize(6);
      pdf.setTextColor(51, 65, 85);
      pdf.text('Okleina: ' + edgeTags + '  |  Słój: ' + grainTag, x + 2.5, y + 22.5);

      // Kod kreskowy na dole etykiety
      drawDeterministicBarcode(pdf, x + 2.5, y + 24.5, cardW - 19, 5.5, lbl.code);
      pdf.setFontSize(5.5);
      pdf.setTextColor(100, 116, 139);
      pdf.text(lbl.code, x + cardW - 2.5, y + 28.5, { align: 'right' });
    });

    pdf.save('etykiety-' + slugify(projName) + '.pdf');
    showProToast('Wygenerowano ' + labels.length + ' etykiet PDF');
  }

  // ── Modale: Projekty / CSV / Materiały ───────────────────────────────────
  function injectModalsAndControls() {
    // 1. Przycisk Projekty w nagłówku (tuż przed przyciskami logowania, w tym samym stylu)
    var quotaPanel = document.getElementById('quotaPanel');
    if (quotaPanel && !document.getElementById('proProjectsBtn')) {
      var projBtn = document.createElement('button');
      projBtn.type = 'button';
      projBtn.id = 'proProjectsBtn';
      projBtn.className = 'quota-panel-btn';
      projBtn.innerHTML = '📁 <span id="proProjectsBtnLabel">Projekty</span>';
      projBtn.title = 'Zapisuj i otwieraj własne projekty (lokalnie + JSON)';
      projBtn.addEventListener('click', openProjectsModal);
      quotaPanel.insertBefore(projBtn, quotaPanel.firstChild);
    }

    // 2. Pasek materiałów (nad panelem głównym, idealnie dopasowany do kontenera)
    var main = document.querySelector('main.container');
    if (main && !document.getElementById('proMaterialBar')) {
      var bar = document.createElement('div');
      bar.id = 'proMaterialBar';
      bar.className = 'pro-material-bar';
      bar.innerHTML =
        '<div class="pro-material-label">Materiał:</div>' +
        '<div class="pro-material-tabs" id="proMaterialTabs"></div>';
      main.parentNode.insertBefore(bar, main);
    }

    // 3. Odblokowany cel optymalizacji + grubość okleiny + osobne podcięcie krawędzi w "Zarządzanie płytami"
    var compactFields = document.querySelector('.panel-sheet-management-card .compact-inline-fields');
    if (compactFields && !document.getElementById('optimizationTargetSelect')) {
      var extraRow = document.createElement('div');
      extraRow.className = 'pro-inline-options';
      extraRow.innerHTML =
        '<div class="compact-inline-field">' +
          '<label>Cel optymalizacji</label>' +
          '<select id="optimizationTargetSelect" class="form-control compact-inline-input">' +
            '<option value="production" selected>Produkcja (cięcie)</option>' +
            '<option value="waste">Min. odpad</option>' +
            '<option value="sheets">Min. płyt</option>' +
            '<option value="remnants">Resztki użytkowe</option>' +
          '</select>' +
        '</div>' +
        '<div class="compact-inline-field">' +
          '<label>Grubość okleiny</label>' +
          '<select id="edgeThicknessSelect" class="form-control compact-inline-input">' +
            '<option value="0" selected>0 mm (netto)</option>' +
            '<option value="0.4">0,4 mm</option>' +
            '<option value="0.8">0,8 mm</option>' +
            '<option value="1">1,0 mm</option>' +
            '<option value="2">2,0 mm</option>' +
          '</select>' +
        '</div>' +
        '<div class="compact-inline-field pro-trim-toggle-wrap">' +
          '<label>&nbsp;</label>' +
          '<button type="button" class="btn btn-outline btn-sm pro-trim-toggle-btn" id="proTrimToggleBtn">Margines L/P/G/D</button>' +
        '</div>';
      compactFields.parentNode.insertBefore(extraRow, compactFields.nextSibling);

      var trimPanel = document.createElement('div');
      trimPanel.id = 'proTrimPerEdgePanel';
      trimPanel.className = 'pro-trim-panel';
      trimPanel.style.display = 'none';
      trimPanel.innerHTML =
        '<div class="pro-trim-grid">' +
          '<div><label>Lewa (mm)</label><input type="number" id="trimLeftInput" min="0" step="0.5" placeholder="0" class="form-control compact-inline-input"></div>' +
          '<div><label>Prawa (mm)</label><input type="number" id="trimRightInput" min="0" step="0.5" placeholder="0" class="form-control compact-inline-input"></div>' +
          '<div><label>Góra (mm)</label><input type="number" id="trimTopInput" min="0" step="0.5" placeholder="0" class="form-control compact-inline-input"></div>' +
          '<div><label>Dół (mm)</label><input type="number" id="trimBottomInput" min="0" step="0.5" placeholder="0" class="form-control compact-inline-input"></div>' +
        '</div>' +
        '<small style="color:var(--muted);display:block;margin-top:4px">Największa wartość synchronizuje się z głównym marginesem płyty podczas cięcia 2-etapowego.</small>';
      extraRow.parentNode.insertBefore(trimPanel, extraRow.nextSibling);

      var edgeNotice = document.createElement('div');
      edgeNotice.id = 'edgeCompNotice';
      edgeNotice.className = 'pro-edge-notice';
      edgeNotice.style.display = 'none';
      trimPanel.parentNode.insertBefore(edgeNotice, trimPanel.nextSibling);

      document.getElementById('optimizationTargetSelect').addEventListener('change', function (e) {
        if (window.CutlistProBridge) window.CutlistProBridge.setOptimizationTarget(e.target.value);
        scheduleAutosave();
      });
      document.getElementById('edgeThicknessSelect').addEventListener('change', function (e) {
        window.__edgeThicknessMm = Math.max(0, Number(e.target.value) || 0);
        updateEdgeCompNotice();
        scheduleAutosave();
      });
      document.getElementById('proTrimToggleBtn').addEventListener('click', function () {
        trimPanel.style.display = trimPanel.style.display === 'none' ? 'block' : 'none';
      });
      ['trimLeftInput', 'trimRightInput', 'trimTopInput', 'trimBottomInput'].forEach(function (id) {
        document.getElementById(id).addEventListener('input', function () {
          var l = Number(document.getElementById('trimLeftInput').value) || 0;
          var r = Number(document.getElementById('trimRightInput').value) || 0;
          var t = Number(document.getElementById('trimTopInput').value) || 0;
          var b = Number(document.getElementById('trimBottomInput').value) || 0;
          window.__trimPerEdge = { l: l, r: r, t: t, b: b };
          var maxTrim = Math.max(l, r, t, b);
          var mainTrim = document.getElementById('sheetTrim');
          if (mainTrim && maxTrim > 0) mainTrim.value = String(maxTrim);
          scheduleAutosave();
        });
      });
    }

    // 4. Przyciski CSV (Import / Eksport) w karcie formatek
    var leftActions = document.querySelector('.panel-left-actions');
    if (leftActions && !document.getElementById('proCsvImportBtn')) {
      var impBtn = document.createElement('button');
      impBtn.type = 'button';
      impBtn.id = 'proCsvImportBtn';
      impBtn.className = 'btn btn-outline';
      impBtn.textContent = 'Import CSV';
      impBtn.addEventListener('click', openCsvModal);
      leftActions.appendChild(impBtn);

      var expBtn = document.createElement('button');
      expBtn.type = 'button';
      expBtn.id = 'proCsvExportBtn';
      expBtn.className = 'btn btn-outline';
      expBtn.textContent = 'Eksport CSV';
      expBtn.addEventListener('click', exportCsv);
      leftActions.appendChild(expBtn);
    }

    // 5. Przycisk Etykiety PDF obok PDF/PNG/Drukuj
    var previewActions = document.querySelector('.preview-actions-grid');
    if (previewActions && !document.getElementById('proLabelsPdfBtn')) {
      var lblBtn = document.createElement('button');
      lblBtn.type = 'button';
      lblBtn.id = 'proLabelsPdfBtn';
      lblBtn.className = 'btn btn-outline';
      lblBtn.textContent = 'Etykiety PDF';
      lblBtn.title = 'Drukuj etykiety samoprzylepne A4 z polskimi znakami i kodem kreskowym';
      lblBtn.addEventListener('click', exportLabelsPdf);
      previewActions.appendChild(lblBtn);
    }

    // 6. Kalkulator kosztów w karcie podsumowania (rozwijany, nie zaśmieca widoku!)
    var summaryBody = document.querySelector('.panel-summary-card .card-content');
    if (summaryBody && !document.getElementById('proCostSection')) {
      var costSec = document.createElement('div');
      costSec.id = 'proCostSection';
      costSec.className = 'pro-cost-section';
      costSec.innerHTML =
        '<button type="button" class="pro-cost-toggle" id="proCostToggle">' +
          '<span>Kalkulator kosztów zlecenia</span>' +
          '<span id="proCostTotalValue">0,00 zł</span>' +
        '</button>' +
        '<div class="pro-cost-body" id="proCostBody" style="display:none">' +
          '<div class="pro-cost-grid">' +
            '<label>Płyta (zł)<select id="costSheetMode"><option value="sheet">/ szt.</option><option value="m2">/ m²</option></select><input type="number" id="costSheetPrice" min="0" step="0.01" placeholder="0.00"></label>' +
            '<label>Cięcie (zł)<select id="costCutMode"><option value="cut_m">/ mb</option><option value="sheet">/ płyta</option></select><input type="number" id="costCutPrice" min="0" step="0.01" placeholder="0.00"></label>' +
            '<label>Okleina (zł/mb)<input type="number" id="costEdgePrice" min="0" step="0.01" placeholder="0.00"></label>' +
            '<label>Narzut / marża (%)<input type="number" id="costMarginPct" min="0" step="1" placeholder="0"></label>' +
          '</div>' +
          '<div id="proCostBreakdown" class="pro-cost-breakdown"></div>' +
        '</div>';
      summaryBody.appendChild(costSec);

      document.getElementById('proCostToggle').addEventListener('click', function () {
        var b = document.getElementById('proCostBody');
        b.style.display = b.style.display === 'none' ? 'block' : 'none';
        updateCostCalculation();
      });
      ['costSheetMode', 'costSheetPrice', 'costCutMode', 'costCutPrice', 'costEdgePrice', 'costMarginPct'].forEach(function (id) {
        document.getElementById(id).addEventListener('input', function () {
          updateCostCalculation();
          scheduleAutosave();
        });
        document.getElementById(id).addEventListener('change', function () {
          updateCostCalculation();
          scheduleAutosave();
        });
      });
    }

    // 7. Modale w stylu istniejącego billing-modal-overlay
    if (!document.getElementById('proProjectsModal')) {
      var modalsWrap = document.createElement('div');
      modalsWrap.innerHTML =
        // Modal projektów
        '<div class="billing-modal-overlay" id="proProjectsModal" style="display:none;">' +
          '<div class="billing-modal-box billing-modal-box-wide">' +
            '<button type="button" class="billing-modal-close" id="proProjectsClose">&times;</button>' +
            '<h2>Projekty</h2>' +
            '<p class="billing-modal-hint">Projekty zapisują się lokalnie w przeglądarce, a po zalogowaniu kontem Google są automatycznie synchronizowane z dedykowaną bazą Firebase. Możesz je również pobrać lub wczytać jako plik JSON.</p>' +
            '<div class="pro-project-toolbar">' +
              '<input type="text" id="proProjectNameInput" class="billing-input" placeholder="Nazwa bieżącego projektu…">' +
              '<button type="button" class="btn btn-primary" id="proProjectSaveBtn">Zapisz</button>' +
              '<button type="button" class="btn btn-outline" id="proProjectNewBtn">Nowy</button>' +
              '<button type="button" class="btn btn-outline" id="proProjectExportBtn">Eksport JSON</button>' +
              '<label class="btn btn-outline" style="margin:0;cursor:pointer">Import JSON<input type="file" id="proProjectImportInput" accept=".json,application/json" style="display:none"></label>' +
            '</div>' +
            '<div id="proProjectsList" class="pro-projects-list"></div>' +
          '</div>' +
        '</div>' +
        // Modal CSV
        '<div class="billing-modal-overlay" id="proCsvModal" style="display:none;">' +
          '<div class="billing-modal-box billing-modal-box-wide">' +
            '<button type="button" class="billing-modal-close" id="proCsvClose">&times;</button>' +
            '<h2>Import formatek z CSV / Excela</h2>' +
            '<p class="billing-modal-hint">Wklej wiersze prosto z Excela albo wybierz plik <code>.csv</code>. Kolejność kolumn (nagłówek opcjonalny): <b>Długość; Szerokość; Ilość; Nazwa; Okleina (L/P/G/D); Usłojenie (poz/pion)</b>.</p>' +
            '<div class="pro-csv-actions">' +
              '<label class="btn btn-outline btn-sm" style="margin:0;cursor:pointer">Wybierz plik CSV<input type="file" id="proCsvFileInput" accept=".csv,.txt,text/csv" style="display:none"></label>' +
              '<button type="button" class="btn btn-outline btn-sm" id="proCsvSampleBtn">Wstaw przykład</button>' +
              '<label class="pro-csv-replace"><input type="checkbox" id="proCsvReplaceCheck"> Zastąp obecne formatki</label>' +
            '</div>' +
            '<textarea id="proCsvTextarea" class="pro-csv-textarea" rows="6" placeholder="720;560;4;Bok korpusu;L;pion&#10;564;560;2;Wieniec;P;poz&#10;716;396;2;Front;LPGB;pion"></textarea>' +
            '<div id="proCsvPreview" class="pro-csv-preview"></div>' +
            '<div class="pro-csv-footer">' +
              '<button type="button" class="btn btn-outline" id="proCsvCancelBtn">Anuluj</button>' +
              '<button type="button" class="btn btn-primary" id="proCsvConfirmBtn">Importuj formatki</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        // Modal materiału
        '<div class="billing-modal-overlay" id="proMaterialModal" style="display:none;">' +
          '<div class="billing-modal-box">' +
            '<button type="button" class="billing-modal-close" id="proMaterialClose">&times;</button>' +
            '<h2 id="proMaterialModalTitle">Nowy materiał</h2>' +
            '<div class="billing-auth-form">' +
              '<input type="text" id="proMaterialNameInput" class="billing-input" placeholder="Np. HDF 3 mm biały lub Dąb artisan 18 mm">' +
              '<input type="number" id="proMaterialThickInput" class="billing-input" min="1" step="0.5" value="18" placeholder="Grubość (mm)">' +
              '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px">' +
                '<button type="button" class="btn btn-outline" id="proMaterialDeleteBtn" style="display:none;margin-right:auto;color:#dc2626;border-color:#fecaca">Usuń materiał</button>' +
                '<button type="button" class="btn btn-outline" id="proMaterialCancelBtn">Anuluj</button>' +
                '<button type="button" class="btn btn-primary" id="proMaterialSaveBtn">Zapisz</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>';
      document.body.appendChild(modalsWrap);
      bindModalEvents();
    }
  }

  function bindModalEvents() {
    var projModal = document.getElementById('proProjectsModal');
    document.getElementById('proProjectsClose').addEventListener('click', function () { projModal.style.display = 'none'; });
    projModal.addEventListener('mousedown', function (e) { if (e.target === projModal) projModal.style.display = 'none'; });

    document.getElementById('proProjectSaveBtn').addEventListener('click', function () {
      var name = document.getElementById('proProjectNameInput').value.trim();
      if (name) currentProject.name = name;
      persistCurrentProject(false);
      renderProjectsList();
    });
    document.getElementById('proProjectNewBtn').addEventListener('click', function () {
      persistCurrentProject(true);
      currentProject = createNewProjectObj('Projekt ' + (loadProjectsList().length + 1));
      applyMaterialToEngine(currentProject.materials[0]);
      document.getElementById('proProjectNameInput').value = currentProject.name;
      persistCurrentProject(false);
      renderProjectsList();
    });
    document.getElementById('proProjectExportBtn').addEventListener('click', function () {
      persistCurrentProject(true);
      downloadTextFile(
        JSON.stringify(currentProject, null, 2),
        slugify(currentProject.name) + '.json',
        'application/json;charset=utf-8'
      );
      showProToast('Pobrano plik projektu JSON');
    });
    document.getElementById('proProjectImportInput').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var parsed = JSON.parse(String(reader.result || ''));
          if (!parsed || !Array.isArray(parsed.materials) || !parsed.materials.length) {
            throw new Error('Nieprawidłowy plik projektu.');
          }
          parsed.id = uid('proj');
          parsed.updatedAt = new Date().toISOString();
          currentProject = parsed;
          var targetMat = parsed.materials.find(function (m) { return m.id === parsed.activeMaterialId; }) || parsed.materials[0];
          applyMaterialToEngine(targetMat);
          persistCurrentProject(false);
          document.getElementById('proProjectNameInput').value = currentProject.name;
          renderProjectsList();
        } catch (err) {
          alert('Nie udało się wczytać pliku JSON: ' + (err.message || err));
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // CSV modal
    var csvModal = document.getElementById('proCsvModal');
    var csvText = document.getElementById('proCsvTextarea');
    var closeCsv = function () { csvModal.style.display = 'none'; };
    document.getElementById('proCsvClose').addEventListener('click', closeCsv);
    document.getElementById('proCsvCancelBtn').addEventListener('click', closeCsv);
    csvModal.addEventListener('mousedown', function (e) { if (e.target === csvModal) closeCsv(); });

    csvText.addEventListener('input', updateCsvPreview);
    document.getElementById('proCsvFileInput').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        csvText.value = String(reader.result || '');
        updateCsvPreview();
      };
      reader.readAsText(file, 'utf-8');
      e.target.value = '';
    });
    document.getElementById('proCsvSampleBtn').addEventListener('click', function () {
      csvText.value = 'Długość;Szerokość;Ilość;Nazwa;Okleina;Usłojenie\n720;560;4;Bok szafki;L;pion\n564;560;2;Wieniec;P;poz\n716;396;2;Front;LPGB;pion\n520;380;4;Półka;P;poz';
      updateCsvPreview();
    });
    document.getElementById('proCsvConfirmBtn').addEventListener('click', function () {
      updateCsvPreview();
      if (!lastCsvPreviewRows.length) {
        alert('Brak poprawnych wierszy do importu.');
        return;
      }
      var replace = document.getElementById('proCsvReplaceCheck').checked;
      var added = window.CutlistProBridge.addImportedItems(lastCsvPreviewRows, replace);
      closeCsv();
      scheduleAutosave();
      showProToast('Zaimportowano ' + added + ' szt. formatek');
    });

    // Material modal
    var matModal = document.getElementById('proMaterialModal');
    var closeMat = function () { matModal.style.display = 'none'; };
    document.getElementById('proMaterialClose').addEventListener('click', closeMat);
    document.getElementById('proMaterialCancelBtn').addEventListener('click', closeMat);
    matModal.addEventListener('mousedown', function (e) { if (e.target === matModal) closeMat(); });

    document.getElementById('proMaterialSaveBtn').addEventListener('click', function () {
      var mode = matModal.dataset.mode;
      var name = document.getElementById('proMaterialNameInput').value.trim();
      var thick = Math.max(1, Number(document.getElementById('proMaterialThickInput').value) || 18);
      if (!name) { alert('Podaj nazwę materiału.'); return; }
      if (mode === 'edit') {
        var mat = getActiveMaterial();
        if (mat) { mat.name = name; mat.thicknessMm = thick; }
        renderMaterialTabs();
      } else {
        captureActiveMaterialState();
        var newMat = emptyMaterial(name, thick);
        currentProject.materials.push(newMat);
        applyMaterialToEngine(newMat);
      }
      persistCurrentProject(true);
      closeMat();
    });
    document.getElementById('proMaterialDeleteBtn').addEventListener('click', function () {
      if (currentProject.materials.length <= 1) return;
      currentProject.materials = currentProject.materials.filter(function (m) { return m.id !== activeMaterialId; });
      applyMaterialToEngine(currentProject.materials[0]);
      persistCurrentProject(true);
      closeMat();
    });
  }

  function openProjectsModal() {
    persistCurrentProject(true);
    document.getElementById('proProjectNameInput').value = currentProject.name;
    renderProjectsList();
    document.getElementById('proProjectsModal').style.display = 'flex';
  }

  function renderProjectsList() {
    var box = document.getElementById('proProjectsList');
    if (!box) return;
    var list = loadProjectsList().sort(function (a, b) {
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
    if (!list.length) {
      box.innerHTML = '<div class="billing-modal-message">Brak zapisanych projektów.</div>';
      return;
    }
    box.innerHTML = list.map(function (p) {
      var matCount = Array.isArray(p.materials) ? p.materials.length : 1;
      var qtyCount = (p.materials || []).reduce(function (s, m) {
        return s + ((m.state && m.state.itemGroups) || []).reduce(function (gs, g) { return gs + Math.max(1, Number(g.qty) || 1); }, 0);
      }, 0);
      var isCurrent = currentProject && p.id === currentProject.id;
      var dateStr = p.updatedAt ? new Date(p.updatedAt).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
      var syncTag = p.source === 'cloud' ? ' • w chmurze' : '';
      return '<div class="pro-project-row' + (isCurrent ? ' is-current' : '') + '">' +
        '<div class="pro-project-meta">' +
          '<strong>' + escapeHtml(p.name) + (isCurrent ? ' <span class="pro-badge-active">aktywny</span>' : '') + '</strong>' +
          '<span>' + matCount + ' mat. • ' + qtyCount + ' szt. • ' + escapeHtml(dateStr) + syncTag + '</span>' +
        '</div>' +
        '<div class="pro-project-btns">' +
          '<button type="button" class="btn btn-outline btn-sm" data-open-proj="' + escapeHtml(p.id) + '">Otwórz</button>' +
          '<button type="button" class="btn btn-outline btn-sm" data-dup-proj="' + escapeHtml(p.id) + '">Kopiuj</button>' +
          '<button type="button" class="btn btn-outline btn-sm" data-del-proj="' + escapeHtml(p.id) + '" style="color:#dc2626">Usuń</button>' +
        '</div>' +
      '</div>';
    }).join('');

    box.querySelectorAll('[data-open-proj]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-open-proj');
        var found = loadProjectsList().find(function (p) { return p.id === id; });
        if (!found) return;
        currentProject = found;
        var mat = found.materials.find(function (m) { return m.id === found.activeMaterialId; }) || found.materials[0];
        applyMaterialToEngine(mat);
        document.getElementById('proProjectNameInput').value = currentProject.name;
        document.getElementById('proProjectsModal').style.display = 'none';
        showProToast('Wczytano projekt: ' + currentProject.name);
      });
    });
    box.querySelectorAll('[data-dup-proj]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-dup-proj');
        var listNow = loadProjectsList();
        var found = listNow.find(function (p) { return p.id === id; });
        if (!found) return;
        var copy = JSON.parse(JSON.stringify(found));
        copy.id = uid('proj');
        copy.name = found.name + ' (kopia)';
        copy.updatedAt = new Date().toISOString();
        listNow.unshift(copy);
        saveProjectsList(listNow);
        renderProjectsList();
      });
    });
    box.querySelectorAll('[data-del-proj]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-del-proj');
        var listNow = loadProjectsList().filter(function (p) { return p.id !== id; });
        saveProjectsList(listNow);
        if (isCloudSignedIn()) {
          window.CutlistFirebase.deleteProject(id).catch(function (err) {
            console.warn('[pro] Nie udało się usunąć projektu z chmury:', err);
          });
        }
        if (currentProject && currentProject.id === id) {
          currentProject = listNow[0] || createNewProjectObj('Nowy projekt');
          applyMaterialToEngine(currentProject.materials[0]);
        }
        renderProjectsList();
      });
    });
  }

  function openCsvModal() {
    document.getElementById('proCsvModal').style.display = 'flex';
    updateCsvPreview();
  }

  function updateCsvPreview() {
    var txt = document.getElementById('proCsvTextarea').value;
    lastCsvPreviewRows = parseCsvText(txt);
    var box = document.getElementById('proCsvPreview');
    if (!lastCsvPreviewRows.length) {
      box.innerHTML = '<div style="font-size:12px;color:var(--muted)">Brak rozpoznanych formatek.</div>';
      return;
    }
    var totalQty = lastCsvPreviewRows.reduce(function (s, r) { return s + r.qty; }, 0);
    box.innerHTML = '<div style="font-size:12px;margin-bottom:6px">Rozpoznano <b>' + lastCsvPreviewRows.length + '</b> pozycji (<b>' + totalQty + ' szt.</b>):</div>' +
      '<div class="pro-csv-table-wrap"><table class="pro-csv-table"><thead><tr><th>Nazwa</th><th>Wymiar (mm)</th><th>Ilość</th><th>Okleina</th><th>Usłojenie</th></tr></thead><tbody>' +
      lastCsvPreviewRows.slice(0, 12).map(function (r) {
        var e = [r.edges.l ? 'L' : '', r.edges.r ? 'P' : '', r.edges.t ? 'G' : '', r.edges.b ? 'D' : ''].join('') || '-';
        return '<tr><td>' + escapeHtml(r.name || '—') + '</td><td>' + r.w + ' × ' + r.h + '</td><td>' + r.qty + '</td><td>' + e + '</td><td>' + (r.grain === 'horizontal' ? 'poz.' : r.grain === 'vertical' ? 'pion.' : 'dow.') + '</td></tr>';
      }).join('') +
      (lastCsvPreviewRows.length > 12 ? '<tr><td colspan="5" style="color:var(--muted)">… oraz ' + (lastCsvPreviewRows.length - 12) + ' kolejnych pozycji</td></tr>' : '') +
      '</tbody></table></div>';
  }

  function openMaterialModal(mode) {
    var modal = document.getElementById('proMaterialModal');
    modal.dataset.mode = mode;
    var title = document.getElementById('proMaterialModalTitle');
    var nameInput = document.getElementById('proMaterialNameInput');
    var thickInput = document.getElementById('proMaterialThickInput');
    var delBtn = document.getElementById('proMaterialDeleteBtn');
    if (mode === 'edit') {
      var mat = getActiveMaterial();
      title.textContent = 'Edytuj materiał';
      nameInput.value = mat ? mat.name : '';
      thickInput.value = mat ? (mat.thicknessMm || 18) : 18;
      delBtn.style.display = currentProject.materials.length > 1 ? 'inline-flex' : 'none';
    } else {
      title.textContent = 'Dodaj materiał';
      nameInput.value = '';
      thickInput.value = '18';
      delBtn.style.display = 'none';
    }
    modal.style.display = 'flex';
    nameInput.focus();
  }

  function initProFeatures() {
    injectModalsAndControls();

    // Wczytaj ostatni projekt albo utwórz pierwszy
    var list = loadProjectsList();
    var lastId = null;
    try { lastId = localStorage.getItem(LS_CURRENT_PROJECT_ID); } catch (_) {}
    currentProject = (lastId && list.find(function (p) { return p.id === lastId; })) || list[0] || createNewProjectObj('Mój pierwszy projekt');
    activeMaterialId = currentProject.activeMaterialId || (currentProject.materials[0] && currentProject.materials[0].id);

    renderMaterialTabs();
    renderCostInputsFromMaterial();
    updateProjectIndicator();

    // Jeśli projekt ma zapisane dane, przywróć je po gotowości silnika
    var activeMat = getActiveMaterial();
    if (activeMat && activeMat.state && ((activeMat.state.itemGroups && activeMat.state.itemGroups.length > 0) || (activeMat.state.availableSheets && activeMat.state.availableSheets.length > 0))) {
      applyMaterialToEngine(activeMat);
    }

    window.addEventListener('cutlist:updated', function () {
      renderMaterialTabs();
      updateCostCalculation();
      updateEdgeCompNotice();
      scheduleAutosave();
    });

    function bindFirebaseProjects() {
      if (!window.CutlistFirebase || typeof window.CutlistFirebase.onAuthChange !== 'function') return;
      if (bindFirebaseProjects._bound) return;
      bindFirebaseProjects._bound = true;
      window.CutlistFirebase.onAuthChange(function (fbUser) {
        if (fbUser && fbUser.emailVerified && fbUser.uid !== cloudSyncedUid) {
          cloudSyncedUid = fbUser.uid;
          loadCloudProjectsAndMerge();
        } else if (!fbUser) {
          cloudSyncedUid = null;
        }
      });
    }
    bindFirebaseProjects();
    window.addEventListener('cutlist:firebase-ready', bindFirebaseProjects);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initProFeatures);
  else initProFeatures();
})();
