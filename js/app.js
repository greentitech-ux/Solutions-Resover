/* ---------------------------------------------------------------------
 * SDK do Firebase, carregado dinamicamente (para poder mostrar um erro
 * amigável em vez de tela em branco caso o CDN não carregue).
 * ------------------------------------------------------------------- */
let initializeApp, getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot, writeBatch, enableIndexedDbPersistence;

async function loadFirebaseSdk() {
  const [appMod, firestoreMod] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/10.13.0/firebase-app.js"),
    import("https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js")
  ]);
  initializeApp = appMod.initializeApp;
  ({ getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot, writeBatch, enableIndexedDbPersistence } = firestoreMod);
}

/* ---------------------------------------------------------------------
 * Configuração (Firebase + código do espaço), persistida por aparelho
 * ------------------------------------------------------------------- */
const LS_CONFIG_KEY = "secretario:firebaseConfig";
const LS_CODE_KEY = "secretario:spaceCode";

function loadStoredConnection() {
  try {
    const raw = localStorage.getItem(LS_CONFIG_KEY);
    const code = localStorage.getItem(LS_CODE_KEY);
    if (!raw || !code) return null;
    return { config: JSON.parse(raw), code };
  } catch {
    return null;
  }
}

function saveStoredConnection(config, code) {
  localStorage.setItem(LS_CONFIG_KEY, JSON.stringify(config));
  localStorage.setItem(LS_CODE_KEY, code);
}

/** Aceita tanto JSON estrito quanto o snippet JS que o console do Firebase costuma gerar
 * (ex: "const firebaseConfig = { apiKey: '...', ... };"). Config é do próprio usuário, não é
 * conteúdo remoto/não confiável. */
function parseFirebaseConfigInput(raw) {
  let text = raw.trim();
  text = text.replace(/^\s*(export\s+default\s+|const\s+\w+\s*=\s*|var\s+\w+\s*=\s*|let\s+\w+\s*=\s*)/, "");
  text = text.replace(/;\s*$/, "");
  try {
    return JSON.parse(text);
  } catch {
    return Function('"use strict"; return (' + text + ")")();
  }
}

function generateSpaceCode() {
  return "espaco-" + Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 6);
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

const WEEKDAY_NAMES = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
const RECURRENCE_LABELS = { semanal: "Semanal", quinzenal: "Quinzenal", mensal: "Mensal" };

function isoFromDate(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

/** Gera as próximas datas de ocorrência de uma reunião recorrente dentro da janela informada. */
function computeOccurrences(rec, windowDays = 60) {
  const results = [];
  const start = new Date(todayISO() + "T00:00:00");
  const end = new Date(start.getTime() + windowDays * 86400000);

  if (rec.type === "mensal") {
    let cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    while (cursor <= end) {
      const y = cursor.getFullYear();
      const m = cursor.getMonth();
      const lastDay = new Date(y, m + 1, 0).getDate();
      const day = Math.min(Number(rec.dayOfMonth) || 1, lastDay);
      const occ = new Date(y, m, day);
      if (occ >= start && occ <= end) results.push(isoFromDate(occ));
      cursor = new Date(y, m + 1, 1);
    }
    return results;
  }

  // semanal / quinzenal: avança dia a dia até achar o dia da semana certo
  let cursorDate = new Date(start);
  while (cursorDate.getDay() !== Number(rec.weekday)) {
    cursorDate = new Date(cursorDate.getTime() + 86400000);
  }

  if (rec.type === "quinzenal" && rec.startDate) {
    let anchor = new Date(rec.startDate + "T00:00:00");
    while (anchor.getDay() !== Number(rec.weekday)) {
      anchor = new Date(anchor.getTime() + 86400000);
    }
    const diffDays = Math.round((cursorDate - anchor) / 86400000);
    const mod = ((diffDays % 14) + 14) % 14;
    if (mod !== 0) cursorDate = new Date(cursorDate.getTime() + (14 - mod) * 86400000);
  }

  const step = rec.type === "quinzenal" ? 14 : 7;
  while (cursorDate <= end) {
    results.push(isoFromDate(cursorDate));
    cursorDate = new Date(cursorDate.getTime() + step * 86400000);
  }
  return results;
}

function describeRecurrence(rec) {
  if (rec.type === "mensal") return `Todo dia ${rec.dayOfMonth} do mês, às ${rec.time}`;
  const weekdayName = WEEKDAY_NAMES[Number(rec.weekday)];
  if (rec.type === "quinzenal") {
    return `A cada 15 dias, ${weekdayName} às ${rec.time}` + (rec.startDate ? ` (a partir de ${formatDate(rec.startDate)})` : "");
  }
  return `Toda ${weekdayName} às ${rec.time}`;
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
let recurringMeetings = [];
let pendingImageDataUrl = null; // dataURL string enquanto o form está aberto

function uid() {
  return "item-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

/* ---------------------------------------------------------------------
 * Firestore: conexão e CRUD
 * ------------------------------------------------------------------- */
let db = null;
let itemsCollectionRef = null;
let recurringCollectionRef = null;
let unsubscribeItems = null;
let unsubscribeRecurring = null;

function setSyncStatus(state) {
  const el = document.getElementById("sync-status");
  if (!el) return;
  el.classList.remove("online", "offline");
  if (state === "connecting") {
    el.textContent = "🔄 conectando...";
  } else if (state === "online") {
    el.textContent = "✅ sincronizado";
    el.classList.add("online");
  } else if (state === "offline") {
    el.textContent = "📡 offline (dados locais)";
    el.classList.add("offline");
  } else {
    el.textContent = "⚠️ erro de conexão";
    el.classList.add("offline");
  }
}

async function connect(config, code) {
  setSyncStatus("connecting");
  const app = initializeApp(config, "secretario-" + Date.now());
  db = getFirestore(app);
  try {
    await enableIndexedDbPersistence(db);
  } catch {
    // múltiplas abas abertas ou navegador sem suporte: segue sem cache local persistente
  }
  itemsCollectionRef = collection(db, "spaces", code, "items");
  recurringCollectionRef = collection(db, "spaces", code, "recurring");

  if (unsubscribeItems) unsubscribeItems();
  unsubscribeItems = onSnapshot(
    itemsCollectionRef,
    { includeMetadataChanges: true },
    (snapshot) => {
      items = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      setSyncStatus(snapshot.metadata.fromCache ? "offline" : "online");
      applyAutoOverdue(items);
      refreshThemeOptions();
      renderBoard();
      renderAgenda();
      renderMetrics();
    },
    (err) => {
      console.error(err);
      setSyncStatus("error");
    }
  );

  if (unsubscribeRecurring) unsubscribeRecurring();
  unsubscribeRecurring = onSnapshot(
    recurringCollectionRef,
    (snapshot) => {
      recurringMeetings = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderRecurringList();
      renderAgenda();
    },
    (err) => console.error(err)
  );
}

async function putItem(item) {
  if (!itemsCollectionRef) return;
  try {
    await setDoc(doc(itemsCollectionRef, item.id), item);
  } catch (err) {
    console.error(err);
    alert("Não foi possível salvar: " + err.message);
  }
}

async function deleteItem(id) {
  if (!itemsCollectionRef) return;
  await deleteDoc(doc(itemsCollectionRef, id));
}

async function putRecurring(rec) {
  if (!recurringCollectionRef) return;
  await setDoc(doc(recurringCollectionRef, rec.id), rec);
}

async function deleteRecurring(id) {
  if (!recurringCollectionRef) return;
  await deleteDoc(doc(recurringCollectionRef, id));
}

async function importItems(list) {
  const chunks = [];
  for (let i = 0; i < list.length; i += 400) chunks.push(list.slice(i, i + 400));
  for (const chunk of chunks) {
    const batch = writeBatch(db);
    for (const it of chunk) {
      if (!it.id) it.id = uid();
      batch.set(doc(itemsCollectionRef, it.id), it);
    }
    await batch.commit();
  }
}

/** Marca como atrasado automaticamente quando o prazo já passou e o item não está feito. */
function applyAutoOverdue(list) {
  const today = todayISO();
  for (const it of list) {
    if (it.dueDate && it.dueDate < today && it.status !== "feito" && it.status !== "atrasado") {
      it.status = "atrasado";
      it.updatedAt = Date.now();
      putItem(it);
    }
  }
}

/* ---------------------------------------------------------------------
 * Compressão de imagem (evita depender do Firebase Storage)
 * ------------------------------------------------------------------- */
function renderCompressed(file, maxDim, quality) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = () => {
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const IMAGE_SIZE_LIMIT = 900000; // caracteres base64, folga para o limite de 1MB por documento no Firestore

async function compressImageFile(file) {
  const attempts = [
    { maxDim: 1000, quality: 0.7 },
    { maxDim: 800, quality: 0.55 },
    { maxDim: 600, quality: 0.4 },
    { maxDim: 400, quality: 0.35 }
  ];
  let last = null;
  for (const opt of attempts) {
    last = await renderCompressed(file, opt.maxDim, opt.quality);
    if (last.length <= IMAGE_SIZE_LIMIT) return last;
  }
  return last;
}

/* ---------------------------------------------------------------------
 * DOM refs
 * ------------------------------------------------------------------- */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const setupScreen = $("#setup-screen");
const appEl = $("#app");
const formSetup = $("#form-setup");
const setupConfigInput = $("#setup-config");
const setupCodeInput = $("#setup-code");
const setupCodeExistingInput = $("#setup-code-existing-input");
const setupCodeNewWrap = $("#setup-code-new");
const setupCodeExistingWrap = $("#setup-code-existing");
const setupHasConfigRadios = $$('input[name="setup-has-config"]');
const setupHowto = $("#setup-howto");
const setupError = $("#setup-error");
const btnGenerateCode = $("#btn-generate-code");
const btnSettings = $("#btn-settings");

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

const formRecurring = $("#form-recurring");
const recTitle = $("#rec-title");
const recType = $("#rec-type");
const recWeekdayWrap = $("#rec-weekday-wrap");
const recWeekday = $("#rec-weekday");
const recStartDateWrap = $("#rec-startdate-wrap");
const recStartDate = $("#rec-startdate");
const recDayOfMonthWrap = $("#rec-dayofmonth-wrap");
const recDayOfMonth = $("#rec-dayofmonth");
const recTime = $("#rec-time");
const recCriticality = $("#rec-criticality");
const recurringListEl = $("#recurring-list");

const filterSearch = $("#filter-search");
const filterTheme = $("#filter-theme");
const filterCriticality = $("#filter-criticality");
const filterStatus = $("#filter-status");

const lightbox = $("#lightbox");
const lightboxImg = $("#lightbox-img");

/* ---------------------------------------------------------------------
 * Tela de configuração
 * ------------------------------------------------------------------- */
function getSelectedSetupMode() {
  return setupHasConfigRadios.find((r) => r.checked)?.value || "no";
}

function updateSetupModeVisibility() {
  const isExisting = getSelectedSetupMode() === "yes";
  setupCodeNewWrap.classList.toggle("hidden", isExisting);
  setupCodeExistingWrap.classList.toggle("hidden", !isExisting);
  setupHowto.open = !isExisting;
}

setupHasConfigRadios.forEach((r) => r.addEventListener("change", updateSetupModeVisibility));
updateSetupModeVisibility();

function showSetup(prefill) {
  setupError.classList.add("hidden");
  setupScreen.classList.remove("hidden");
  appEl.classList.add("hidden");
  if (prefill) {
    setupConfigInput.value = JSON.stringify(prefill.config, null, 2);
    setupHasConfigRadios.forEach((r) => (r.checked = r.value === "yes"));
    setupCodeExistingInput.value = prefill.code;
  } else {
    setupHasConfigRadios.forEach((r) => (r.checked = r.value === "no"));
  }
  updateSetupModeVisibility();
}

function showApp() {
  setupScreen.classList.add("hidden");
  appEl.classList.remove("hidden");
}

btnGenerateCode.addEventListener("click", () => {
  setupCodeInput.value = generateSpaceCode();
});

btnSettings.addEventListener("click", () => {
  const current = loadStoredConnection();
  showSetup(current);
});

formSetup.addEventListener("submit", async (e) => {
  e.preventDefault();
  setupError.classList.add("hidden");
  let config;
  try {
    config = parseFirebaseConfigInput(setupConfigInput.value);
    if (!config || !config.apiKey || !config.projectId) {
      throw new Error("Verifique se colou o bloco firebaseConfig inteiro (Passo 2).");
    }
  } catch (err) {
    setupError.textContent = "Configuração inválida: " + err.message;
    setupError.classList.remove("hidden");
    return;
  }
  const code = getSelectedSetupMode() === "yes" ? setupCodeExistingInput.value.trim() : setupCodeInput.value.trim();
  if (!code) {
    setupError.textContent =
      getSelectedSetupMode() === "yes"
        ? "Digite o código do espaço usado no outro aparelho (Passo 3)."
        : "Clique em \"Gerar código\" no Passo 3.";
    setupError.classList.remove("hidden");
    return;
  }

  try {
    await connect(config, code);
    saveStoredConnection(config, code);
    showApp();
  } catch (err) {
    setupError.textContent = "Falha ao conectar: " + err.message;
    setupError.classList.remove("hidden");
  }
});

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
    if (btn.dataset.tab === "reunioes") renderRecurringList();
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

inputImage.addEventListener("change", async () => {
  const file = inputImage.files[0];
  if (file) setPendingImage(await compressImageFile(file));
});

btnRemoveImage.addEventListener("click", clearPendingImage);

document.addEventListener("paste", async (e) => {
  if (!document.getElementById("tab-captura").classList.contains("active")) return;
  const files = Array.from(e.clipboardData?.items || [])
    .filter((it) => it.type.startsWith("image/"))
    .map((it) => it.getAsFile());
  if (files.length) {
    setPendingImage(await compressImageFile(files[0]));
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
    image: pendingImageDataUrl || null,
    theme,
    criticality: inputCriticality.value,
    status: inputStatus.value,
    dueDate: inputDueDate.value || null,
    reminder: inputReminder.checked,
    reminderFired: false,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };

  await putItem(item);

  formItem.reset();
  inputCriticality.value = "media";
  inputStatus.value = "a_fazer";
  clearPendingImage();
  suggestionBox.classList.add("hidden");
  suggestedTheme = null;
});

/* ---------------------------------------------------------------------
 * Reuniões recorrentes
 * ------------------------------------------------------------------- */
function updateRecurringFieldsVisibility() {
  const type = recType.value;
  recWeekdayWrap.classList.toggle("hidden", type === "mensal");
  recStartDateWrap.classList.toggle("hidden", type !== "quinzenal");
  recDayOfMonthWrap.classList.toggle("hidden", type !== "mensal");
}

recType.addEventListener("change", updateRecurringFieldsVisibility);
updateRecurringFieldsVisibility();

formRecurring.addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = recTitle.value.trim();
  const time = recTime.value;
  if (!title || !time) return;

  const rec = {
    id: uid(),
    title,
    type: recType.value,
    weekday: recType.value !== "mensal" ? Number(recWeekday.value) : null,
    startDate: recType.value === "quinzenal" ? recStartDate.value || todayISO() : null,
    dayOfMonth: recType.value === "mensal" ? Number(recDayOfMonth.value) || 1 : null,
    time,
    criticality: recCriticality.value,
    createdAt: Date.now()
  };

  await putRecurring(rec);
  formRecurring.reset();
  recCriticality.value = "media";
  recDayOfMonth.value = "1";
  updateRecurringFieldsVisibility();
});

function renderRecurringList() {
  if (!recurringListEl) return;
  if (!recurringMeetings.length) {
    recurringListEl.innerHTML = `<p class="empty-state">Nenhuma reunião recorrente cadastrada ainda.</p>`;
    return;
  }
  recurringListEl.innerHTML = recurringMeetings
    .slice()
    .sort((a, b) => a.title.localeCompare(b.title))
    .map(
      (rec) => `
      <div class="recurring-item">
        <span class="title">🔁 ${escapeHtml(rec.title)}
          <span class="desc">${RECURRENCE_LABELS[rec.type]} — ${escapeHtml(describeRecurrence(rec))}</span>
        </span>
        <span class="badge">${CRIT_LABELS[rec.criticality]}</span>
        <button class="icon-btn btn-delete-recurring" data-id="${rec.id}" title="Excluir">🗑️</button>
      </div>`
    )
    .join("");

  $$(".btn-delete-recurring").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Excluir esta reunião recorrente?")) return;
      await deleteRecurring(btn.dataset.id);
    });
  });
}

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
  if (!board) return;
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
      await putItem(it);
    });
  });
  $$(".btn-delete").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Excluir este item?")) return;
      await deleteItem(btn.dataset.id);
    });
  });
}

lightbox.addEventListener("click", () => lightbox.classList.add("hidden"));

/* ---------------------------------------------------------------------
 * Agenda
 * ------------------------------------------------------------------- */
function renderAgenda() {
  if (!agendaEl) return;
  const withDate = items.filter((i) => i.dueDate).sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const recurringOccurrences = [];
  for (const rec of recurringMeetings) {
    for (const date of computeOccurrences(rec, 60)) {
      recurringOccurrences.push({
        id: rec.id + "@" + date,
        text: rec.title,
        theme: RECURRENCE_LABELS[rec.type],
        criticality: rec.criticality,
        dueDate: date,
        time: rec.time,
        isRecurring: true
      });
    }
  }

  const groups = { overdue: [], today: [], next7: [], later: [], done: [] };
  for (const it of withDate) {
    if (it.status === "feito") { groups.done.push(it); continue; }
    const d = daysUntil(it.dueDate);
    if (d < 0) groups.overdue.push(it);
    else if (d === 0) groups.today.push(it);
    else if (d <= 7) groups.next7.push(it);
    else groups.later.push(it);
  }
  for (const occ of recurringOccurrences) {
    const d = daysUntil(occ.dueDate);
    if (d === 0) groups.today.push(occ);
    else if (d <= 7) groups.next7.push(occ);
    else groups.later.push(occ);
  }
  groups.today.sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  groups.next7.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || (a.time || "").localeCompare(b.time || ""));
  groups.later.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || (a.time || "").localeCompare(b.time || ""));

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
      await putItem(it);
    });
  });
}

function renderAgendaItem(it) {
  if (it.isRecurring) {
    return `
      <div class="agenda-item recurring">
        <span class="date">${formatDate(it.dueDate)}${it.time ? " " + it.time : ""}</span>
        <span class="text">🔁 ${escapeHtml(it.text)} <span class="badge">${escapeHtml(it.theme)}</span> <span class="badge">${CRIT_LABELS[it.criticality]}</span></span>
      </div>`;
  }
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
  if (!metricsEl) return;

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
  for (const it of items) {
    if (!it.reminder || it.reminderFired || it.status === "feito") continue;
    if (!it.dueDate) continue;
    const d = daysUntil(it.dueDate);
    if (d <= 0) {
      new Notification("Lembrete: " + (it.text ? it.text.slice(0, 60) : it.theme), {
        body: d < 0 ? "Este item está atrasado." : "Prazo é hoje."
      });
      it.reminderFired = true;
      putItem(it);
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
    await importItems(imported);
    alert(`Importados ${imported.length} itens.`);
  } catch (err) {
    alert("Falha ao importar: " + err.message);
  }
  e.target.value = "";
});

/* ---------------------------------------------------------------------
 * Status online/offline do navegador
 * ------------------------------------------------------------------- */
window.addEventListener("offline", () => setSyncStatus("offline"));

/* ---------------------------------------------------------------------
 * Inicialização
 * ------------------------------------------------------------------- */
(async function init() {
  try {
    await loadFirebaseSdk();
  } catch {
    setupScreen.classList.remove("hidden");
    appEl.classList.add("hidden");
    formSetup.classList.add("hidden");
    setupError.textContent =
      "Não foi possível carregar o serviço de sincronização (sem internet ou CDN bloqueado). Verifique sua conexão e recarregue a página.";
    setupError.classList.remove("hidden");
    return;
  }

  const stored = loadStoredConnection();
  if (stored) {
    connect(stored.config, stored.code)
      .then(showApp)
      .catch((err) => showSetup({ ...stored, error: err.message }));
  } else {
    showSetup(null);
  }
  checkReminders();
})();
