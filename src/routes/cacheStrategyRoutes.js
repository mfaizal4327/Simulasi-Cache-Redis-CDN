// ================================================
// CACHE STRATEGY ROUTES  /api/strategies
// ================================================
const router       = require('express').Router();
const CacheAside   = require('../strategies/CacheAside');
const WriteThrough = require('../strategies/WriteThrough');
const WriteBehind  = require('../strategies/WriteBehind');
const ReadThrough  = require('../strategies/ReadThrough');

// ── INFO ─────────────────────────────────────────
router.get('/', (req, res) => {
  res.json({
    strategies: {
      'cache-aside':   'GET/POST/PUT/DELETE /api/strategies/cache-aside/books[/:id]',
      'write-through': 'GET/POST/PUT        /api/strategies/write-through/books[/:id]',
      'write-behind':  'GET/POST/PUT        /api/strategies/write-behind/books[/:id]',
      'read-through':  'GET                 /api/strategies/read-through/books[/:id]',
    },
  });
});

// ── CACHE-ASIDE ──────────────────────────────────
router.get('/cache-aside/books',      async (req, res, next) => { try { res.json(await CacheAside.getAllBooks()); } catch(e){ next(e); } });
router.get('/cache-aside/books/:id',  async (req, res, next) => { try { res.json(await CacheAside.getBook(req.params.id)); } catch(e){ next(e); } });
router.post('/cache-aside/books',     async (req, res, next) => { try { res.status(201).json(await CacheAside.createBook(req.body)); } catch(e){ next(e); } });
router.put('/cache-aside/books/:id',  async (req, res, next) => { try { res.json(await CacheAside.updateBook(req.params.id, req.body)); } catch(e){ next(e); } });
router.delete('/cache-aside/books/:id', async (req, res, next) => { try { res.json(await CacheAside.deleteBook(req.params.id)); } catch(e){ next(e); } });

// ── WRITE-THROUGH ────────────────────────────────
router.get('/write-through/books',     async (req, res, next) => { try { res.json(await WriteThrough.getAllBooks()); } catch(e){ next(e); } });
router.get('/write-through/books/:id', async (req, res, next) => { try { res.json(await WriteThrough.getBook(req.params.id)); } catch(e){ next(e); } });
router.post('/write-through/books',    async (req, res, next) => { try { res.status(201).json(await WriteThrough.createBook(req.body)); } catch(e){ next(e); } });
router.put('/write-through/books/:id', async (req, res, next) => { try { res.json(await WriteThrough.updateBook(req.params.id, req.body)); } catch(e){ next(e); } });

// ── WRITE-BEHIND ─────────────────────────────────
router.get('/write-behind/books/:id',   async (req, res, next) => { try { res.json(await WriteBehind.getBook(req.params.id)); } catch(e){ next(e); } });
router.post('/write-behind/books',      async (req, res, next) => { try { res.status(201).json(await WriteBehind.createBook(req.body)); } catch(e){ next(e); } });
router.put('/write-behind/books/:id',   async (req, res, next) => { try { res.json(await WriteBehind.updateBook(req.params.id, req.body)); } catch(e){ next(e); } });
router.get('/write-behind/queue',       async (req, res, next) => { try { res.json(WriteBehind.getQueueStatus()); } catch(e){ next(e); } });
router.post('/write-behind/flush',      async (req, res, next) => { try { res.json(await WriteBehind.forceFlush()); } catch(e){ next(e); } });

// ── READ-THROUGH ─────────────────────────────────
router.get('/read-through/books',      async (req, res, next) => { try { res.json(await ReadThrough.getAllBooks()); } catch(e){ next(e); } });
router.get('/read-through/books/:id',  async (req, res, next) => { try { res.json(await ReadThrough.getBook(req.params.id)); } catch(e){ next(e); } });
router.get('/read-through/members/:id', async (req, res, next) => { try { res.json(await ReadThrough.getMember(req.params.id)); } catch(e){ next(e); } });
router.delete('/read-through/invalidate', (req, res) => {
  const { key } = req.body;
  if (!key) return res.status(400).json({ error: 'key diperlukan' });
  res.json(ReadThrough.invalidate(key));
});
router.get('/read-through/stats', (req, res) => res.json(ReadThrough.getStats()));

module.exports = router;
