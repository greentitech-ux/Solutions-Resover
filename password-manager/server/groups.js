// groups.js
// Grupos (unidades) que organizam as senhas de cada usuario - ex: "Loja Centro",
// "Loja Norte". Toda leitura/escrita e restrita ao userId dono do grupo.
const db = require('./firestore');

const groupsRef = db.collection('groups');
const entriesRef = db.collection('entries');

async function list(userId) {
  const snap = await groupsRef.where('userId', '==', userId).get();
  const groups = snap.docs.map(toGroup);
  groups.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return groups;
}

async function create(userId, name) {
  name = String(name || '').trim();
  if (!name) throw new Error('Nome do grupo é obrigatório.');
  const doc = await groupsRef.add({ userId, name, createdAt: new Date().toISOString() });
  return toGroup(await doc.get());
}

async function rename(userId, id, name) {
  name = String(name || '').trim();
  if (!name) throw new Error('Nome do grupo é obrigatório.');
  const ref = groupsRef.doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().userId !== userId) throw new Error('Grupo não encontrado.');
  await ref.update({ name });
  return toGroup(await ref.get());
}

async function remove(userId, id) {
  const ref = groupsRef.doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().userId !== userId) throw new Error('Grupo não encontrado.');
  await ref.delete();

  // as senhas que estavam nesse grupo ficam "sem grupo" em vez de serem apagadas
  const orphaned = await entriesRef.where('userId', '==', userId).where('groupId', '==', id).get();
  await Promise.all(orphaned.docs.map((d) => d.ref.update({ groupId: null })));
}

function toGroup(doc) {
  return { id: doc.id, ...doc.data() };
}

module.exports = { list, create, rename, remove };
