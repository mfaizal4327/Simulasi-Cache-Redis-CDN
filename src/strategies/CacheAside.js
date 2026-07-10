// ================================================
// CACHE-ASIDE (LAZY LOADING)
// Alur:
//   BACA  → cek cache → HIT: kembalikan data cache
//                     → MISS: baca DB → simpan ke cache → kembalikan
//   TULIS → simpan ke DB → hapus/perbarui cache (invalidasi)
//
// Keuntungan : Hanya data yang diminta yang disimpan di cache
// Kekurangan : Permintaan pertama selalu lambat (cold start)
// ================================================
const redis = require('../simulations/RedisSimulation');
const db    = require('../data/mockDatabase');

const CACHE_TTL = 60; // seconds

const CacheAside = {
  // ── READ ─────────────────────────────────────
  async getBook(id) {
    const t0       = Date.now();
    const cacheKey = `bk:${id}`;

    // 1. Cek cache terlebih dahulu
    const cached = redis.get(cacheKey);
    if (cached) {
      return {
        source:      'CACHE',
        cacheStatus: 'HIT',
        data:        JSON.parse(cached),
        latency:     `${Date.now() - t0}ms`,
        explanation: 'Data ditemukan di cache Redis. Database tidak perlu dikonsultasi.',
      };
    }

    // 2. Cache miss → ambil dari DB
    const book = await db.getBook(id);
    if (!book) {
      return { source: 'DATABASE', cacheStatus: 'MISS', data: null, latency: `${Date.now() - t0}ms`, explanation: 'Data tidak ditemukan di cache maupun database.' };
    }

    // 3. Simpan ke cache
    redis.set(cacheKey, JSON.stringify(book), { EX: CACHE_TTL });

    return {
      source:      'DATABASE',
      cacheStatus: 'MISS',
      data:        book,
      latency:     `${Date.now() - t0}ms`,
      explanation: `Cache miss. Data diambil dari DB (${book._dbQueryTime}), kemudian disimpan ke cache (TTL: ${CACHE_TTL}s).`,
      cacheTtl:    CACHE_TTL,
    };
  },

  async getAllBooks() {
    const t0       = Date.now();
    const cacheKey = 'bk:all';

    const cached = redis.get(cacheKey);
    if (cached) {
      return { source: 'CACHE', cacheStatus: 'HIT', data: JSON.parse(cached), latency: `${Date.now() - t0}ms`, explanation: 'Daftar buku diambil dari cache.' };
    }

    const books = await db.getAllBooks();
    redis.set(cacheKey, JSON.stringify(books), { EX: CACHE_TTL });

    return {
      source:      'DATABASE',
      cacheStatus: 'MISS',
      data:        books,
      latency:     `${Date.now() - t0}ms`,
      explanation: `Cache miss. ${books.length} buku diambil dari DB, disimpan ke cache (TTL: ${CACHE_TTL}s).`,
    };
  },

  // ── WRITE ────────────────────────────────────
  async createBook(data) {
    const t0   = Date.now();
    const book = await db.createBook(data);

    // Invalidasi cache list
    redis.del('bk:all');

    return {
      source:      'DATABASE',
      cacheStatus: 'WRITE',
      data:        book,
      latency:     `${Date.now() - t0}ms`,
      explanation: 'Buku disimpan ke DB. Cache list dihapus (invalidasi) agar data tetap segar.',
      invalidated: ['bk:all'],
    };
  },

  async updateBook(id, data) {
    const t0   = Date.now();
    const book = await db.updateBook(id, data);
    if (!book) return { error: 'Book not found' };

    // Invalidasi cache spesifik dan list
    const keys = [`bk:${id}`, 'bk:all'];
    redis.del(...keys);

    return {
      source:      'DATABASE',
      cacheStatus: 'WRITE',
      data:        book,
      latency:     `${Date.now() - t0}ms`,
      explanation: 'Buku diperbarui di DB. Cache untuk buku ini dan list dihapus.',
      invalidated: keys,
    };
  },

  async deleteBook(id) {
    const t0      = Date.now();
    const deleted = await db.deleteBook(id);
    if (!deleted) return { error: 'Book not found' };

    const keys = [`bk:${id}`, 'bk:all'];
    redis.del(...keys);

    return {
      source:      'DATABASE',
      cacheStatus: 'WRITE',
      data:        { deleted: true, id },
      latency:     `${Date.now() - t0}ms`,
      explanation: 'Buku dihapus dari DB. Cache terkait dihapus.',
      invalidated: keys,
    };
  },
};

module.exports = CacheAside;
