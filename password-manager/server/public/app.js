// app.js - logica do front-end (SPA sem framework)
'use strict';

const state = {
  token: localStorage.getItem('token') || null,
  user: null,
  groups: [],
  entries: [],
  selectedGroupId: 'all', // 'all' | 'none' | <groupId>
  editingEntryId: null,
};

// ---------- helper de API ----------
async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Erro inesperado.');
  return data;
}

// ---------- elementos ----------
const authScreen = document.getElementById('auth-screen');
const appScreen = document.getElementById('app-screen');
const authForm = document.getElementById('auth-form');
const authSubtitle = document.getElementById('auth-subtitle');
const authSubmit = document.getElementById('auth-submit');
const authSwitchText = document.getElementById('auth-switch-text');
const authSwitchLink = document.getElementById('auth-switch-link');
const authError = document.getElementById('auth-error');

let authMode = 'login'; // 'login' | 'register'

authSwitchLink.addEventListener('click', (e) => {
  e.preventDefault();
  authMode = authMode === 'login' ? 'register' : 'login';
  const isLogin = authMode === 'login';
  authSubtitle.textContent = isLogin ? 'Entre na sua conta' : 'Crie sua conta (senha mestra com no mínimo 8 caracteres)';
  authSubmit.textContent = isLogin ? 'Entrar' : 'Cadastrar';
  authSwitchText.textContent = isLogin ? 'Não tem conta?' : 'Já tem conta?';
  authSwitchLink.textContent = isLogin ? 'Cadastre-se' : 'Entrar';
  authError.classList.add('hidden');
});

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authError.classList.add('hidden');
  const email = document.getElementById('auth-email').value;
  const password = document.getElementById('auth-password').value;
  try {
    const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
    const data = await api(endpoint, { method: 'POST', body: JSON.stringify({ email, password }) });
    onLoggedIn(data.token, data.user);
  } catch (err) {
    authError.textContent = err.message;
    authError.classList.remove('hidden');
  }
});

document.getElementById('logout-btn').addEventListener('click', () => {
  state.token = null;
  localStorage.removeItem('token');
  appScreen.classList.add('hidden');
  authScreen.classList.remove('hidden');
  authForm.reset();
});

function onLoggedIn(token, user) {
  state.token = token;
  state.user = user;
  localStorage.setItem('token', token);
  document.getElementById('user-email').textContent = user.email;
  authScreen.classList.add('hidden');
  appScreen.classList.remove('hidden');
  loadAll();
}

// ---------- carregamento inicial ----------
async function loadAll() {
  try {
    const [groups, entries] = await Promise.all([api('/api/groups'), api('/api/entries')]);
    state.groups = groups;
    state.entries = entries;
    renderGroups();
    renderEntries();
  } catch (err) {
    if (err.message.includes('Sessão') || err.message.includes('Autenticação')) {
      document.getElementById('logout-btn').click();
    }
  }
}

// tenta restaurar sessao salva
if (state.token) {
  api('/api/me')
    .then((user) => onLoggedIn(state.token, user))
    .catch(() => {
      localStorage.removeItem('token');
    });
}

// ---------- grupos ----------
const groupListEl = document.getElementById('group-list');
const currentGroupLabel = document.getElementById('current-group-label');

function renderGroups() {
  groupListEl.innerHTML = '';
  groupListEl.appendChild(buildGroupItem({ id: 'all', name: 'Todas as senhas' }, false));
  groupListEl.appendChild(buildGroupItem({ id: 'none', name: 'Sem grupo' }, false));
  for (const group of state.groups) {
    groupListEl.appendChild(buildGroupItem(group, true));
  }
  updateGroupSelectOptions();
}

function buildGroupItem(group, editable) {
  const li = document.createElement('li');
  li.className = group.id === state.selectedGroupId ? 'active' : '';
  li.dataset.groupId = group.id;

  const nameSpan = document.createElement('span');
  nameSpan.className = 'group-name';
  nameSpan.textContent = group.name;
  li.appendChild(nameSpan);
  li.addEventListener('click', () => {
    state.selectedGroupId = group.id;
    renderGroups();
    renderEntries();
  });

  if (editable) {
    const actions = document.createElement('span');
    actions.className = 'group-actions';

    const renameBtn = document.createElement('button');
    renameBtn.textContent = '✎';
    renameBtn.title = 'Renomear';
    renameBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const novoNome = prompt('Novo nome do grupo:', group.name);
      if (!novoNome || !novoNome.trim()) return;
      await api(`/api/groups/${group.id}`, { method: 'PUT', body: JSON.stringify({ name: novoNome }) });
      await loadAll();
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.textContent = '🗑';
    deleteBtn.title = 'Excluir grupo';
    deleteBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm(`Excluir o grupo "${group.name}"? As senhas dele ficam sem grupo.`)) return;
      await api(`/api/groups/${group.id}`, { method: 'DELETE' });
      if (state.selectedGroupId === group.id) state.selectedGroupId = 'all';
      await loadAll();
    });

    actions.appendChild(renameBtn);
    actions.appendChild(deleteBtn);
    li.appendChild(actions);
  }

  return li;
}

document.getElementById('new-group-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('new-group-name');
  const name = input.value.trim();
  if (!name) return;
  await api('/api/groups', { method: 'POST', body: JSON.stringify({ name }) });
  input.value = '';
  await loadAll();
});

// ---------- lista de senhas ----------
const entryListEl = document.getElementById('entry-list');
const emptyMsg = document.getElementById('empty-msg');
const searchInput = document.getElementById('search-input');
searchInput.addEventListener('input', renderEntries);

function visibleEntries() {
  let list = state.entries;
  if (state.selectedGroupId === 'none') list = list.filter((e) => !e.groupId);
  else if (state.selectedGroupId !== 'all') list = list.filter((e) => e.groupId === state.selectedGroupId);

  const term = searchInput.value.trim().toLowerCase();
  if (term) {
    list = list.filter(
      (e) =>
        e.title.toLowerCase().includes(term) ||
        (e.url || '').toLowerCase().includes(term) ||
        (e.username || '').toLowerCase().includes(term)
    );
  }
  return list;
}

function renderEntries() {
  const selected = state.groups.find((g) => g.id === state.selectedGroupId);
  currentGroupLabel.textContent =
    state.selectedGroupId === 'all' ? 'Todas as senhas' : state.selectedGroupId === 'none' ? 'Senhas sem grupo' : selected ? selected.name : '';

  const list = visibleEntries();
  entryListEl.innerHTML = '';
  emptyMsg.classList.toggle('hidden', list.length > 0);

  for (const entry of list) {
    entryListEl.appendChild(buildEntryCard(entry));
  }
}

function buildEntryCard(entry) {
  const card = document.createElement('div');
  card.className = 'entry-card';

  const main = document.createElement('div');
  main.className = 'entry-main';

  const title = document.createElement('p');
  title.className = 'entry-title';
  title.textContent = entry.title;
  main.appendChild(title);

  const sub = document.createElement('p');
  sub.className = 'entry-sub';
  const pieces = [];
  if (entry.username) pieces.push(entry.username);
  main.appendChild(sub);
  if (entry.url) {
    const link = document.createElement('a');
    link.href = entry.url.startsWith('http') ? entry.url : `https://${entry.url}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = pieces.length ? `${pieces.join(' · ')} · ${entry.url}` : entry.url;
    sub.appendChild(link);
  } else {
    sub.textContent = pieces.join(' · ') || '—';
  }

  card.appendChild(main);

  const passwordField = document.createElement('span');
  passwordField.className = 'entry-password-field';
  passwordField.textContent = '••••••••';
  let visible = false;
  card.appendChild(passwordField);

  const actions = document.createElement('div');
  actions.className = 'entry-actions';

  const toggleBtn = document.createElement('button');
  toggleBtn.className = 'btn btn-small';
  toggleBtn.title = 'Mostrar/ocultar senha';
  toggleBtn.textContent = '👁';
  toggleBtn.addEventListener('click', () => {
    visible = !visible;
    passwordField.textContent = visible ? entry.password : '••••••••';
  });

  const copyBtn = document.createElement('button');
  copyBtn.className = 'btn btn-small';
  copyBtn.title = 'Copiar senha';
  copyBtn.textContent = '📋';
  copyBtn.addEventListener('click', () => copyToClipboard(entry.password, copyBtn));

  const editBtn = document.createElement('button');
  editBtn.className = 'btn btn-small';
  editBtn.title = 'Editar';
  editBtn.textContent = '✏';
  editBtn.addEventListener('click', () => openEntryModal(entry));

  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'btn btn-small btn-danger';
  deleteBtn.title = 'Excluir';
  deleteBtn.textContent = '🗑';
  deleteBtn.addEventListener('click', async () => {
    if (!confirm(`Excluir a senha "${entry.title}"?`)) return;
    await api(`/api/entries/${entry.id}`, { method: 'DELETE' });
    await loadAll();
  });

  actions.append(toggleBtn, copyBtn, editBtn, deleteBtn);
  card.appendChild(actions);
  return card;
}

async function copyToClipboard(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    const original = btn.textContent;
    btn.textContent = '✓';
    setTimeout(() => (btn.textContent = original), 1200);
  } catch (err) {
    alert('Não foi possível copiar automaticamente. Copie manualmente.');
  }
}

// ---------- modal de senha ----------
const entryModal = document.getElementById('entry-modal');
const entryForm = document.getElementById('entry-form');
const entryModalTitle = document.getElementById('entry-modal-title');
const entryGroupSelect = document.getElementById('entry-group');
const entryError = document.getElementById('entry-error');

function updateGroupSelectOptions() {
  entryGroupSelect.innerHTML = '<option value="">Sem grupo</option>';
  for (const group of state.groups) {
    const opt = document.createElement('option');
    opt.value = group.id;
    opt.textContent = group.name;
    entryGroupSelect.appendChild(opt);
  }
}

function openEntryModal(entry) {
  entryError.classList.add('hidden');
  entryForm.reset();
  state.editingEntryId = entry ? entry.id : null;
  entryModalTitle.textContent = entry ? 'Editar senha' : 'Nova senha';

  document.getElementById('entry-title').value = entry ? entry.title : '';
  document.getElementById('entry-url').value = entry ? entry.url : '';
  document.getElementById('entry-username').value = entry ? entry.username : '';
  document.getElementById('entry-password').value = entry ? entry.password : '';
  document.getElementById('entry-note').value = entry ? entry.note : '';

  updateGroupSelectOptions();
  entryGroupSelect.value = entry && entry.groupId ? entry.groupId : state.selectedGroupId !== 'all' && state.selectedGroupId !== 'none' ? state.selectedGroupId : '';

  passwordInput.type = 'password';
  entryModal.classList.remove('hidden');
}

function closeEntryModal() {
  entryModal.classList.add('hidden');
  state.editingEntryId = null;
}

document.getElementById('new-entry-btn').addEventListener('click', () => openEntryModal(null));
document.getElementById('entry-cancel-btn').addEventListener('click', closeEntryModal);
entryModal.addEventListener('click', (e) => {
  if (e.target === entryModal) closeEntryModal();
});

entryForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  entryError.classList.add('hidden');
  const payload = {
    title: document.getElementById('entry-title').value,
    url: document.getElementById('entry-url').value,
    username: document.getElementById('entry-username').value,
    password: document.getElementById('entry-password').value,
    note: document.getElementById('entry-note').value,
    groupId: entryGroupSelect.value || null,
  };
  try {
    if (state.editingEntryId) {
      await api(`/api/entries/${state.editingEntryId}`, { method: 'PUT', body: JSON.stringify(payload) });
    } else {
      await api('/api/entries', { method: 'POST', body: JSON.stringify(payload) });
    }
    closeEntryModal();
    await loadAll();
  } catch (err) {
    entryError.textContent = err.message;
    entryError.classList.remove('hidden');
  }
});

// mostrar/ocultar e copiar dentro do modal
const passwordInput = document.getElementById('entry-password');
document.getElementById('toggle-password-visibility').addEventListener('click', () => {
  passwordInput.type = passwordInput.type === 'password' ? 'text' : 'password';
});
document.getElementById('copy-password-btn').addEventListener('click', (e) => {
  copyToClipboard(passwordInput.value, e.currentTarget);
});

// ---------- gerador de senha aleatória ----------
const CHARSETS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  numbers: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{}<>?',
};
const AMBIGUOUS = /[Il1O0]/;

const genLength = document.getElementById('gen-length');
const genLengthValue = document.getElementById('gen-length-value');
genLength.addEventListener('input', () => (genLengthValue.textContent = genLength.value));

document.getElementById('generate-btn').addEventListener('click', () => {
  const options = {
    upper: document.getElementById('gen-upper').checked,
    lower: document.getElementById('gen-lower').checked,
    numbers: document.getElementById('gen-numbers').checked,
    symbols: document.getElementById('gen-symbols').checked,
    excludeAmbiguous: document.getElementById('gen-exclude-ambiguous').checked,
  };
  try {
    passwordInput.value = generatePassword(Number(genLength.value), options);
    passwordInput.type = 'text';
  } catch (err) {
    entryError.textContent = err.message;
    entryError.classList.remove('hidden');
  }
});

function generatePassword(length, { upper, lower, numbers, symbols, excludeAmbiguous }) {
  let pool = '';
  if (upper) pool += CHARSETS.upper;
  if (lower) pool += CHARSETS.lower;
  if (numbers) pool += CHARSETS.numbers;
  if (symbols) pool += CHARSETS.symbols;
  if (excludeAmbiguous) pool = pool.replace(AMBIGUOUS, '');
  if (!pool) throw new Error('Selecione ao menos um tipo de caractere.');

  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  let result = '';
  for (let i = 0; i < length; i++) {
    result += pool[bytes[i] % pool.length];
  }
  return result;
}
