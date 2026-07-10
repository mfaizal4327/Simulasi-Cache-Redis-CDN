# Caching Simulation API

> **Tugas Mata Kuliah: Scalable Systems**
> Simulasi lengkap konsep Caching — Redis, Memcached, CDN, Cache Strategies, dan Eviction Policies menggunakan Node.js + Express.

---

## Daftar Isi

1. [Latar Belakang](#latar-belakang)
2. [Konsep Caching](#konsep-caching)
   - [Apa itu Cache?](#apa-itu-cache)
   - [Cache Strategies](#cache-strategies)
   - [Redis vs Memcached](#redis-vs-memcached)
   - [CDN](#cdn-content-delivery-network)
   - [Eviction Policies](#eviction-policies)
   - [Cache Invalidation](#cache-invalidation)
3. [Struktur Proyek](#struktur-proyek)
4. [Teknologi](#teknologi)
5. [Cara Menjalankan](#cara-menjalankan)
6. [API Endpoints](#api-endpoints)
7. [Testing dengan Postman](#testing-dengan-postman)
8. [Contoh Output](#contoh-output)

---

## Latar Belakang

Caching adalah teknik menyimpan salinan data di tempat yang lebih cepat diakses (memory) dibandingkan sumber aslinya (database/disk/jaringan). Dengan caching yang tepat, sistem dapat:

- Mengurangi latency response dari **~150ms (database)** menjadi **< 1ms (cache)**
- Mengurangi beban database hingga **90%+**
- Meningkatkan throughput sistem secara signifikan
- Menjaga availability saat database mengalami spike traffic

Proyek ini mensimulasikan berbagai strategi dan implementasi caching **tanpa memerlukan instalasi Redis atau Memcached sungguhan** — semua berjalan in-memory di Node.js.

---

## Konsep Caching

### Apa itu Cache?

Cache adalah penyimpanan data sementara yang:
- Berada lebih dekat ke aplikasi (RAM vs Disk)
- Memiliki akses jauh lebih cepat dari sumber asli
- Menyimpan data yang sering diakses atau mahal untuk dikomputasi

```
Tanpa Cache:  Client → App → Database (50-200ms) → App → Client
Dengan Cache: Client → App → Cache (< 1ms) → App → Client
              (Database hanya dikonsultasi saat cache MISS)
```

```mermaid
flowchart TD
    subgraph NO [Tanpa Cache - 50 to 200ms per request]
        direction LR
        A1[App Server] -->|query setiap request| DB1[(Database)]
    end

    subgraph WITH [Dengan Cache - 0ms jika HIT]
        direction LR
        A2[App Server] -->|1. cek| CH[(Cache)]
        CH -->|HIT - return data instan| A2
        CH -->|MISS| DB2[(Database)]
        DB2 -->|data| A2
        A2 -->|populate cache| CH
    end

    style CH fill:#22c55e,color:#fff
    style DB1 fill:#ef4444,color:#fff
    style DB2 fill:#f59e0b,color:#fff
```

---

### Cache Strategies

#### 1. Cache-Aside (Lazy Loading)

Aplikasi bertanggung jawab mengelola cache secara manual.

```mermaid
sequenceDiagram
    participant C as Client
    participant A as App
    participant CH as Cache (Redis)
    participant DB as Database

    Note over C,DB: READ — Cache HIT
    C->>A: GET /products/1
    A->>CH: GET product:1
    CH-->>A: ✅ HIT — return data (0ms)
    A-->>C: 200 OK (cepat)

    Note over C,DB: READ — Cache MISS
    C->>A: GET /products/1
    A->>CH: GET product:1
    CH-->>A: ❌ MISS — null
    A->>DB: SELECT * WHERE id=1
    DB-->>A: data (~150ms)
    A->>CH: SET product:1 (TTL 60s)
    A-->>C: 200 OK

    Note over C,DB: WRITE — Invalidation
    C->>A: PUT /products/1
    A->>DB: UPDATE products
    DB-->>A: OK
    A->>CH: DEL product:1
    A-->>C: 200 OK (cache diinvalidasi)
```

**Keuntungan:** Hanya data yang benar-benar diminta yang di-cache (hemat memory)
**Kekurangan:** Cache miss pertama selalu lambat (cold start), risiko race condition

**Endpoint:** `GET /api/strategies/cache-aside/products/:id`

---

#### 2. Write-Through

Setiap operasi tulis dilakukan ke cache DAN database secara bersamaan.

```mermaid
sequenceDiagram
    participant C as Client
    participant A as App
    participant CH as Cache (Redis)
    participant DB as Database

    Note over C,DB: WRITE — Write-Through
    C->>A: POST /products (create)
    A->>DB: INSERT INTO products
    DB-->>A: OK (~100ms)
    A->>CH: SET product:id (langsung)
    CH-->>A: OK
    A-->>C: 201 Created

    Note over C,DB: READ — Selalu HIT setelah write
    C->>A: GET /products/id
    A->>CH: GET product:id
    CH-->>A: ✅ HIT — data konsisten
    A-->>C: 200 OK (0ms)
```

**Keuntungan:** Cache selalu konsisten dengan database
**Kekurangan:** Setiap write lebih lambat (2 round-trip), menulis data yang mungkin tidak pernah dibaca

**Endpoint:** `POST /api/strategies/write-through/products`

---

#### 3. Write-Behind (Write-Back)

Tulis ke cache langsung return ke client, database ditulis secara asynchronous melalui queue.

```mermaid
sequenceDiagram
    participant C as Client
    participant A as App
    participant CH as Cache (Redis)
    participant Q as Write Queue
    participant DB as Database

    Note over C,DB: WRITE — Langsung return, DB async
    C->>A: POST /products
    A->>CH: SET product (0ms)
    A->>Q: enqueue DB write
    A-->>C: 201 Created (< 1ms) ⚡

    Note over Q,DB: Background: Queue flush ke DB (setiap 5 detik)
    Q->>DB: INSERT INTO products
    DB-->>Q: OK (~150ms)
    Note over Q: flush selesai, queue kosong

    Note over C,DB: Force flush manual
    C->>A: POST /write-behind/flush
    A->>Q: drain queue now
    Q->>DB: batch INSERT
    DB-->>Q: OK
    A-->>C: flush result
```

**Keuntungan:** Write sangat cepat (non-blocking), throughput tinggi
**Kekurangan:** Risiko kehilangan data jika server crash sebelum flush ke DB

**Endpoint:** `POST /api/strategies/write-behind/products`

---

#### 4. Read-Through

Cache layer bertindak sebagai proxy — aplikasi hanya berbicara ke cache, dan cache yang otomatis load dari DB saat miss.

```
READ:
  App → Cache Layer
         ├── HIT  → return dari cache
         └── MISS → Cache Layer otomatis query DB → isi cache → return

(Aplikasi tidak perlu tahu tentang database)
```

**Keuntungan:** Logika cache tersembunyi dari aplikasi (separation of concerns)
**Kekurangan:** Data awal selalu cold miss, memerlukan cache library yang mendukung

**Perbedaan dengan Cache-Aside:**
| | Cache-Aside | Read-Through |
|--|--|--|
| Siapa yang isi cache saat miss? | Aplikasi | Cache layer otomatis |
| Coupling | Tinggi (app tahu DB) | Rendah (app hanya tahu cache) |

**Endpoint:** `GET /api/strategies/read-through/products/:id`

---

### Perbandingan 4 Strategi

```mermaid
flowchart TD
    subgraph CA [1 - Cache-Aside]
        CA1[App] -- cek --> CA2[(Cache)]
        CA2 -- MISS --> CA3[(DB)]
        CA3 -- data --> CA1
        CA1 -- populate --> CA2
    end

    subgraph WT [2 - Write-Through]
        WT1[App] -- write --> WT2[(Cache)]
        WT1 -- write --> WT3[(DB)]
    end

    subgraph WB [3 - Write-Behind]
        WB1[App] -- write --> WB2[(Cache)]
        WB2 -. async queue .-> WB3[(DB)]
    end

    subgraph RT [4 - Read-Through]
        RT1[App] -- read --> RT2[Cache Layer]
        RT2 -- MISS auto load --> RT3[(DB)]
        RT3 -- data --> RT2
        RT2 -- return --> RT1
    end

    style CA2 fill:#22c55e,color:#fff
    style WT2 fill:#22c55e,color:#fff
    style WB2 fill:#22c55e,color:#fff
    style RT2 fill:#22c55e,color:#fff
```

---

### Redis vs Memcached

Keduanya adalah in-memory key-value store, tetapi memiliki perbedaan signifikan:

| Fitur | Redis | Memcached |
|-------|-------|-----------|
| **Tipe Data** | String, Hash, List, Set, Sorted Set | String only |
| **Persistensi** | Ada (RDB + AOF) | Tidak ada |
| **TTL** | Per key | Per item |
| **CAS (Optimistic Lock)** | Tidak built-in | Ya (Check-And-Set) |
| **Pub/Sub** | Ya | Tidak |
| **Clustering** | Native | Client-side sharding |
| **Max Value Size** | 512 MB | 1 MB |
| **Threading** | Single-threaded | Multi-threaded |
| **Cocok untuk** | Kompleks, session, leaderboard, queue | Sederhana, high-throughput caching |

#### Redis Data Structures dalam simulasi ini:
- **String** — `SET/GET/INCR/TTL` untuk simple caching dan counter
- **Hash** — `HSET/HGETALL` untuk menyimpan object (session data)
- **List** — `LPUSH/LRANGE` untuk queue / recent items
- **Set** — `SADD/SMEMBERS` untuk tag, unique items
- **Sorted Set** — `ZADD/ZRANGE` untuk leaderboard / ranking

#### Memcached Commands dalam simulasi ini:
- **set/get/delete** — operasi dasar
- **add** — simpan hanya jika key belum ada
- **replace** — update hanya jika key sudah ada
- **cas (Check-And-Set)** — update dengan optimistic locking untuk menghindari race condition
- **append/prepend** — tambah string ke value
- **incr/decr** — increment/decrement nilai numerik

---

### CDN (Content Delivery Network)

CDN adalah jaringan server yang tersebar secara geografis untuk menyajikan konten lebih cepat ke pengguna berdasarkan lokasi mereka.

```mermaid
flowchart LR
    U1([User Jakarta]) --> JKT
    U2([User Singapore]) --> SIN
    U3([User Virginia]) --> IAD

    subgraph EDGES [CDN Edge Servers]
        JKT[Jakarta 5ms]
        SIN[Singapore 15ms]
        TYO[Tokyo 20ms]
        SYD[Sydney 35ms]
        FRA[Frankfurt 120ms]
        IAD[Virginia 180ms]
    end

    JKT <-->|MISS fetch and cache| ORG
    SIN <-->|MISS fetch and cache| ORG
    IAD <-->|MISS fetch and cache| ORG

    ORG([Origin Server 150-300ms])

    style ORG fill:#6366f1,color:#fff
    style JKT fill:#22c55e,color:#fff
    style SIN fill:#22c55e,color:#fff
    style IAD fill:#f59e0b,color:#fff
```

```mermaid
sequenceDiagram
    participant U as User (Jakarta)
    participant E as Edge JKT
    participant O as Origin Server

    Note over U,O: Request 1 — MISS
    U->>E: GET /images/logo.png
    E->>O: fetch (150-300ms)
    O-->>E: data + cache di edge
    E-->>U: 200 OK (~300ms total)

    Note over U,O: Request 2 — HIT
    U->>E: GET /images/logo.png
    E-->>U: ✅ 200 OK (5ms dari edge) ⚡

    Note over U,O: Invalidation
    U->>E: POST /cdn/invalidate
    E->>E: hapus cache
    Note over U,O: Request 3 — MISS lagi
    U->>E: GET /images/logo.png
    E->>O: fetch lagi
```

**Edge Locations dalam simulasi:**

| ID | Kota | Region | Latency ke Client |
|----|------|--------|------------------|
| JKT | Jakarta | Asia Pacific | 5ms |
| SIN | Singapore | Asia Pacific | 15ms |
| TYO | Tokyo | Asia Pacific | 20ms |
| SYD | Sydney | Asia Pacific | 35ms |
| FRA | Frankfurt | Europe | 120ms |
| IAD | Virginia | North America | 180ms |

**TTL per Content-Type:**
| Type | TTL | Alasan |
|------|-----|--------|
| Image | 86400s (1 hari) | Jarang berubah |
| CSS/JS | 3600s (1 jam) | Mungkin di-update |
| HTML | 300s (5 menit) | Sering berubah |
| API | 60s (1 menit) | Data dinamis |
| Font | 604800s (7 hari) | Hampir tidak pernah berubah |

**Cache Invalidation di CDN:**
- **Per URL** — hapus satu resource dari semua edge
- **Per Tag** — hapus semua resource dengan tag tertentu (misal: semua gambar)
- **Purge All** — bersihkan seluruh edge cache

---

### Eviction Policies

Ketika cache penuh, sistem harus memilih item mana yang dihapus. Inilah eviction policy:

#### LRU (Least Recently Used)
Hapus item yang **paling lama tidak diakses**.

```
State awal: [A, B, C, D, E] (kapasitas 5)
GET B → B pindah ke posisi MRU: [A, C, D, E, B]
GET D → D pindah ke posisi MRU: [A, C, E, B, D]
SET F → A dievict (paling lama tidak diakses): [C, E, B, D, F]
```

```mermaid
flowchart LR
    subgraph BEFORE [Sebelum SET F - kapasitas 5]
        direction LR
        A1[A - LRU] --> B1[C] --> C1[E] --> D1[B] --> E1[D - MRU]
    end
    subgraph AFTER [Setelah SET F - A dievict]
        direction LR
        A2[C] --> B2[E] --> C2[B] --> D2[D] --> E2[F - MRU]
    end
    BEFORE -->|SET F| AFTER
    style A1 fill:#ef4444,color:#fff
    style E2 fill:#22c55e,color:#fff
```

**Cocok untuk:** Data yang akses terbaru = kemungkinan diakses lagi (temporal locality)

#### LFU (Least Frequently Used)
Hapus item yang **paling jarang diakses** (berdasarkan jumlah akses).

```
Frekuensi: A=4, B=3, C=2, D=1, E=1
SET F → D atau E dievict (frekuensi terendah)
```

```mermaid
flowchart LR
    subgraph FREQ [Frekuensi Akses - urutan terendah ke tertinggi]
        direction LR
        D1[D freq=1 EVICT] --> E1[E freq=1] --> C1[C freq=2] --> B1[B freq=3] --> A1[A freq=4]
    end
    FREQ -->|SET F evict D| RESULT[Cache setelah: E C B A F]
    style D1 fill:#ef4444,color:#fff
    style A1 fill:#22c55e,color:#fff
```

**Cocok untuk:** Data populer yang harus tetap di cache (popularity-based)

#### FIFO (First In, First Out)
Hapus item yang **pertama kali masuk**, terlepas dari seberapa sering diakses.

```
State: [A(masuk ke-1), B(masuk ke-2), C, D, E]
GET E berkali-kali → tidak mempengaruhi urutan
SET F → A dievict (masuk pertama)
```

```mermaid
flowchart LR
    subgraph QUEUE [Antrian FIFO - kapasitas 5]
        direction LR
        A1[A - 1st in EVICT] --> B1[B] --> C1[C] --> D1[D] --> E1[E - last in]
    end
    QUEUE -->|SET F| OUT[F masuk - A keluar walau E diakses 100x]
    style A1 fill:#ef4444,color:#fff
```

**Cocok untuk:** Implementasi sederhana, data dengan masa aktif tetap

#### TTL (Time To Live)
Item **kedaluwarsa otomatis** setelah waktu TTL habis.

```
SET flash:sale "50% OFF" TTL=5s
GET flash:sale  → "50% OFF" (masih valid)
[5 detik berlalu]
GET flash:sale  → null (expired)
```

```mermaid
flowchart LR
    subgraph T1 [flash:sale - TTL 5 detik]
        direction LR
        s1[SET t=0] --> v1[VALID 0s to 5s] --> e1[EXPIRED setelah 5s]
    end
    subgraph T2 [session:token - TTL 30 detik]
        direction LR
        s2[SET t=0] --> v2[VALID 0s to 30s] --> e2[EXPIRED setelah 30s]
    end
    subgraph T3 [permanent - TTL 0]
        direction LR
        s3[SET t=0] --> v3[VALID selamanya]
    end
    style v1 fill:#22c55e,color:#fff
    style e1 fill:#ef4444,color:#fff
    style v2 fill:#22c55e,color:#fff
    style e2 fill:#ef4444,color:#fff
    style v3 fill:#22c55e,color:#fff
```

**Cocok untuk:** Data yang memiliki masa berlaku alami (session, token, promo)

---

### Cache Invalidation

Cache invalidation adalah proses menghapus atau memperbarui entri cache ketika data sumber berubah. Ini adalah salah satu masalah **paling sulit** dalam sistem terdistribusi.

**Strategi invalidasi dalam simulasi ini:**

1. **Delete on Write** (Cache-Aside) — cache dihapus saat data di-update/delete di DB
2. **Update on Write** (Write-Through) — cache diperbarui bersamaan dengan DB
3. **TTL-based** — cache otomatis kedaluwarsa setelah waktu tertentu
4. **Tag-based** (CDN) — invalidasi semua resource dengan tag tertentu sekaligus
5. **Purge All** (CDN) — bersihkan semua cache saat deploy besar

---

## Struktur Proyek

```
caching-simulation/
├── src/
│   ├── app.js                          # Entry point Express server
│   ├── data/
│   │   └── mockDatabase.js             # Simulasi database (delay 50-200ms)
│   ├── simulations/
│   │   ├── RedisSimulation.js          # Redis: String/Hash/List/Set/ZSet/TTL
│   │   ├── MemcachedSimulation.js      # Memcached: set/get/cas/incr/append
│   │   ├── CDNSimulation.js            # CDN: 6 edge nodes, ETag, invalidation
│   │   └── EvictionStrategies.js       # LRU, LFU, FIFO, TTL implementations
│   ├── strategies/
│   │   ├── CacheAside.js               # Cache-Aside pattern
│   │   ├── WriteThrough.js             # Write-Through pattern
│   │   ├── WriteBehind.js              # Write-Behind dengan async queue
│   │   └── ReadThrough.js              # Read-Through transparent layer
│   └── routes/
│       ├── cacheStrategyRoutes.js      # /api/strategies/*
│       ├── redisRoutes.js              # /api/redis/*
│       ├── memcachedRoutes.js          # /api/memcached/*
│       ├── cdnRoutes.js                # /api/cdn/*
│       ├── evictionRoutes.js           # /api/eviction/*
│       └── statsRoutes.js              # /api/stats/*
├── postman_collection.json             # Collection Postman siap import
├── package.json
├── .env
├── .gitignore
└── README.md
```

---

## Teknologi

| Teknologi | Kegunaan |
|-----------|----------|
| **Node.js** | Runtime JavaScript server-side |
| **Express.js** | Web framework untuk REST API |
| **Morgan** | HTTP request logger |
| **CORS** | Cross-Origin Resource Sharing |
| **dotenv** | Environment variable management |
| **uuid** | Generate unique ID untuk produk baru |
| **nodemon** | Auto-reload saat development |

> Semua simulasi cache berjalan **in-memory** menggunakan JavaScript Map/Set — tidak memerlukan instalasi Redis atau Memcached sungguhan.

---

## Cara Menjalankan

### Prasyarat

- **Node.js** versi 16 atau lebih baru
- **npm** (sudah termasuk dengan Node.js)
- **Postman** untuk testing API

Cek instalasi:
```bash
node --version   # harus >= 16.x
npm --version
```

### Langkah Instalasi

**1. Clone repository**
```bash
git clone https://github.com/USERNAME/caching-simulation.git
cd caching-simulation
```

**2. Install dependencies**
```bash
npm install
```

**3. Konfigurasi environment** (opsional, sudah ada default)
```bash
# File .env sudah tersedia, isi default:
PORT=3000
NODE_ENV=development
```

**4. Jalankan server**
```bash
# Mode production
npm start

# Mode development (auto-reload saat file berubah)
npm run dev
```

**5. Verifikasi server berjalan**

Buka browser atau Postman, akses:
```
http://localhost:3000/
```

Response yang diharapkan:
```json
{
  "title": "Caching Simulation API",
  "description": "Simulasi lengkap: Redis, Memcached, CDN, Cache Strategies, Eviction Policies",
  "version": "1.0.0",
  ...
}
```

---

## API Endpoints

Base URL: `http://localhost:3000`

### Cache Strategies `/api/strategies`

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| GET | `/api/strategies` | Daftar semua strategi |
| GET | `/api/strategies/cache-aside/products` | Get semua produk (Cache-Aside) |
| GET | `/api/strategies/cache-aside/products/:id` | Get produk by ID |
| POST | `/api/strategies/cache-aside/products` | Buat produk baru |
| PUT | `/api/strategies/cache-aside/products/:id` | Update + invalidate cache |
| DELETE | `/api/strategies/cache-aside/products/:id` | Hapus + invalidate cache |
| GET | `/api/strategies/write-through/products` | Get produk (Write-Through) |
| POST | `/api/strategies/write-through/products` | Buat produk (tulis ke cache + DB) |
| PUT | `/api/strategies/write-through/products/:id` | Update (Write-Through) |
| POST | `/api/strategies/write-behind/products` | Buat produk (cache dulu, DB async) |
| GET | `/api/strategies/write-behind/queue` | Lihat antrian pending DB write |
| POST | `/api/strategies/write-behind/flush` | Force flush queue ke DB |
| GET | `/api/strategies/read-through/products/:id` | Get produk (Read-Through) |
| GET | `/api/strategies/read-through/users/:id` | Get user (Read-Through) |
| DELETE | `/api/strategies/read-through/invalidate` | Invalidate cache key |
| GET | `/api/strategies/read-through/stats` | Statistik Read-Through |

### Redis `/api/redis`

| Method | Endpoint | Body | Deskripsi |
|--------|----------|------|-----------|
| GET | `/api/redis/info` | — | Info & statistik Redis |
| GET | `/api/redis/dbsize` | — | Jumlah key aktif |
| POST | `/api/redis/set` | `{ key, value, ex? }` | SET key value |
| GET | `/api/redis/get/:key` | — | GET key |
| DELETE | `/api/redis/del/:key` | — | DEL key |
| POST | `/api/redis/expire` | `{ key, seconds }` | Set TTL pada key |
| GET | `/api/redis/ttl/:key` | — | Sisa waktu TTL |
| GET | `/api/redis/keys` | `?pattern=*` | KEYS pattern |
| POST | `/api/redis/mset` | `{ pairs: {...} }` | Set banyak key sekaligus |
| POST | `/api/redis/mget` | `{ keys: [...] }` | Get banyak key sekaligus |
| POST | `/api/redis/incr` | `{ key }` | Increment counter |
| POST | `/api/redis/decr` | `{ key }` | Decrement counter |
| POST | `/api/redis/incrby` | `{ key, amount }` | Increment by amount |
| POST | `/api/redis/append` | `{ key, value }` | Append string |
| POST | `/api/redis/hset` | `{ key, fields: {...} }` | Set hash fields |
| GET | `/api/redis/hgetall/:key` | — | Get semua hash fields |
| GET | `/api/redis/hget/:key/:field` | — | Get satu hash field |
| GET | `/api/redis/hkeys/:key` | — | Daftar field names |
| POST | `/api/redis/lpush` | `{ key, values: [...] }` | Push ke head list |
| POST | `/api/redis/rpush` | `{ key, values: [...] }` | Push ke tail list |
| GET | `/api/redis/lrange/:key` | `?start=0&stop=-1` | Range dari list |
| POST | `/api/redis/sadd` | `{ key, members: [...] }` | Add ke Set |
| GET | `/api/redis/smembers/:key` | — | Semua anggota Set |
| POST | `/api/redis/zadd` | `{ key, members: [{score,member}] }` | Add ke Sorted Set |
| GET | `/api/redis/zrange/:key` | `?start=0&stop=-1` | Range Sorted Set |
| POST | `/api/redis/flush` | — | FLUSHDB |

### Memcached `/api/memcached`

| Method | Endpoint | Body | Deskripsi |
|--------|----------|------|-----------|
| GET | `/api/memcached/stats` | — | Statistik Memcached |
| POST | `/api/memcached/set` | `{ key, value, ttl?, flags? }` | Simpan item |
| GET | `/api/memcached/get/:key` | — | Ambil item |
| GET | `/api/memcached/gets/:key` | — | Ambil item + CAS token |
| DELETE | `/api/memcached/delete/:key` | — | Hapus item |
| POST | `/api/memcached/add` | `{ key, value, ttl? }` | Simpan jika belum ada |
| POST | `/api/memcached/replace` | `{ key, value, ttl? }` | Update jika sudah ada |
| POST | `/api/memcached/cas` | `{ key, value, ttl, casToken }` | Check-And-Set |
| POST | `/api/memcached/append` | `{ key, value }` | Tambah di akhir |
| POST | `/api/memcached/prepend` | `{ key, value }` | Tambah di awal |
| POST | `/api/memcached/incr` | `{ key, amount? }` | Increment nilai |
| POST | `/api/memcached/decr` | `{ key, amount? }` | Decrement nilai |
| POST | `/api/memcached/flush` | — | Hapus semua item |

### CDN `/api/cdn`

| Method | Endpoint | Params/Body | Deskripsi |
|--------|----------|-------------|-----------|
| GET | `/api/cdn/edges` | — | Status semua edge server |
| GET | `/api/cdn/resource` | `?url=/path&edge=JKT` | Request resource via CDN |
| POST | `/api/cdn/upload` | `{ url, body, contentType? }` | Upload ke origin server |
| POST | `/api/cdn/invalidate` | `{ url }` atau `{ tag }` atau `{ urls:[] }` | Invalidasi cache |
| POST | `/api/cdn/purge` | — | Purge seluruh CDN cache |
| GET | `/api/cdn/stats` | — | Statistik CDN |

**Edge IDs:** `JKT` · `SIN` · `TYO` · `SYD` · `FRA` · `IAD`

### Eviction `/api/eviction`

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| GET | `/api/eviction/lru/demo` | Demo otomatis LRU eviction |
| POST | `/api/eviction/lru/set` | `{ key, value }` — set item |
| GET | `/api/eviction/lru/get/:key` | Get item (update recency) |
| GET | `/api/eviction/lru/inspect` | Lihat urutan MRU→LRU |
| GET | `/api/eviction/lfu/demo` | Demo otomatis LFU eviction |
| POST | `/api/eviction/lfu/set` | Set item |
| GET | `/api/eviction/lfu/get/:key` | Get item (update frequency) |
| GET | `/api/eviction/lfu/inspect` | Lihat frekuensi akses |
| GET | `/api/eviction/fifo/demo` | Demo otomatis FIFO eviction |
| GET | `/api/eviction/ttl/demo` | Demo TTL expiry |
| POST | `/api/eviction/ttl/set` | `{ key, value, ttl? }` — set dengan TTL |
| GET | `/api/eviction/ttl/get/:key` | Get item (expired = null) |
| GET | `/api/eviction/ttl/list` | List semua item + sisa TTL |
| DELETE | `/api/eviction/all/clear` | Reset semua eviction cache |

### Stats `/api/stats`

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| GET | `/api/stats` | Dashboard semua sistem cache |
| GET | `/api/stats/redis` | Detail Redis stats |
| GET | `/api/stats/memcached` | Detail Memcached stats |
| GET | `/api/stats/cdn` | Detail CDN stats |
| GET | `/api/stats/eviction` | Detail Eviction stats |
| GET | `/api/stats/comparison` | Perbandingan side-by-side semua sistem |
| POST | `/api/stats/reset` | Reset semua stats & cache |

---

## Screenshots API Testing

> Jalankan server dengan `npm start`, lalu buka Postman → ambil screenshot → simpan ke folder `screenshots/`.

---

### Screenshot 1 — Cache-Aside: MISS vs HIT

**Endpoint:** `GET http://localhost:3000/api/strategies/cache-aside/products/1`

Kirim **2 kali** berturut-turut dan bandingkan hasilnya:

![Cache MISS - pertama kali, data dari database ~150ms](screenshots/01-cache-miss.png)

![Cache HIT - kedua kali, data dari cache 0ms](screenshots/02-cache-hit.png)

> Yang harus terlihat: `"source"` berubah dari `"DATABASE"` → `"CACHE"`, dan `"latency"` turun dari **~150ms** → **0ms**.

```
Request 1: source=DATABASE  cacheStatus=MISS  latency=152ms
Request 2: source=CACHE     cacheStatus=HIT   latency=0ms
```

---

### Screenshot 2 — Write-Behind: Instant Write + Async Queue

**Endpoint:** `POST http://localhost:3000/api/strategies/write-behind/products`

Body:
```json
{
  "name": "Gaming Chair",
  "price": 3500000,
  "category": "Furniture",
  "stock": 10,
  "brand": "ComfortPro"
}
```

![Write-Behind: response instan < 1ms, DB ditulis async](screenshots/03-write-behind.png)

Lanjut cek queue:

**Endpoint:** `GET http://localhost:3000/api/strategies/write-behind/queue`

![Write-Behind Queue: item pending menunggu flush ke DB](screenshots/04-write-behind-queue.png)

> Yang harus terlihat: `"latency": "0ms"` dan `"queueSize": 1` — DB belum ditulis, masih di queue.

---

### Screenshot 3 — CDN: Edge Cache MISS dan HIT

**Endpoint:** `GET http://localhost:3000/api/cdn/resource?url=/images/logo.png&edge=SIN`

Kirim **2 kali** ke edge Singapore dan bandingkan:

![CDN MISS - fetch dari origin server ~220ms](screenshots/05-cdn-miss.png)

![CDN HIT - dari edge Singapore hanya 15ms](screenshots/06-cdn-hit.png)

> Yang harus terlihat: `"source"` berubah dari `"ORIGIN"` → `"CDN_EDGE"`, latency turun drastis.

```
Request 1: source=ORIGIN   cacheStatus=MISS  latency=227ms
Request 2: source=CDN_EDGE cacheStatus=HIT   latency=15ms
```

---

### Screenshot 4 — LRU Eviction Demo

**Endpoint:** `GET http://localhost:3000/api/eviction/lru/demo`

![LRU Demo: A dievict karena paling lama tidak diakses](screenshots/07-lru-demo.png)

> Yang harus terlihat di `operationLog`: A,B,C,D,E diisi → B dan D di-GET → F masuk → **A dievict** (bukan B atau D yang diakses).

---

### Screenshot 5 — Stats Comparison

**Endpoint:** `GET http://localhost:3000/api/stats/comparison`

![Stats Comparison: perbandingan Redis vs Memcached vs CDN](screenshots/08-stats-comparison.png)

> Menampilkan hit rate, total operasi, dan fitur masing-masing sistem cache secara side-by-side.

---

> **Cara simpan screenshot:**
> 1. Di Postman setelah klik **Send**, lihat panel response di bawah
> 2. Tekan `Win + Shift + S` → crop area response
> 3. Simpan ke folder `screenshots/` dengan nama file sesuai di atas
> 4. `git add screenshots/ && git commit -m "docs: add API screenshots"`

---

## Testing dengan Postman

### Import Collection

1. Buka aplikasi **Postman**
2. Klik tombol **Import** (pojok kiri atas)
3. Pilih tab **File** → klik **Upload Files**
4. Pilih file `postman_collection.json`
5. Klik **Import**
6. Collection **"Caching Simulation API"** akan muncul di sidebar

### Skenario Testing yang Direkomendasikan

---

#### Skenario 1: Cache Hit vs Miss

Tujuan: Buktikan cache mempercepat response secara signifikan.

```
1. POST /api/stats/reset          → reset semua stats

2. GET /api/strategies/cache-aside/products/1
   → source: "DATABASE", cacheStatus: "MISS", latency: ~150ms

3. GET /api/strategies/cache-aside/products/1
   → source: "CACHE", cacheStatus: "HIT", latency: ~0ms

Kesimpulan: Response ke-2 ~150x lebih cepat dari ke-1
```

---

#### Skenario 2: Cache Invalidation (Cache-Aside)

Tujuan: Buktikan cache dihapus otomatis saat data berubah.

```
1. GET /api/strategies/cache-aside/products/1     → HIT (sudah di cache)

2. PUT /api/strategies/cache-aside/products/1
   Body: { "price": 99999, "stock": 5 }
   → invalidated: ["product:1", "products:all"]

3. GET /api/strategies/cache-aside/products/1     → MISS (cache dihapus)
   Data baru sudah tersimpan di cache

4. GET /api/strategies/cache-aside/products/1     → HIT (data baru dari cache)
```

---

#### Skenario 3: Write-Behind Queue

Tujuan: Buktikan write-behind sangat cepat karena DB ditulis async.

```
1. POST /api/strategies/write-behind/products
   Body: { "name": "Test Product", "price": 100000, "category": "Test", "stock": 10, "brand": "TestBrand" }
   → latency: < 1ms, queueSize: 1

2. GET /api/strategies/write-behind/queue
   → lihat item pending di queue belum ke DB

3. POST /api/strategies/write-behind/flush
   → queue di-flush ke DB, lihat hasilnya
```

---

#### Skenario 4: CDN Cache

Tujuan: Simulasikan CDN cache hit di edge server.

```
1. GET /api/cdn/resource?url=/images/logo.png&edge=JKT
   → source: "ORIGIN", latency: ~200ms (fetch dari origin)

2. GET /api/cdn/resource?url=/images/logo.png&edge=JKT
   → source: "CDN_EDGE", latency: ~5ms (dari edge Jakarta)

3. GET /api/cdn/resource?url=/images/logo.png&edge=SIN
   → source: "ORIGIN" lagi (Singapore belum punya cache)

4. POST /api/cdn/invalidate  Body: { "url": "/images/logo.png" }
   → hapus dari semua edge

5. GET /api/cdn/resource?url=/images/logo.png&edge=JKT
   → source: "ORIGIN" lagi (cache sudah diinvalidasi)
```

---

#### Skenario 5: LRU vs LFU Eviction

Tujuan: Buktikan perbedaan item yang dievict antara LRU dan LFU.

```
── LRU ──
GET /api/eviction/lru/demo
→ lihat operationLog:
  - A,B,C,D,E di-SET (cache penuh)
  - B dan D di-GET (jadi MRU)
  - F di-SET → A dievict (paling lama tidak diakses)

── LFU ──
GET /api/eviction/lfu/demo
→ lihat operationLog:
  - A,B,C,D,E di-SET (freq awal = 1)
  - A di-GET 3x (freq=4), B 2x (freq=3), C 1x (freq=2)
  - D dan E tidak diakses (freq=1)
  - F di-SET → D dievict (freq terendah)

Perbedaan: LRU evict A (tidak diakses paling lama),
           LFU evict D (paling jarang diakses)
```

---

#### Skenario 6: TTL Expiry

Tujuan: Buktikan data kedaluwarsa otomatis.

```
1. POST /api/eviction/ttl/set
   Body: { "key": "promo:flash", "value": "DISKON 80%", "ttl": 5 }

2. GET /api/eviction/ttl/get/promo:flash
   → result: "DISKON 80%", remainingSec: 4

3. [Tunggu 6 detik]

4. GET /api/eviction/ttl/get/promo:flash
   → result: null, found: false (expired)
```

---

#### Skenario 7: Memcached CAS (Optimistic Locking)

Tujuan: Simulasikan concurrent update dengan Check-And-Set.

```
1. POST /api/memcached/set
   Body: { "key": "stock:1", "value": "100", "ttl": 60 }

2. GET /api/memcached/gets/stock:1
   → catat casToken (misal: "3")

3. POST /api/memcached/cas
   Body: { "key": "stock:1", "value": "99", "ttl": 60, "casToken": "3" }
   → result: "STORED" (berhasil)

4. POST /api/memcached/cas (gunakan casToken lama lagi)
   Body: { "key": "stock:1", "value": "98", "ttl": 60, "casToken": "3" }
   → result: "EXISTS" (gagal — nilai sudah berubah sejak gets)
```

---

#### Skenario 8: Perbandingan Semua Sistem

```
GET /api/stats/comparison
→ lihat tabel perbandingan Redis vs Memcached vs CDN
  - hit rate masing-masing
  - fitur yang didukung
  - use case yang cocok
```

---

## Contoh Output

### Cache-Aside MISS
```json
{
  "source": "DATABASE",
  "cacheStatus": "MISS",
  "data": {
    "id": "1",
    "name": "Laptop Pro X1",
    "price": 15000000
  },
  "latency": "152ms",
  "explanation": "Cache miss. Data diambil dari DB (152ms), lalu disimpan ke cache (TTL: 60s).",
  "cacheTtl": 60
}
```

### Cache-Aside HIT
```json
{
  "source": "CACHE",
  "cacheStatus": "HIT",
  "data": {
    "id": "1",
    "name": "Laptop Pro X1",
    "price": 15000000
  },
  "latency": "0ms",
  "explanation": "Data ditemukan di cache Redis. DB tidak dikonsultasi."
}
```

### CDN Response
```json
{
  "status": 200,
  "source": "CDN_EDGE",
  "edge": "Jakarta",
  "url": "/images/logo.png",
  "cacheStatus": "HIT",
  "latency": "5ms",
  "remainingTtl": "86352s",
  "headers": {
    "Cache-Control": "public, max-age=86400",
    "ETag": "\"1a2b3c4d\"",
    "X-Cache": "HIT",
    "X-Edge": "Jakarta"
  }
}
```

### Write-Behind Queue
```json
{
  "source": "CACHE",
  "cacheStatus": "WRITE-BEHIND",
  "latency": "0ms",
  "explanation": "Write-Behind: data langsung ke cache (< 1ms). DB write dimasukkan ke queue (1 item pending). Flush setiap 5s.",
  "queueSize": 1
}
```