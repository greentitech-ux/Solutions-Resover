// entries.js
// CRUD das senhas salvas no cofre. A senha em si nunca e gravada em texto puro
// no Firestore (veja crypto.js) - so e decifrada na hora de responder pro
// dono autenticado.
const db = require('./firestore');
const { encrypt, decrypt } = require('./crypto');

const entriesRef = db.collection('entries');

async function list(userId, groupId) {
  let query = entriesRef.where('userId', '==', userId);
  if (groupId) query = query.where('groupId', '==', groupId);
  const snap = await query.get();
  const entries = snap.docs.map(toEntry);
  entries.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  return entries;
}

async function create(userId, data) {
  const { title, url, username, password, note, groupId } = data;
  if (!String(title || '').trim()) throw new Error('Título é obrigatório.');
  if (!String(password || '').trim()) throw new Error('Senha é obrigatória.');

  const now = new Date().toISOString();
  const doc = await entriesRef.add({
    userId,
    groupId: groupId || null,
    title: String(title).trim(),
    url: String(url || '').trim(),
    username: String(username || '').trim(),
    note: String(note || '').trim(),
    passwordEnc: encrypt(password),
    createdAt: now,
    updatedAt: now,
  });
  return toEntry(await doc.get());
}

async function update(userId, id, data) {
  const ref = entriesRef.doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().userId !== userId) throw new Error('Senha não encontrada.');

  const patch = { updatedAt: new Date().toISOString() };
  if (data.title !== undefined) patch.title = String(data.title).trim();
  if (data.url !== undefined) patch.url = String(data.url).trim();
  if (data.username !== undefined) patch.username = String(data.username).trim();
  if (data.note !== undefined) patch.note = String(data.note).trim();
  if (data.groupId !== undefined) patch.groupId = data.groupId || null;
  if (data.password) patch.passwordEnc = encrypt(data.password);

  await ref.update(patch);
  return toEntry(await ref.get());
}

async function remove(userId, id) {
  const ref = entriesRef.doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().userId !== userId) throw new Error('Senha não encontrada.');
  await ref.delete();
}

function toEntry(doc) {
  const data = doc.data();
  return {
    id: doc.id,
    groupId: data.groupId || null,
    title: data.title,
    url: data.url,
    username: data.username,
    note: data.note,
    password: decrypt(data.passwordEnc),
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

module.exports = { list, create, update, remove };
