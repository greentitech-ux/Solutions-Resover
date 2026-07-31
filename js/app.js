(function () {
  "use strict";

  /* ---------------------------------------------------------------------
   * IndexedDB storage
   * ------------------------------------------------------------------- */
  const DB_NAME = "secretario-pessoal";
  const DB_VERSION = 1;
  const STORE = "items";
  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function dbGetAll() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbPut(item) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function dbDelete(id) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /* ---------------------------------------------------------------------
   * Classification heuristics (tema + criticidade sugeridos)
   * ------------------------------------------------------------------- */
  const THEME_KEYWORDS = {
    "Trabalho": ["reuniao", "reunião", "projeto", "cliente", "relatorio", "relatório", "prazo", "email", "e-mail", "chefe", "equipe", "apresentacao", "apresentação", "tarefa", "empresa"],
    "Financeiro": ["pagar", "pagamento", "boleto", "fatura", "conta", "imposto", "banco", "cartao", "cartão", "divida", "dívida", "investimento", "salario", "salário", "financiamento", "orcamento", "orçamento"],
    "Saúde": ["medico", "médico", "consulta", "exame", "remedio", "remédio", "academia", "dentista", "saude", "saúde", "farmacia", "farmácia", "terapia"],
    "Estudos": ["estudar", "prova", "curso", "aula", "faculdade", "livro", "certificado", "trabalho academico", "pesquisa"],
    "Casa": ["casa", "aluguel", "conserto", "limpeza", "mercado", "compras", "manutencao", "manutenção", "condominio", "condomínio"],
    "Pessoal": ["familia", "família", "amigo", "viagem", "lazer", "aniversario", "aniversário", "presente"]
  };

  const HIGH_WORDS = ["urgente", "hoje", "agora", "importante", "critico", "crítico", "imediato", "emergencia", "emergência", "asap", "prazo final"];
  const LOW_WORDS = ["quando der", "sem pressa", "algum dia", "ideia", "talvez", "futuramente"];

  function normalize(str) {
    return (str || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }

  function suggestTheme(text) {
    const norm = normalize(text);
    if (!norm.trim()) return null;
    let best = null;
    let bestScore = 0;
    for (const [theme, words] of Object.entries(THEME_KEYWORDS)) {
      let score = 0;
      for (const w of words) {
        if (norm.includes(normalize(w))) score++;
      }
      if (score > bestScore) {
        bestScore = score;
        best = theme;
      }
    }
    return bestScore > 0 ? best : "Outros";
  }

  function suggestCriticality(text, dueDate) {
    const norm = normalize(text);
    for (const w of HIGH_WORDS) {
      if (norm.includes(normalize(w))) return "alta";
    }
    for (const w of LOW_WORDS) {
      if (norm.includes(normalize(w))) return "baixa";
    }
    if (dueDate) {
      const days = daysUntil(dueDate);
      if (days !== null) {
        if (days <= 1) return "alta";
        if (days <= 5) return "media";
      }
    }
    return "media";
  }

  /* ---------------------------------------------------------------------
   * Helpers de data
   * ------------------------------------------------------------------- */
  function todayISO() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.toISOString().slice(0, 10);
  }

  function daysUntil(isoDate) {
    if (!isoDate) return null;
    const today = new Date(todayISO() + "T00:00:00");
    const due = new Date(isoDate + "T00:00:00");
    return Math.round((due - today) / 86400000);
  }

  function formatDate(isoDate) {
    if (!isoDate) return "";
    const [y, m, d] = isoDate.split("-");
    return `${d}/${m}/${y}`;
  }

  const STATUS_LABELS = {
    a_fazer: "A Fazer",
    em_andamento: "Em Andamento",
    pendente: "Pendente",
    atrasado: "Atrasado",
    feito: "Feito"
  };

  const CRIT_LABELS = { alta: "🔴 Alta", media: "🟡 Média", baixa: "🟢 Baixa" };

  /* ---------------------------------------------------------------------
   * Estado em memória
   * ------------------------------------------------------------------- */
  let items = [];
  let pendingImageDataUrl = null; // dataURL string enquanto o form está aberto

  function uid() {
    return "item-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  /** Marca como atrasado automaticamente quando o prazo já passou e o item não está feito. */
  function applyAutoOverdue(list) {
    const today = todayISO();
    let changed = false;
    for (const it of list) {
      if (it.dueDate && it.dueDate < today && it.status !== "feito" && it.status !== "atrasado") {
        it.status = "atrasado";
        it.updatedAt = Date.now();
        dbPut(it);
        changed = true;
      }
    }
    return changed;
  }

  /* ---------------------------------------------------------------------
   * DOM refs
   * ------------------------------------------------------------------- */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const formItem = $("#form-item");
  const inputText = $("#input-text");
  const inputImage = $("#input-image");
  const imagePreviewWrap = $("#image-preview-wrap");
  const imagePreview = $("#image-preview");
  const btnRemoveImage = $("#btn-remove-image");
  const suggestionBox = $("#suggestion-box");
  const inputTheme = $("#input-theme");
  const inputCriticality = $("#input-criticality");
  const inputStatus = $("#input-status");
  const inputDueDate = $("#input-duedate");
  const inputReminder = $("#input-reminder");
  const themeList = $("#theme-list");

  const board = $("#board");
  const agendaEl = $("#agenda");
  const metricsEl = $("#metrics");

  const filterSearch = $("#filter-search");
  const filterTheme = $("#filter-theme");
  const filterCriticality = $("#filter-criticality");
  const filterStatus = $("#filter-status");

  const lightbox = $("#lightbox");
  const lightboxImg = $("#lightbox-img");

  /* ---------------------------------------------------------------------
   * Tabs
   * ------------------------------------------------------------------- */
  $$(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      $$(".tab-btn").forEach((b) => b.classList.remove("active"));
      $$(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      $("#tab-" + btn.dataset.tab).classList.add("active");
      if (btn.dataset.tab === "agenda") renderAgenda();
      if (btn.dataset.tab === "metricas") renderMetrics();
      if (btn.dataset.tab === "quadro") renderBoard();
    });
  });

  /* ---------------------------------------------------------------------
   * Captura: imagem (upload ou colar)
   * ------------------------------------------------------------------- */
  function setPendingImage(dataUrl) {
    pendingImageDataUrl = dataUrl;
    imagePreview.src = dataUrl;
    imagePreviewWrap.classList.remove("hidden");
  }

  function clearPendingImage() {
    pendingImageDataUrl = null;
    imagePreview.src = "";
    imagePreviewWrap.classList.add("hidden");
    inputImage.value = "";
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  inputImage.addEventListener("change", async () => {
    const file = inputImage.files[0];
    if (file) setPendingImage(await readFileAsDataUrl(file));
  });

  btnRemoveImage.addEventListener("click", clearPendingImage);

  document.addEventListener("paste", async (e) => {
    if (!document.getElementById("tab-captura").classList.contains("active")) return;
    const files = Array.from(e.clipboardData?.items || [])
      .filter((it) => it.type.startsWith("image/"))
      .map((it) => it.getAsFile());
    if (files.length) {
      setPendingImage(await readFileAsDataUrl(files[0]));
    }
  });

  /* ---------------------------------------------------------------------
   * Sugestão automática de tema/criticidade ao digitar
   * ------------------------------------------------------------------- */
  let suggestedTheme = null;

  inputText.addEventListener("input", () => {
    const text = inputText.value;
    suggestedTheme = suggestTheme(text);
    const suggestedCrit = suggestCriticality(text, inputDueDate.value);
    if (suggestedTheme && !inputTheme.value) {
      suggestionBox.textContent = `Sugestão: tema "${suggestedTheme}", criticidade ${CRIT_LABELS[suggestedCrit]}. Clique para aplicar.`;
      suggestionBox.classList.remove("hidden");
      suggestionBox.onclick = () => {
        inputTheme.value = suggestedTheme;
        inputCriticality.value = suggestedCrit;
        suggestionBox.classList.add("hidden");
      };
    } else {
      suggestionBox.classList.add("hidden");
    }
  });

  /* ---------------------------------------------------------------------
   * Salvar item
   * ------------------------------------------------------------------- */
  formItem.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = inputText.value.trim();
    if (!text && !pendingImageDataUrl) return;

    const theme = inputTheme.value.trim() || suggestedTheme || "Outros";

    const item = {
      id: uid(),
      text,
      image: pendingImageDataUrl,
      theme,
      criticality: inputCriticality.value,
      status: inputStatus.value,
      dueDate: inputDueDate.value || null,
      reminder: inputReminder.checked,
      reminderFired: false,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    await dbPut(item);
    items.push(item);

    formItem.reset();
    inputCriticality.value = "media";
    inputStatus.value = "a_fazer";
    clearPendingImage();
    suggestionBox.classList.add("hidden");
    suggestedTheme = null;

    refreshThemeOptions();
    renderBoard();
    renderAgenda();
    renderMetrics();
  });

  /* ---------------------------------------------------------------------
   * Lista de temas (datalist + filtro)
   * ------------------------------------------------------------------- */
  function refreshThemeOptions() {
    const themes = Array.from(new Set(items.map((i) => i.theme))).sort();
    themeList.innerHTML = themes.map((t) => `<option value="${escapeHtml(t)}"></option>`).join("");
    const current = filterTheme.value;
    filterTheme.innerHTML =
      `<option value="">Todos os temas</option>` +
      themes.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
    filterTheme.value = themes.includes(current) ? current : "";
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  /* ---------------------------------------------------------------------
   * Quadro (board) agrupado por tema
   * ------------------------------------------------------------------- */
  [filterSearch, filterTheme, filterCriticality, filterStatus].forEach((el) =>
    el.addEventListener("input", renderBoard)
  );

  function getFilteredItems() {
    const q = normalize(filterSearch.value);
    return items.filter((it) => {
      if (filterTheme.value && it.theme !== filterTheme.value) return false;
      if (filterCriticality.value && it.criticality !== filterCriticality.value) return false;
      if (filterStatus.value && it.status !== filterStatus.value) return false;
      if (q && !normalize(it.text).includes(q)) return false;
      return true;
    });
  }

  const CRIT_ORDER = { alta: 0, media: 1, baixa: 2 };

  function renderBoard() {
    applyAutoOverdue(items);
    const filtered = getFilteredItems();

    if (!filtered.length) {
      board.innerHTML = `<p class="empty-state">Nada por aqui ainda. Use a Captura Rápida para adicionar sua primeira ideia, pensamento ou obrigação.</p>`;
      return;
    }

    const byTheme = {};
    for (const it of filtered) {
      (byTheme[it.theme] = byTheme[it.theme] || []).push(it);
    }

    const themes = Object.keys(byTheme).sort();
    board.innerHTML = themes
      .map((theme) => {
        const cards = byTheme[theme]
          .slice()
          .sort((a, b) => CRIT_ORDER[a.criticality] - CRIT_ORDER[b.criticality] || b.createdAt - a.createdAt)
          .map(renderCard)
          .join("");
        return `
          <div class="theme-group">
            <h2>${escapeHtml(theme)} <span class="count">${byTheme[theme].length}</span></h2>
            <div class="cards">${cards}</div>
          </div>`;
      })
      .join("");

    bindCardEvents();
  }

  function renderCard(it) {
    const overdue = it.status === "atrasado";
    const dueBadge = it.dueDate
      ? `<span class="badge ${overdue ? "due-overdue" : ""}">📅 ${formatDate(it.dueDate)}</span>`
      : "";
    return `
      <div class="card crit-${it.criticality}" data-id="${it.id}">
        ${it.image ? `<img class="thumb" src="${it.image}" alt="print" />` : ""}
        ${it.text ? `<div class="card-text">${escapeHtml(it.text)}</div>` : ""}
        <div class="card-meta">
          <span class="badge">${CRIT_LABELS[it.criticality]}</span>
          <span class="badge status-${it.status}">${STATUS_LABELS[it.status]}</span>
          ${dueBadge}
          ${it.reminder ? `<span class="badge">🔔</span>` : ""}
        </div>
        <div class="card-actions">
          <select class="status-select" data-id="${it.id}">
            ${Object.entries(STATUS_LABELS)
              .map(([v, l]) => `<option value="${v}" ${it.status === v ? "selected" : ""}>${l}</option>`)
              .join("")}
          </select>
          <button class="icon-btn btn-delete" data-id="${it.id}" title="Excluir">🗑️</button>
        </div>
      </div>`;
  }

  function bindCardEvents() {
    $$(".thumb").forEach((img) => {
      img.addEventListener("click", () => {
        lightboxImg.src = img.src;
        lightbox.classList.remove("hidden");
      });
    });
    $$(".status-select").forEach((sel) => {
      sel.addEventListener("change", async () => {
        const it = items.find((i) => i.id === sel.dataset.id);
        if (!it) return;
        it.status = sel.value;
        it.updatedAt = Date.now();
        await dbPut(it);
        renderBoard();
        renderAgenda();
        renderMetrics();
      });
    });
    $$(".btn-delete").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Excluir este item?")) return;
        await dbDelete(btn.dataset.id);
        items = items.filter((i) => i.id !== btn.dataset.id);
        refreshThemeOptions();
        renderBoard();
        renderAgenda();
        renderMetrics();
      });
    });
  }

  lightbox.addEventListener("click", () => lightbox.classList.add("hidden"));

  /* ---------------------------------------------------------------------
   * Agenda
   * ------------------------------------------------------------------- */
  function renderAgenda() {
    applyAutoOverdue(items);
    const withDate = items.filter((i) => i.dueDate).sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    const groups = { overdue: [], today: [], next7: [], later: [], done: [] };
    for (const it of withDate) {
      if (it.status === "feito") { groups.done.push(it); continue; }
      const d = daysUntil(it.dueDate);
      if (d < 0) groups.overdue.push(it);
      else if (d === 0) groups.today.push(it);
      else if (d <= 7) groups.next7.push(it);
      else groups.later.push(it);
    }

    const sections = [
      ["overdue", "⏰ Atrasados", groups.overdue],
      ["today", "📌 Hoje", groups.today],
      ["next7", "🗓️ Próximos 7 dias", groups.next7],
      ["later", "📆 Mais adiante", groups.later],
      ["done", "✅ Concluídos", groups.done]
    ];

    const html = sections
      .filter(([, , list]) => list.length)
      .map(([key, title, list]) => `
        <div class="agenda-group ${key === "overdue" ? "overdue" : ""}">
          <h2>${title} (${list.length})</h2>
          ${list.map(renderAgendaItem).join("")}
        </div>`)
      .join("");

    agendaEl.innerHTML = html || `<p class="empty-state">Nenhum item com data de prazo cadastrado ainda.</p>`;

    $$(".agenda-mark-done").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const it = items.find((i) => i.id === btn.dataset.id);
        if (!it) return;
        it.status = "feito";
        it.updatedAt = Date.now();
        await dbPut(it);
        renderAgenda();
        renderBoard();
        renderMetrics();
      });
    });
  }

  function renderAgendaItem(it) {
    return `
      <div class="agenda-item">
        <span class="date">${formatDate(it.dueDate)}</span>
        <span class="text">${escapeHtml(it.text || "(sem texto)")} <span class="badge">${escapeHtml(it.theme)}</span> <span class="badge">${CRIT_LABELS[it.criticality]}</span></span>
        ${it.status !== "feito" ? `<button class="icon-btn agenda-mark-done" data-id="${it.id}" title="Marcar como feito">✅</button>` : ""}
      </div>`;
  }

  /* ---------------------------------------------------------------------
   * Métricas
   * ------------------------------------------------------------------- */
  function renderMetrics() {
    applyAutoOverdue(items);

    const total = items.length;
    const byStatus = {};
    Object.keys(STATUS_LABELS).forEach((s) => (byStatus[s] = 0));
    items.forEach((i) => byStatus[i.status]++);

    const byTheme = {};
    items.forEach((i) => (byTheme[i.theme] = (byTheme[i.theme] || 0) + 1));

    const byCrit = { alta: 0, media: 0, baixa: 0 };
    items.forEach((i) => byCrit[i.criticality]++);

    const tiles = [
      ["Total", total],
      ["A Fazer", byStatus.a_fazer],
      ["Em Andamento", byStatus.em_andamento],
      ["Pendente", byStatus.pendente],
      ["Atrasado", byStatus.atrasado],
      ["Feito", byStatus.feito]
    ]
      .map(([label, num]) => `<div class="stat-tile"><div class="num">${num}</div><div class="label">${label}</div></div>`)
      .join("");

    const maxTheme = Math.max(1, ...Object.values(byTheme));
    const themeBars = Object.entries(byTheme)
      .sort((a, b) => b[1] - a[1])
      .map(
        ([theme, count]) => `
        <div class="bar-row">
          <span class="bar-label">${escapeHtml(theme)}</span>
          <span class="bar-track"><span class="bar-fill" style="width:${(count / maxTheme) * 100}%"></span></span>
          <span class="bar-value">${count}</span>
        </div>`
      )
      .join("");

    const maxCrit = Math.max(1, ...Object.values(byCrit));
    const critColors = { alta: "var(--alta)", media: "var(--media)", baixa: "var(--baixa)" };
    const critBars = Object.entries(byCrit)
      .map(
        ([crit, count]) => `
        <div class="bar-row">
          <span class="bar-label">${CRIT_LABELS[crit]}</span>
          <span class="bar-track"><span class="bar-fill" style="width:${(count / maxCrit) * 100}%; background:${critColors[crit]}"></span></span>
          <span class="bar-value">${count}</span>
        </div>`
      )
      .join("");

    metricsEl.innerHTML = `
      <div class="stat-tiles">${tiles}</div>
      <div>
        <h3 class="panel-title">Por tema</h3>
        <div class="bar-chart">${themeBars || '<p class="empty-state">Sem dados.</p>'}</div>
      </div>
      <div>
        <h3 class="panel-title">Por criticidade</h3>
        <div class="bar-chart">${critBars}</div>
      </div>
    `;
  }

  /* ---------------------------------------------------------------------
   * Lembretes (Notification API)
   * ------------------------------------------------------------------- */
  const btnNotify = $("#btn-notify");

  btnNotify.addEventListener("click", async () => {
    if (!("Notification" in window)) {
      alert("Este navegador não suporta notificações.");
      return;
    }
    const perm = await Notification.requestPermission();
    btnNotify.textContent = perm === "granted" ? "🔔 Lembretes ativos" : "🔕 Lembretes bloqueados";
  });

  function checkReminders() {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const today = todayISO();
    for (const it of items) {
      if (!it.reminder || it.reminderFired || it.status === "feito") continue;
      if (!it.dueDate) continue;
      const d = daysUntil(it.dueDate);
      if (d <= 0) {
        new Notification("Lembrete: " + (it.text ? it.text.slice(0, 60) : it.theme), {
          body: d < 0 ? "Este item está atrasado." : "Prazo é hoje.",
        });
        it.reminderFired = true;
        dbPut(it);
      }
    }
  }

  setInterval(checkReminders, 60 * 1000);

  /* ---------------------------------------------------------------------
   * Exportar / Importar backup
   * ------------------------------------------------------------------- */
  $("#btn-export").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(items, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `secretario-backup-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  $("#input-import").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = JSON.parse(text);
      if (!Array.isArray(imported)) throw new Error("Formato inválido");
      for (const it of imported) {
        if (!it.id) it.id = uid();
        await dbPut(it);
      }
      items = await dbGetAll();
      refreshThemeOptions();
      renderBoard();
      renderAgenda();
      renderMetrics();
      alert(`Importados ${imported.length} itens.`);
    } catch (err) {
      alert("Falha ao importar: " + err.message);
    }
    e.target.value = "";
  });

  /* ---------------------------------------------------------------------
   * Inicialização
   * ------------------------------------------------------------------- */
  async function init() {
    items = await dbGetAll();
    applyAutoOverdue(items);
    refreshThemeOptions();
    renderBoard();
    renderAgenda();
    renderMetrics();
    checkReminders();
  }

  init();
})();
