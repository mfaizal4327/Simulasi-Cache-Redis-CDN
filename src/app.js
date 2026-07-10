require('dotenv').config();
const express = require('express');
const cors    = require('cors');
const morgan  = require('morgan');

const app = express();

// ── Middleware ────────────────────────────────────
app.use(cors());
app.use(express.json());
app.use(morgan('[:date[clf]] :method :url :status :response-time ms'));
// ── Root ────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({
    title:       'Cache System Demo API',
    description: 'Demo sistem caching: Redis, Memcached, CDN, Strategi Cache, Kebijakan Eviction',
    version:     '1.0.0',
    endpoints: {
      strategies: {
        base:     '/api/strategies',
        patterns: ['cache-aside', 'write-through', 'write-behind', 'read-through'],
        examples: [
          'GET  /api/strategies/cache-aside/books',
          'GET  /api/strategies/cache-aside/books/1',
          'POST /api/strategies/write-through/books',
          'GET  /api/strategies/write-behind/queue',
        ],
      },
      redis: {
        base:     '/api/redis',
        commands: ['set','get','del','expire','ttl','keys','mset','mget','incr','decr','hset','hgetall','lpush','lrange','sadd','smembers','zadd','zrange'],
        examples: [
          'POST /api/redis/set    { "key":"member:1","value":"Faizal","ex":60 }',
          'GET  /api/redis/get/member:1',
          'POST /api/redis/hset   { "key":"session:1","fields":{"memberId":"1"} }',
          'POST /api/redis/lpush  { "key":"taskQueue","values":["job1","job2"] }',
        ],
      },
      memcached: {
        base:     '/api/memcached',
        commands: ['set','get','gets','delete','add','replace','cas','append','prepend','incr','decr','stats','flush'],
        examples: [
          'POST /api/memcached/set  { "key":"book:1","value":"Clean Code","ttl":30 }',
          'GET  /api/memcached/gets/book:1   (mengembalikan CAS token)',
          'POST /api/memcached/cas  { "key":"book:1","value":"Clean Code 2nd Ed","ttl":30,"casToken":"..." }',
        ],
      },
      cdn: {
        base:     '/api/cdn',
        features: ['resource caching','node distribusi','invalidasi','purge'],
        examples: [
          'GET  /api/cdn/resource?url=/assets/logo.png&edge=SUB',
          'GET  /api/cdn/resource?url=/api/books&edge=KUL',
          'POST /api/cdn/invalidate  { "url":"/assets/logo.png" }',
          'GET  /api/cdn/edges',
        ],
      },
      eviction: {
        base:     '/api/eviction',
        policies: ['LRU','LFU','FIFO','TTL'],
        examples: [
          'GET  /api/eviction/lru/demo',
          'GET  /api/eviction/lfu/demo',
          'GET  /api/eviction/fifo/demo',
          'GET  /api/eviction/ttl/demo',
        ],
      },
      stats: {
        base:     '/api/stats',
        examples: [
          'GET  /api/stats            (dashboard statistik)',
          'GET  /api/stats/comparison (perbandingan semua sistem)',
          'POST /api/stats/reset      (reset semua data)',
        ],
      },
    },
  });
});

// ── Routes ──────────────────────────────────────────────
app.use('/api/strategies', require('./routes/cacheStrategyRoutes'));
app.use('/api/redis',      require('./routes/redisRoutes'));
app.use('/api/memcached',  require('./routes/memcachedRoutes'));
app.use('/api/cdn',        require('./routes/cdnRoutes'));
app.use('/api/eviction',   require('./routes/evictionRoutes'));
app.use('/api/stats',      require('./routes/statsRoutes'));

// ── 404 ───────────────────────────────────────────────
app.use((req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan', path: req.path }));

// ── Error handler ────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Terjadi kesalahan server', message: err.message });
});

// ── Start ───────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n  Cache System Demo API  →  http://localhost:${PORT}`);
  console.log('────────────────────────────────────────────');
  console.log('  GET  /                      Ikhtisar API');
  console.log('  *    /api/strategies         Pola cache (Cache-Aside, Write-Through, Write-Behind, Read-Through)');
  console.log('  *    /api/redis              Simulasi Redis');
  console.log('  *    /api/memcached          Simulasi Memcached');
  console.log('  *    /api/cdn                Simulasi CDN');
  console.log('  *    /api/eviction           Kebijakan eviction (LRU, LFU, FIFO, TTL)');
  console.log('  *    /api/stats              Statistik & perbandingan');
  console.log('────────────────────────────────────────────\n');
});

module.exports = app;
