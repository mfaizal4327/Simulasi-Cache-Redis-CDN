// ================================================
// READ-THROUGH
// Alur:
//   BACA → Aplikasi hanya berbicara ke "cache layer"
//          Cache layer yang menangani cache miss:
//          ambil dari DB → simpan ke cache → kembalikan ke app
//
// Perbedaan dengan Cache-Aside:
// Pada Cache-Aside, aplikasi mengisi cache saat miss.
// Pada Read-Through, cache layer (library) yang otomatis
// mengambil dari DB (transparan ke aplikasi).
//
// Keuntungan : Logika cache tersembunyi dari aplikasi
// Kekurangan : Data awal selalu miss (cold start)
// ================================================
const redis = require('../simulations/RedisSimulation');
const db    = require('../data/mockDatabase');

const CACHE_TTL = 90;

// Simulasi "cache library" yang secara transparan memuat dari DB saat miss
class CacheLoaderLayer {
  constructor(namespace = 'loader') {
    this.ns    = namespace;
    this.stats = { transparentMisses: 0, hits: 0, dbLoads: 0 };
  }

  _key(k) { return `${this.ns}:${k}`; }

  async read(key, loaderFn) {
    const t0       = Date.now();
    const cacheKey = this._key(key);

    // Coba dari cache
    const cached = redis.get(cacheKey);
    if (cached) {
      this.stats.hits++;
      return {
        source:      'CACHE',
        cacheStatus: 'HIT',
        data:        JSON.parse(cached),
        latency:     `${Date.now() - t0}ms`,
        explanation: 'Read-Through: cache hit. Aplikasi tidak perlu mengetahui tentang DB.',
      };
    }

    // Cache miss → cache layer secara transparan memuat dari DB
    this.stats.transparentMisses++;
    this.stats.dbLoads++;

    const data = await loaderFn();     // aplikasi menyediakan fungsi loader
    if (data) {
      redis.set(cacheKey, JSON.stringify(data), { EX: CACHE_TTL });
    }

    return {
      source:      'DATABASE',
      cacheStatus: 'MISS (auto-loaded)',
      data,
      latency:     `${Date.now() - t0}ms`,
      explanation: `Read-Through: cache miss → cache layer otomatis load dari DB (TTL: ${CACHE_TTL}s). Aplikasi tidak perlu menulis ke cache secara manual.`,
    };
  }

  invalidate(key) {
    return redis.del(this._key(key));
  }

  getStats() { return this.stats; }
}

const layer = new CacheLoaderLayer('loader');

const ReadThrough = {
  async getBook(id) {
    return layer.read(`book:${id}`, () => db.getBook(id));
  },

  async getAllBooks() {
    return layer.read('books:all', () => db.getAllBooks());
  },

  async getMember(id) {
    return layer.read(`member:${id}`, () => db.getMember(id));
  },

  invalidate(key) {
    const deleted = layer.invalidate(key);
    return { invalidated: key, deleted: deleted > 0 };
  },

  getStats() { return layer.getStats(); },
};

module.exports = ReadThrough;
