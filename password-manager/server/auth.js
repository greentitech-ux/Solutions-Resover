// auth.js
// Cadastro/login de usuarios (senha mestra com hash bcrypt) e emissao/validacao
// de token JWT usado para autenticar as demais rotas da API.
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./firestore');

const JWT_SECRET = process.env.JWT_SECRET || '';
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET ausente. Configure uma chave forte (veja server/.env.example).');
}

const usersRef = db.collection('users');

async function register(email, password) {
  email = String(email || '').trim().toLowerCase();
  if (!email || !password) throw new Error('Email e senha sao obrigatorios.');
  if (password.length < 8) throw new Error('A senha deve ter pelo menos 8 caracteres.');

  const existing = await usersRef.where('email', '==', email).limit(1).get();
  if (!existing.empty) throw new Error('Ja existe uma conta com esse email.');

  const passwordHash = await bcrypt.hash(password, 12);
  const doc = await usersRef.add({ email, passwordHash, createdAt: new Date().toISOString() });
  return signToken(doc.id, email);
}

async function login(email, password) {
  email = String(email || '').trim().toLowerCase();
  const snap = await usersRef.where('email', '==', email).limit(1).get();
  if (snap.empty) throw new Error('Email ou senha invalidos.');
  const user = snap.docs[0];
  const ok = await bcrypt.compare(String(password || ''), user.data().passwordHash);
  if (!ok) throw new Error('Email ou senha invalidos.');
  return signToken(user.id, email);
}

function signToken(userId, email) {
  const token = jwt.sign({ sub: userId, email }, JWT_SECRET, { expiresIn: '30d' });
  return { token, user: { id: userId, email } };
}

// protege as rotas da API - exige "Authorization: Bearer <token>"
function authMiddleware(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return res.status(401).json({ error: 'Autenticação necessária.' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.userId = payload.sub;
    req.userEmail = payload.email;
    next();
  } catch (err) {
    res.status(401).json({ error: 'Sessão expirada, faça login novamente.' });
  }
}

module.exports = { register, login, authMiddleware };
