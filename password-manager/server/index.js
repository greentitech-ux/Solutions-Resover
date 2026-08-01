// index.js
require('dotenv').config();
const express = require('express');
const path = require('path');

const auth = require('./auth');
const groups = require('./groups');
const entries = require('./entries');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '256kb' }));

// ---------- autenticacao ----------
app.post('/api/auth/register', async (req, res) => {
  try {
    const result = await auth.register(req.body.email, req.body.password);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const result = await auth.login(req.body.email, req.body.password);
    res.json(result);
  } catch (err) {
    res.status(401).json({ error: err.message });
  }
});

// tudo abaixo daqui exige token
app.use('/api', auth.authMiddleware);

app.get('/api/me', (req, res) => {
  res.json({ id: req.userId, email: req.userEmail });
});

// ---------- grupos (unidades) ----------
app.get('/api/groups', async (req, res) => {
  res.json(await groups.list(req.userId));
});

app.post('/api/groups', async (req, res) => {
  try {
    res.json(await groups.create(req.userId, req.body.name));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/groups/:id', async (req, res) => {
  try {
    res.json(await groups.rename(req.userId, req.params.id, req.body.name));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/groups/:id', async (req, res) => {
  try {
    await groups.remove(req.userId, req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---------- senhas ----------
app.get('/api/entries', async (req, res) => {
  res.json(await entries.list(req.userId, req.query.groupId));
});

app.post('/api/entries', async (req, res) => {
  try {
    res.json(await entries.create(req.userId, req.body));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/entries/:id', async (req, res) => {
  try {
    res.json(await entries.update(req.userId, req.params.id, req.body));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/entries/:id', async (req, res) => {
  try {
    await entries.remove(req.userId, req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => {
  console.log(`Gerenciador de senhas rodando em http://localhost:${PORT}`);
});
