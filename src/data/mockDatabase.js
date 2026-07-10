const { v4: uuidv4 } = require('uuid');

// ================================================
// MOCK DATABASE — simulasi penyimpanan data
// Setiap query memiliki delay 50-200ms untuk
// meniru latency database nyata
// ================================================

const initialBooks = [
  { id: '1', title: 'Clean Code',                    author: 'Robert C. Martin', price: 320000, genre: 'Programming',     stock: 40, publisher: 'Prentice Hall'    },
  { id: '2', title: 'The Pragmatic Programmer',       author: 'Andrew Hunt',      price: 280000, genre: 'Programming',     stock: 55, publisher: 'Addison-Wesley'   },
  { id: '3', title: 'Design Patterns (GoF)',          author: 'Gang of Four',     price: 350000, genre: 'Programming',     stock: 30, publisher: 'Addison-Wesley'   },
  { id: '4', title: 'Introduction to Algorithms',     author: 'CLRS',             price: 450000, genre: 'Computer Science',stock: 20, publisher: 'MIT Press'        },
  { id: '5', title: 'System Design Interview',        author: 'Alex Xu',          price: 210000, genre: 'Engineering',     stock: 70, publisher: 'Byte Code LLC'    },
  { id: '6', title: 'Database Internals',             author: 'Alex Petrov',      price: 380000, genre: 'Database',        stock: 25, publisher: "O'Reilly"         },
  { id: '7', title: 'Designing Data-Intensive Apps',  author: 'Martin Kleppmann', price: 420000, genre: 'Engineering',     stock: 35, publisher: "O'Reilly"         },
  { id: '8', title: 'The Art of Computer Programming',author: 'Donald Knuth',     price: 850000, genre: 'Computer Science',stock: 15, publisher: 'Addison-Wesley'   },
];

const initialMembers = [
  { id: '1', name: 'Faizal Rahman',  email: 'faizal@example.com',  role: 'admin',     city: 'Makassar'    },
  { id: '2', name: 'Nurul Hidayah',  email: 'nurul@example.com',   role: 'user',      city: 'Banjarmasin' },
  { id: '3', name: 'Hendra Gunawan', email: 'hendra@example.com',  role: 'user',      city: 'Palembang'   },
  { id: '4', name: 'Ratna Sari',     email: 'ratna@example.com',   role: 'moderator', city: 'Semarang'    },
  { id: '5', name: 'Bayu Prasetya',  email: 'bayu@example.com',    role: 'user',      city: 'Denpasar'    },
];

class MockDatabase {
  constructor() {
    this.books   = new Map(initialBooks.map(b => [b.id, { ...b }]));
    this.members = new Map(initialMembers.map(m => [m.id, { ...m }]));
    this.queryCount     = 0;
    this.totalQueryTime = 0;
    this.queryLog       = [];
  }

  // Simulasi latency DB 50–200 ms
  _delay() {
    return new Promise(resolve => setTimeout(resolve, Math.floor(Math.random() * 150) + 50));
  }

  async _run(sql) {
    const t0 = Date.now();
    await this._delay();
    const ms = Date.now() - t0;
    this.queryCount++;
    this.totalQueryTime += ms;
    this.queryLog.push({ id: this.queryCount, sql, ms: `${ms}ms`, at: new Date().toISOString() });
    if (this.queryLog.length > 30) this.queryLog.shift();
    return ms;
  }

  // ── Books ──────────────────────────────────────
  async getBook(id) {
    const ms  = await this._run(`SELECT * FROM books WHERE id = '${id}'`);
    const row = this.books.get(String(id));
    return row ? { ...row, _dbQueryTime: `${ms}ms` } : null;
  }

  async getAllBooks() {
    const ms = await this._run('SELECT * FROM books ORDER BY id');
    return [...this.books.values()].map(b => ({ ...b, _dbQueryTime: `${ms}ms` }));
  }

  async createBook(data) {
    const ms   = await this._run('INSERT INTO books (...) VALUES (...)');
    const id   = uuidv4().slice(0, 8);
    const book = { id, ...data, createdAt: new Date().toISOString() };
    this.books.set(id, book);
    return { ...book, _dbQueryTime: `${ms}ms` };
  }

  async updateBook(id, data) {
    const ms       = await this._run(`UPDATE books SET ... WHERE id = '${id}'`);
    const existing = this.books.get(String(id));
    if (!existing) return null;
    const updated  = { ...existing, ...data, id: existing.id, updatedAt: new Date().toISOString() };
    this.books.set(String(id), updated);
    return { ...updated, _dbQueryTime: `${ms}ms` };
  }

  async deleteBook(id) {
    await this._run(`DELETE FROM books WHERE id = '${id}'`);
    return this.books.delete(String(id));
  }

  // ── Members ────────────────────────────────────
  async getMember(id) {
    const ms  = await this._run(`SELECT * FROM members WHERE id = '${id}'`);
    const row = this.members.get(String(id));
    return row ? { ...row, _dbQueryTime: `${ms}ms` } : null;
  }

  // ── Stats ──────────────────────────────────────
  getStats() {
    return {
      totalQueries:  this.queryCount,
      avgQueryTime:  this.queryCount ? `${Math.round(this.totalQueryTime / this.queryCount)}ms` : '0ms',
      totalTime:     `${this.totalQueryTime}ms`,
      bookCount:     this.books.size,
      memberCount:   this.members.size,
      recentQueries: this.queryLog.slice(-5),
    };
  }

  reset() {
    this.books   = new Map(initialBooks.map(b => [b.id, { ...b }]));
    this.members = new Map(initialMembers.map(m => [m.id, { ...m }]));
    this.queryCount = 0; this.totalQueryTime = 0; this.queryLog = [];
  }
}

module.exports = new MockDatabase();
