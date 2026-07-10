// ================================================
// CDN SIMULATION
// Mensimulasikan Content Delivery Network:
//   - Node distribusi di berbagai lokasi
//   - Origin server (sumber konten)
//   - Simulasi header Cache-Control
//   - ETag / If-None-Match
//   - Invalidasi: per URL, per tag, purge-all
//   - Cache hit/miss per node
// ================================================

// Lokasi node CDN yang disimulasikan
const CDN_NODES = [
  { id: 'SUB', name: 'Surabaya',      region: 'Asia Tenggara',  latencyMs: 8  },
  { id: 'KUL', name: 'Kuala Lumpur',  region: 'Asia Tenggara',  latencyMs: 18 },
  { id: 'BKK', name: 'Bangkok',       region: 'Asia Tenggara',  latencyMs: 25 },
  { id: 'MNL', name: 'Manila',        region: 'Asia Tenggara',  latencyMs: 30 },
  { id: 'SYD', name: 'Sydney',        region: 'Asia Pasifik',   latencyMs: 40 },
  { id: 'AMS', name: 'Amsterdam',     region: 'Eropa',          latencyMs: 130 },
];

// Aturan TTL per tipe konten (detik)
const CACHE_DURATIONS = {
  'image':   86400,  // 1 hari
  'css':     7200,   // 2 jam
  'js':      7200,   // 2 jam
  'html':    600,    // 10 menit
  'api':     30,     // 30 detik
  'font':    604800, // 7 hari
  'default': 600,
};

function computeETag(content) {
  // ETag sederhana: hash dari panjang konten + timestamp bucket
  const str = JSON.stringify(content);
  let h = 0;
  for (let i = 0; i < str.length; i++) { h = (Math.imul(31, h) + str.charCodeAt(i)) | 0; }
  return `"${Math.abs(h).toString(16)}"`;
}

function inferContentType(path) {
  if (/\.(png|jpg|jpeg|gif|webp|svg|ico)$/i.test(path)) return 'image';
  if (/\.css$/i.test(path))  return 'css';
  if (/\.js$/i.test(path))   return 'js';
  if (/\.html?$/i.test(path)) return 'html';
  if (/\.woff2?$/i.test(path)) return 'font';
  if (/^\/api\//i.test(path)) return 'api';
  return 'default';
}

class CDNNetwork {
  constructor() {
    // nodeCache: Map<nodeId, Map<url, { body, etag, contentType, ttl, expiresAt, tags, hits }>>
    this.nodeCache = new Map(CDN_NODES.map(n => [n.id, new Map()]));

    // Sumber konten di origin server
    this.origin = new Map([
      ['/assets/logo.png',        { body: { type: 'image', src: 'logo.png',        size: '14KB'  }, contentType: 'image' }],
      ['/assets/hero.jpg',        { body: { type: 'image', src: 'hero.jpg',        size: '310KB' }, contentType: 'image' }],
      ['/css/main.css',           { body: { type: 'css',   rules: 210,             minified: true }, contentType: 'css' }],
      ['/js/bundle.js',           { body: { type: 'js',    modules: 52,            bundled: true  }, contentType: 'js'  }],
      ['/api/books',              { body: { type: 'api',   data: [{ id: 1, title: 'Clean Code' }] }, contentType: 'api' }],
      ['/api/announcements',      { body: { type: 'api',   data: [{ id: 1, msg: 'Sale 20%' }] },    contentType: 'api' }],
      ['/fonts/inter.woff2',      { body: { type: 'font',  family: 'Inter', weight: 400 },           contentType: 'font'}],
    ]);

    this.stats = {
      totalRequests:  0,
      nodeHits:       0,
      originRequests: 0,
      invalidations:  0,
      purges:         0,
      byNode: Object.fromEntries(CDN_NODES.map(n => [n.id, { hits: 0, misses: 0, requests: 0 }])),
    };
  }

  // ── Request flow ──────────────────────────────
  /**
   * Simulate a user request routed to the nearest edge.
   * @param {string} url      - URL resource
   * @param {string} nodeId   - ID node CDN (default: SUB)
   * @param {string} ifNoneMatch - ETag dari klien
   */
  async request(url, nodeId = 'SUB', ifNoneMatch = null) {
    const node = CDN_NODES.find(n => n.id === nodeId);
    if (!node) throw new Error(`Unknown CDN node: ${nodeId}`);

    this.stats.totalRequests++;
    this.stats.byNode[nodeId].requests++;

    const nodeStore = this.nodeCache.get(nodeId);
    const cached    = nodeStore.get(url);
    const now       = Date.now();

    // ── Cache HIT ──
    if (cached && cached.expiresAt > now) {
      this.stats.nodeHits++;
      this.stats.byNode[nodeId].hits++;
      cached.hits++;

      // 304 Not Modified
      if (ifNoneMatch && ifNoneMatch === cached.etag) {
        return {
          status:       304,
          source:       'CDN_NODE',
          node:         node.name,
          url,
          etag:         cached.etag,
          latency:      `${node.latencyMs}ms`,
          cacheStatus:  'HIT',
          remainingTtl: `${Math.ceil((cached.expiresAt - now) / 1000)}s`,
        };
      }

      return {
        status:       200,
        source:       'CDN_NODE',
        node:         node.name,
        url,
        body:         cached.body,
        contentType:  cached.contentType,
        etag:         cached.etag,
        latency:      `${node.latencyMs}ms`,
        cacheStatus:  'HIT',
        cacheHits:    cached.hits,
        remainingTtl: `${Math.ceil((cached.expiresAt - now) / 1000)}s`,
        headers: {
          'Cache-Control': `public, max-age=${CACHE_DURATIONS[cached.contentType] || CACHE_DURATIONS.default}`,
          'ETag':          cached.etag,
          'X-Cache':       'HIT',
          'X-Node':        node.name,
        },
      };
    }

    // ── Cache MISS → ambil dari origin ──
    this.stats.originRequests++;
    this.stats.byNode[nodeId].misses++;

    // Simulate origin latency (150–300 ms)
    const originLatency = Math.floor(Math.random() * 150) + 150;
    await new Promise(r => setTimeout(r, originLatency));

    const resource    = this.origin.get(url);
    const body        = resource ? resource.body : { error: 'Not Found', url };
    const contentType = resource ? resource.contentType : 'default';
    const ttl         = CACHE_DURATIONS[contentType] || CACHE_DURATIONS.default;
    const etag        = computeETag(body);

    if (resource) {
      // Simpan ke cache node
      nodeStore.set(url, {
        body, contentType, etag,
        ttl,
        expiresAt: now + ttl * 1000,
        tags:      [contentType, url],
        hits:      0,
        cachedAt:  new Date().toISOString(),
      });
    }

    return {
      status:       resource ? 200 : 404,
      source:       'ORIGIN',
      node:         node.name,
      url,
      body,
      contentType,
      etag,
      latency:      `${node.latencyMs + originLatency}ms (node: ${node.latencyMs}ms + origin: ${originLatency}ms)`,
      cacheStatus:  'MISS',
      headers: {
        'Cache-Control': `public, max-age=${ttl}`,
        'ETag':          etag,
        'X-Cache':       'MISS',
        'X-Node':        node.name,
      },
    };
  }

  // ── Upload resource ke origin ─────────────────
  upload(url, body, contentType = 'default') {
    this.origin.set(url, { body, contentType });
    return { message: 'Resource berhasil diunggah ke origin', url, contentType };
  }

  // ── Invalidasi ────────────────────────────────
  invalidateUrl(url) {
    let count = 0;
    for (const store of this.nodeCache.values()) {
      if (store.delete(url)) count++;
    }
    this.stats.invalidations++;
    return { invalidated: url, nodesCleared: count };
  }

  invalidateByTag(tag) {
    let count = 0;
    for (const store of this.nodeCache.values()) {
      for (const [url, item] of store) {
        if (item.tags && item.tags.includes(tag)) { store.delete(url); count++; }
      }
    }
    this.stats.invalidations++;
    return { tag, urlsInvalidated: count };
  }

  invalidateUrls(urls) {
    return urls.map(u => this.invalidateUrl(u));
  }

  purgeAll() {
    for (const store of this.nodeCache.values()) store.clear();
    this.stats.purges++;
    return { message: 'Semua cache node CDN telah dibersihkan', nodesCleared: CDN_NODES.length };
  }

  // ── Stats ─────────────────────────────────────
  getStats() {
    const total  = this.stats.totalRequests;
    const byNode = CDN_NODES.map(n => {
      const s = this.stats.byNode[n.id];
      const t = s.hits + s.misses;
      return {
        node:       n.name,
        id:         n.id,
        region:     n.region,
        latency:    `${n.latencyMs}ms`,
        cachedUrls: this.nodeCache.get(n.id).size,
        requests:   s.requests,
        hits:       s.hits,
        misses:     s.misses,
        hitRate:    t > 0 ? `${((s.hits / t) * 100).toFixed(2)}%` : '0%',
      };
    });
    return {
      totalRequests:   total,
      nodeHits:        this.stats.nodeHits,
      originRequests:  this.stats.originRequests,
      overallHitRate:  total > 0 ? `${((this.stats.nodeHits / total) * 100).toFixed(2)}%` : '0%',
      invalidations:   this.stats.invalidations,
      purges:          this.stats.purges,
      byNode,
    };
  }

  getEdges() {
    return CDN_NODES.map(n => ({
      ...n,
      status:     'ONLINE',
      cachedUrls: this.nodeCache.get(n.id).size,
    }));
  }

  resetStats() {
    this.stats = {
      totalRequests: 0, nodeHits: 0, originRequests: 0, invalidations: 0, purges: 0,
      byNode: Object.fromEntries(CDN_NODES.map(n => [n.id, { hits: 0, misses: 0, requests: 0 }])),
    };
  }
}

module.exports = new CDNNetwork();
