// ================================================
// WRITE-THROUGH
// Alur:
//   TULIS → data ditulis ke CACHE dan DB secara bersamaan
//   BACA  → selalu dari cache (selalu tersedia)
//
// Keuntungan : Cache selalu konsisten dengan database
// Kekurangan : Operasi tulis lebih lambat (2 round-trip)
// ================================================
const redis = require('../simulations/RedisSimulation');
const db    = require('../data/mockDatabase');

const CACHE_TTL = 120; // seconds

const WriteThrough = {
  // ── WRITE (sync to both cache & DB) ──────────
  async createBook(data) {
    const t0   = Date.now();

    // 1. Simpan ke DB terlebih dahulu
    const book = await db.createBook(data);

    // 2. Langsung tulis ke cache
    const cacheKey = `through:bk:${book.id}`;
    redis.set(cacheKey, JSON.stringify(book), { EX: CACHE_TTL });

    // Invalidasi cache list
    redis.del('through:bk:all');

    return {
      source:      'DATABASE + CACHE',
      cacheStatus: 'WRITE-THROUGH',
      data:        book,
      latency:     `${Date.now() - t0}ms`,
      explanation: 'Write-Through: data disimpan ke DB dan cache secara bersamaan. Cache langsung konsisten.',
      cachedKey:   cacheKey,
    };
  },

  async updateBook(id, data) {
    const t0   = Date.now();
    const book = await db.updateBook(id, data);
    if (!book) return { error: 'Book not found' };

    // Perbarui cache secara langsung
    const cacheKey = `through:bk:${id}`;
    redis.set(cacheKey, JSON.stringify(book), { EX: CACHE_TTL });
    redis.del('through:bk:all');

    return {
      source:      'DATABASE + CACHE',
      cacheStatus: 'WRITE-THROUGH',
      data:        book,
      latency:     `${Date.now() - t0}ms`,
      explanation: 'Data diperbarui di DB dan cache secara bersamaan. Konsistensi terjaga.',
      updatedKey:  cacheKey,
    };
  },

  // ── READ ─────────────────────────────────────
  async getBook(id) {
    const t0       = Date.now();
    const cacheKey = `through:bk:${id}`;

    const cached = redis.get(cacheKey);
    if (cached) {
      return {
        source:      'CACHE',
        cacheStatus: 'HIT',
        data:        JSON.parse(cached),
        latency:     `${Date.now() - t0}ms`,
        explanation: 'Write-Through menjamin data selalu ada di cache setelah penulisan pertama.',
      };
    }

    // Akses pertama (belum pernah di-write-through) → fallback ke DB
    const book = await db.getBook(id);
    if (!book) return { error: 'Book not found' };

    redis.set(cacheKey, JSON.stringify(book), { EX: CACHE_TTL });
    return {
      source:      'DATABASE',
      cacheStatus: 'COLD-MISS',
      data:        book,
      latency:     `${Date.now() - t0}ms`,
      explanation: 'Data belum pernah di-write-through. Diambil dari DB dan disimpan ke cache sekarang.',
    };
  },

  async getAllBooks() {
    const t0       = Date.now();
    const cacheKey = 'through:bk:all';

    const cached = redis.get(cacheKey);
    if (cached) {
      return { source: 'CACHE', cacheStatus: 'HIT', data: JSON.parse(cached), latency: `${Date.now() - t0}ms`, explanation: 'Daftar buku diambil dari cache.' };
    }

    const books = await db.getAllBooks();
    redis.set(cacheKey, JSON.stringify(books), { EX: CACHE_TTL });
    return { source: 'DATABASE', cacheStatus: 'COLD-MISS', data: books, latency: `${Date.now() - t0}ms`, explanation: 'Cold start: data diambil dari DB dan disimpan ke cache.' };
  },
};

module.exports = WriteThrough;
