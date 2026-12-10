'use strict';

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');

const DB_SCHEMA_VERSION = 2;
const DEFAULT_PORT = 3000;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_BODY_BYTES = 25 * 1024 * 1024; // 25 MB for photos/backups

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function nowISO() {
  return new Date().toISOString();
}

function normalizeDigits(str) {
  return String(str ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeArabicName(name) {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u0652]/g, '')
    .replace(/\s+/g, ' ');
}

function computeInvoiceStatus(total, paid) {
  const rem = Math.max(0, Number((total - paid).toFixed(2)));
  if (rem <= 0) return 'مسددة';
  if (paid > 0) return 'مدفوعة جزئياً';
  return 'غير مسددة';
}

function getLanIPv4Addresses() {
  const result = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    const list = ifaces[name] || [];
    for (const info of list) {
      if (info && info.family === 'IPv4' && !info.internal && info.address) {
        result.push(info.address);
      }
    }
  }
  return result;
}

function createSeedDatabase(defaultServerUrl) {
  const today = todayISO();
  return {
    version: DB_SCHEMA_VERSION,
    server_url: defaultServerUrl || `http://127.0.0.1:${DEFAULT_PORT}`,
    counters: {
      client: 1,
      order: 1,
      invoice: 1,
      material: 6,
      employee: 4,
      payment: 1,
      expense: 1,
      pricing: 6,
      supplier: 1,
      supplier_bill: 1,
    },
    usdExchangeRate: 15000,
    hourlyRateUsd: 10,
    hourlyRateNote:
      'للطلبات التي تعتمد على الوقت الطويل (حفر دقيق أو تشغيل مطوّل)، يُحتسب التسعير وفق تسعيرة الساعة الواحدة.',
    pricingItems: [
      {
        id: 'PRC-0001',
        name: 'بلكسي أسود لامع 3 مم',
        retailUsd: 0.05,
        wholesaleUsd: 0.035,
        isOutOfStock: false,
        notes: 'قص وحفر ليزر للوحات والستاندات',
        updated_at: today,
      },
      {
        id: 'PRC-0002',
        name: 'بلكسي شفاف صب 4 مم',
        retailUsd: 0.06,
        wholesaleUsd: 0.045,
        isOutOfStock: false,
        notes: 'دروع تكريم وحفر أبيض ناصع',
        updated_at: today,
      },
      {
        id: 'PRC-0003',
        name: 'خشب MDF طبيعي 6 مم',
        retailUsd: 0.025,
        wholesaleUsd: 0.018,
        isOutOfStock: false,
        notes: 'علب هدايا وزخارف أرابيسك',
        updated_at: today,
      },
      {
        id: 'PRC-0004',
        name: 'بلكسي ذهبي مرآة 2.5 مم',
        retailUsd: 0.08,
        wholesaleUsd: 0.06,
        isOutOfStock: true,
        notes: 'الكمية منتهية حالياً — بانتظار التوريد',
        updated_at: today,
      },
      {
        id: 'PRC-0005',
        name: 'خشب جوز ملبس فاخر 4 مم',
        retailUsd: 0.045,
        wholesaleUsd: 0.032,
        isOutOfStock: false,
        notes: 'مناسب للدروع والميداليات الفاخرة',
        updated_at: today,
      },
    ],
    employees: [
      { id: 'EMP-01', name: 'المدير', pin_code: '1234', role: 'admin', is_active: true, created_at: '2026-01-01T08:00:00Z' },
      { id: 'EMP-02', name: 'أحمد', pin_code: '1111', role: 'employee', is_active: true, created_at: '2026-01-05T09:00:00Z' },
      { id: 'EMP-03', name: 'سارة', pin_code: '2222', role: 'employee', is_active: true, created_at: '2026-01-10T09:30:00Z' },
    ],
    clients: [],
    orders: [],
    materials_prices: [
      {
        id: 'MAT-0001',
        material_name: 'بلكسي أسود لامع',
        thickness: '3 مم',
        sheet_dimensions: '122×244 سم',
        sheet_cost: 210,
        retail_price: 420,
        wholesale_price: 340,
        cutting_rate: 45,
        unit: 'لوح',
        notes: 'مناسب للوحات البارزة والستاندات',
        updated_at: today,
      },
      {
        id: 'MAT-0002',
        material_name: 'بلكسي ذهبي مرآة',
        thickness: '2.5 مم',
        sheet_dimensions: '122×244 سم',
        sheet_cost: 290,
        retail_price: 560,
        wholesale_price: 460,
        cutting_rate: 55,
        unit: 'لوح',
        notes: 'قص من الوجه الخلفي لتفادي الخدوش',
        updated_at: today,
      },
      {
        id: 'MAT-0003',
        material_name: 'خشب MDF طبيعي',
        thickness: '6 مم',
        sheet_dimensions: '122×244 سم',
        sheet_cost: 85,
        retail_price: 195,
        wholesale_price: 150,
        cutting_rate: 30,
        unit: 'لوح',
        notes: 'علب هدايا وتقطيع زخارف أرابيسك',
        updated_at: today,
      },
      {
        id: 'MAT-0004',
        material_name: 'بلكسي شفاف صب',
        thickness: '4 مم',
        sheet_dimensions: '122×244 سم',
        sheet_cost: 240,
        retail_price: 470,
        wholesale_price: 380,
        cutting_rate: 45,
        unit: 'لوح',
        notes: 'دروع تكريم وحفر ليزر أبيض ناصع',
        updated_at: today,
      },
      {
        id: 'MAT-0005',
        material_name: 'خشب جوز ملبس فاخر',
        thickness: '4 مم',
        sheet_dimensions: '122×244 سم',
        sheet_cost: 165,
        retail_price: 350,
        wholesale_price: 280,
        cutting_rate: 40,
        unit: 'لوح',
        notes: 'مثالي للدروع والميداليات الفاخرة',
        updated_at: today,
      },
    ],
    invoices: [],
    payments: [],
    expenses: [],
    suppliers: [],
    supplier_bills: [],
    offline_queue: [],
  };
}

function normalizeSnapshot(raw, defaultServerUrl) {
  const seed = createSeedDatabase(defaultServerUrl);
  if (!raw || typeof raw !== 'object') return seed;
  return {
    version: DB_SCHEMA_VERSION,
    server_url: typeof raw.server_url === 'string' && raw.server_url.trim() ? raw.server_url.trim() : seed.server_url,
    counters: {
      ...seed.counters,
      ...(raw.counters && typeof raw.counters === 'object' ? raw.counters : {}),
    },
    usdExchangeRate:
      typeof raw.usdExchangeRate === 'number' && Number.isFinite(raw.usdExchangeRate) && raw.usdExchangeRate > 0
        ? raw.usdExchangeRate
        : seed.usdExchangeRate,
    hourlyRateUsd:
      typeof raw.hourlyRateUsd === 'number' && Number.isFinite(raw.hourlyRateUsd) && raw.hourlyRateUsd >= 0
        ? raw.hourlyRateUsd
        : seed.hourlyRateUsd,
    hourlyRateNote: typeof raw.hourlyRateNote === 'string' ? raw.hourlyRateNote : seed.hourlyRateNote,
    pricingItems: Array.isArray(raw.pricingItems) ? raw.pricingItems : seed.pricingItems,
    employees: Array.isArray(raw.employees) && raw.employees.length > 0 ? raw.employees : seed.employees,
    clients: Array.isArray(raw.clients) ? raw.clients : [],
    orders: Array.isArray(raw.orders) ? raw.orders : [],
    materials_prices:
      Array.isArray(raw.materials_prices) && raw.materials_prices.length > 0 ? raw.materials_prices : seed.materials_prices,
    invoices: Array.isArray(raw.invoices) ? raw.invoices : [],
    payments: Array.isArray(raw.payments) ? raw.payments : [],
    expenses: Array.isArray(raw.expenses) ? raw.expenses : [],
    suppliers: Array.isArray(raw.suppliers) ? raw.suppliers : [],
    supplier_bills: Array.isArray(raw.supplier_bills) ? raw.supplier_bills : [],
    offline_queue: [], // Offline queue belongs locally to each employee client, never overwritten from server
  };
}

function sanitizeSnapshotForEmployee(db) {
  return {
    ...db,
    employees: (db.employees || []).map((e) => ({
      id: e.id,
      name: e.name,
      pin_code: '',
      role: e.role,
      is_active: Boolean(e.is_active),
      created_at: e.created_at,
    })),
    offline_queue: [],
  };
}

// --- Minimal RFC 6455 WebSocket Framing Helpers ---

function encodeWsFrame(opcode, payloadBuffer) {
  const payload = Buffer.isBuffer(payloadBuffer) ? payloadBuffer : Buffer.from(String(payloadBuffer || ''), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function createWsClient(socket, meta, onMessage, onClose) {
  let buffer = Buffer.alloc(0);
  let closed = false;
  let fragmentedChunks = [];

  const client = {
    socket,
    role: meta.role,
    employeeId: meta.employeeId || null,
    employeeName: meta.employeeName || null,
    token: meta.token || null,
    connectedAt: nowISO(),
    missedPongs: 0,
    sendJSON(obj) {
      if (closed || socket.destroyed) return;
      try {
        const frame = encodeWsFrame(0x1, Buffer.from(JSON.stringify(obj), 'utf8'));
        socket.write(frame);
      } catch {
        client.close();
      }
    },
    ping() {
      if (closed || socket.destroyed) return;
      try {
        socket.write(encodeWsFrame(0x9, Buffer.alloc(0)));
      } catch {
        client.close();
      }
    },
    close(code = 1000, reason = '') {
      if (closed) return;
      closed = true;
      try {
        if (!socket.destroyed) {
          const reasonBuf = Buffer.from(reason, 'utf8');
          const closePayload = Buffer.alloc(2 + reasonBuf.length);
          closePayload.writeUInt16BE(code, 0);
          reasonBuf.copy(closePayload, 2);
          socket.end(encodeWsFrame(0x8, closePayload));
        }
      } catch {
        try {
          socket.destroy();
        } catch {
          // ignore
        }
      }
      onClose(client);
    },
  };

  socket.on('data', (chunk) => {
    if (closed) return;
    buffer = Buffer.concat([buffer, chunk]);

    while (buffer.length >= 2) {
      const firstByte = buffer[0];
      const secondByte = buffer[1];
      const fin = (firstByte & 0x80) !== 0;
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        const bigLen = buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_BODY_BYTES)) {
          client.close(1009, 'Message too large');
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + payloadLen) return;

      let maskKey = null;
      if (masked) {
        maskKey = buffer.subarray(offset, offset + 4);
        offset += 4;
      }

      const payload = Buffer.from(buffer.subarray(offset, offset + payloadLen));
      buffer = buffer.subarray(offset + payloadLen);

      if (masked && maskKey) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      if (opcode === 0x8) {
        // Close frame
        client.close(1000, '');
        return;
      } else if (opcode === 0x9) {
        // Ping -> Pong
        if (!socket.destroyed) {
          try {
            socket.write(encodeWsFrame(0xa, payload));
          } catch {
            // ignore
          }
        }
      } else if (opcode === 0xa) {
        // Pong
        client.missedPongs = 0;
      } else if (opcode === 0x1 || opcode === 0x0) {
        fragmentedChunks.push(payload);
        if (fin) {
          const full = Buffer.concat(fragmentedChunks).toString('utf8');
          fragmentedChunks = [];
          try {
            const parsed = JSON.parse(full);
            onMessage(client, parsed);
          } catch {
            // ignore malformed JSON
          }
        }
      }
    }
  });

  socket.on('error', () => {
    client.close();
  });

  socket.on('close', () => {
    if (!closed) {
      closed = true;
      onClose(client);
    }
  });

  return client;
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Client-Role, X-Employee-Id, X-Employee-Token, X-Admin-Key, X-Filename');
  res.setHeader('Cache-Control', 'no-store');
}

function sendJson(res, statusCode, payload) {
  setCorsHeaders(res);
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(text));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}

function shouldUsePgSsl(databaseUrl) {
  const raw = String(databaseUrl || '').trim();
  if (!raw) return false;
  if (/[?&]sslmode=disable\b/i.test(raw)) return false;
  if (String(process.env.PGSSLMODE || '').toLowerCase() === 'disable') return false;
  try {
    const parsed = new URL(raw);
    const host = (parsed.hostname || '').toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return /[?&]sslmode=(require|verify-ca|verify-full|prefer)\b/i.test(raw);
    }
  } catch {
    // default to SSL enabled for remote cloud Postgres URLs
  }
  return true;
}

function loadPgModule(providedPg) {
  if (providedPg && typeof providedPg.Pool === 'function') {
    return providedPg;
  }
  try {
    return require('pg');
  } catch {
    // Fallback to cloud-server/node_modules/pg when started from repo root
    const cloudPgPath = path.join(__dirname, '..', 'cloud-server', 'node_modules', 'pg');
    return require(cloudPgPath);
  }
}

function guessMimeTypeFromFilename(filename) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  switch (ext) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.svg':
      return 'image/svg+xml';
    case '.bmp':
      return 'image/bmp';
    case '.avif':
      return 'image/avif';
    default:
      return 'application/octet-stream';
  }
}

function extForMimeType(mimeType) {
  const m = String(mimeType || '').toLowerCase().split(';')[0].trim();
  switch (m) {
    case 'image/jpeg':
    case 'image/jpg':
      return '.jpg';
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    case 'image/gif':
      return '.gif';
    case 'image/svg+xml':
      return '.svg';
    case 'image/bmp':
      return '.bmp';
    case 'image/avif':
      return '.avif';
    default:
      return '.bin';
  }
}

function isValidSafeFilename(name) {
  if (!name || typeof name !== 'string') return false;
  if (name.length > 180) return false;
  if (path.basename(name) !== name) return false;
  if (name === '.' || name === '..' || name.includes('..')) return false;
  return /^[a-zA-Z0-9._-]+$/.test(name);
}

function sanitizePhotoFilename(rawName, mimeType) {
  const cleaned = path
    .basename(String(rawName || '').trim())
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const ext = path.extname(cleaned) || extForMimeType(mimeType);
  if (cleaned && isValidSafeFilename(cleaned)) {
    return path.extname(cleaned) ? cleaned : `${cleaned}${ext}`;
  }
  const stamp = Date.now();
  const rand = crypto.randomBytes(4).toString('hex');
  return `photo-${stamp}-${rand}${ext}`;
}

function parseDataUrlImage(dataUrl) {
  const str = String(dataUrl || '').trim();
  const match = /^data:([^;,]+);base64,(.+)$/i.exec(str);
  if (!match) return null;
  const mimeType = match[1].trim().toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length) return null;
  return { mimeType, buffer };
}

function isLocalAddress(remoteAddress) {
  if (!remoteAddress) return false;
  return (
    remoteAddress === '127.0.0.1' ||
    remoteAddress === '::1' ||
    remoteAddress === '::ffff:127.0.0.1'
  );
}

async function startAdminServer(options = {}) {
  const userDataDir =
    options.userDataDir ||
    process.env.DATA_DIR ||
    process.env.LASER_CRM_DATA_DIR ||
    path.join(os.homedir(), '.laser-crm-admin');
  const uploadsDir = path.join(userDataDir, 'uploads');
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.mkdirSync(uploadsDir, { recursive: true });
  } catch (err) {
    console.warn('[LASER CRM Server] Could not create local data/uploads directory:', err && err.message ? err.message : err);
  }

  const allowRemoteAdmin = Boolean(
    options.allowRemoteAdmin ||
      String(process.env.ALLOW_REMOTE_ADMIN || '').toLowerCase() === 'true'
  );
  const adminKey = String(options.adminKey || process.env.ADMIN_KEY || '').trim();
  const databaseUrl = String(
    options.databaseUrl !== undefined ? options.databaseUrl : process.env.DATABASE_URL || ''
  ).trim();

  const configFilePath = path.join(userDataDir, 'server-config.json');
  const dbFilePath = path.join(userDataDir, 'database.json');
  const sessionsFilePath = path.join(userDataDir, 'sessions.json');

  const hasExplicitPort = options.port !== undefined && options.port !== null && Number.isFinite(Number(options.port));
  let configuredPort = hasExplicitPort
    ? Number(options.port)
    : Number(process.env.PORT || process.env.LASER_CRM_PORT || 0);
  if (!hasExplicitPort && (!configuredPort || !Number.isFinite(configuredPort))) {
    try {
      if (fs.existsSync(configFilePath)) {
        const cfg = JSON.parse(fs.readFileSync(configFilePath, 'utf8'));
        if (cfg && Number.isFinite(Number(cfg.port)) && Number(cfg.port) > 0) {
          configuredPort = Number(cfg.port);
        }
      }
    } catch {
      // ignore invalid config
    }
  }
  const port = hasExplicitPort ? configuredPort : configuredPort || DEFAULT_PORT;

  const lanAddresses = getLanIPv4Addresses();
  const preferredUrl = lanAddresses.length > 0 ? `http://${lanAddresses[0]}:${port}` : `http://127.0.0.1:${port}`;

  // Optional PostgreSQL permanent storage when DATABASE_URL is configured (Neon, Supabase, etc.)
  let pgPool = null;
  if (databaseUrl) {
    const pgMod = loadPgModule(options.pg);
    const { Pool } = pgMod;
    const poolConfig = {
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
    };
    if (shouldUsePgSsl(databaseUrl)) {
      poolConfig.ssl = { rejectUnauthorized: false };
    }
    pgPool = new Pool(poolConfig);
    pgPool.on('error', (err) => {
      console.error('[LASER CRM Server] Unexpected PostgreSQL pool error:', err);
    });

    await pgPool.query(`
      CREATE TABLE IF NOT EXISTS crm_state (
        id TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);
    await pgPool.query(`
      CREATE TABLE IF NOT EXISTS crm_photos (
        filename TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL,
        data BYTEA NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);
    console.log('[LASER CRM Server] Connected to PostgreSQL (tables crm_state & crm_photos ready).');
  }

  let pgDbWriteChain = Promise.resolve();
  let pgSessionsWriteChain = Promise.resolve();

  function persistDbToPg(snapshotObj) {
    if (!pgPool) return Promise.resolve();
    const jsonStr = JSON.stringify(snapshotObj);
    pgDbWriteChain = pgDbWriteChain
      .then(() =>
        pgPool.query(
          `INSERT INTO crm_state (id, data, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
          ['main', jsonStr]
        )
      )
      .catch((err) => {
        console.error('[LASER CRM Server] Failed to persist state to PostgreSQL:', err);
      });
    return pgDbWriteChain;
  }

  function persistSessionsToPg(sessionsObj) {
    if (!pgPool) return Promise.resolve();
    const jsonStr = JSON.stringify(sessionsObj);
    pgSessionsWriteChain = pgSessionsWriteChain
      .then(() =>
        pgPool.query(
          `INSERT INTO crm_state (id, data, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
          ['sessions', jsonStr]
        )
      )
      .catch((err) => {
        console.error('[LASER CRM Server] Failed to persist sessions to PostgreSQL:', err);
      });
    return pgSessionsWriteChain;
  }

  async function savePhoto(filename, mimeType, buffer) {
    const safeName = sanitizePhotoFilename(filename, mimeType);
    const cleanMime = String(mimeType || guessMimeTypeFromFilename(safeName)).split(';')[0].trim() || 'application/octet-stream';
    if (pgPool) {
      await pgPool.query(
        `INSERT INTO crm_photos (filename, mime_type, data, created_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (filename) DO UPDATE SET mime_type = EXCLUDED.mime_type, data = EXCLUDED.data, created_at = NOW()`,
        [safeName, cleanMime, buffer]
      );
    }
    try {
      fs.mkdirSync(uploadsDir, { recursive: true });
      const targetPath = path.join(uploadsDir, safeName);
      const tmpPath = `${targetPath}.tmp`;
      fs.writeFileSync(tmpPath, buffer);
      fs.renameSync(tmpPath, targetPath);
    } catch (err) {
      if (!pgPool) throw err;
    }
    return { filename: safeName, mimeType: cleanMime, size: buffer.length };
  }

  async function loadPhoto(filename) {
    if (!isValidSafeFilename(filename)) return null;
    if (pgPool) {
      try {
        const res = await pgPool.query(
          'SELECT mime_type, data FROM crm_photos WHERE filename = $1 LIMIT 1',
          [filename]
        );
        if (res.rows && res.rows.length > 0 && res.rows[0].data) {
          return {
            mimeType: res.rows[0].mime_type || guessMimeTypeFromFilename(filename),
            data: Buffer.isBuffer(res.rows[0].data) ? res.rows[0].data : Buffer.from(res.rows[0].data),
          };
        }
      } catch (err) {
        console.error('[LASER CRM Server] Failed to load photo from PostgreSQL:', err);
      }
    }
    // Fallback to local disk uploads directory
    try {
      const filePath = path.join(uploadsDir, filename);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const data = fs.readFileSync(filePath);
        return {
          mimeType: guessMimeTypeFromFilename(filename),
          data,
        };
      }
    } catch (err) {
      console.error('[LASER CRM Server] Failed to load photo from disk:', err);
    }
    return null;
  }

  // Load or initialize database from PostgreSQL (if enabled) or local userData / DATA_DIR
  let db = createSeedDatabase(preferredUrl);
  let loadedFromPg = false;
  if (pgPool) {
    try {
      const res = await pgPool.query('SELECT data FROM crm_state WHERE id = $1 LIMIT 1', ['main']);
      if (res.rows && res.rows.length > 0 && res.rows[0].data) {
        db = normalizeSnapshot(res.rows[0].data, preferredUrl);
        loadedFromPg = true;
      }
    } catch (err) {
      console.error('[LASER CRM Server] Failed to load initial state from PostgreSQL:', err);
      throw err;
    }
  }

  if (!loadedFromPg) {
    try {
      if (fs.existsSync(dbFilePath)) {
        const raw = JSON.parse(fs.readFileSync(dbFilePath, 'utf8'));
        db = normalizeSnapshot(raw, preferredUrl);
      } else if (!pgPool) {
        fs.writeFileSync(dbFilePath, JSON.stringify(db, null, 2), 'utf8');
      }
    } catch (err) {
      console.error('[LASER CRM Server] Failed to read database.json, initializing fresh seed:', err);
      db = createSeedDatabase(preferredUrl);
    }
    if (pgPool) {
      await persistDbToPg(db);
    }
  }

  function saveDbToDisk() {
    if (pgPool) {
      persistDbToPg(db);
    }
    try {
      const tmpPath = `${dbFilePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
      fs.renameSync(tmpPath, dbFilePath);
    } catch (err) {
      if (!pgPool) {
        console.error('[LASER CRM Server] Failed to persist database.json:', err);
      }
    }
  }

  // Active employee login tokens: token -> { employeeId, createdAt }
  // Persisted to PostgreSQL (when enabled) and local disk so restarts don't invalidate active employee sessions
  const activeSessions = new Map();
  let loadedSessionsFromPg = false;
  if (pgPool) {
    try {
      const res = await pgPool.query('SELECT data FROM crm_state WHERE id = $1 LIMIT 1', ['sessions']);
      if (res.rows && res.rows.length > 0 && res.rows[0].data && typeof res.rows[0].data === 'object') {
        for (const [tok, sess] of Object.entries(res.rows[0].data)) {
          if (tok && sess && typeof sess === 'object' && typeof sess.employeeId === 'string') {
            activeSessions.set(tok, {
              employeeId: sess.employeeId,
              createdAt: String(sess.createdAt || nowISO()),
            });
          }
        }
        loadedSessionsFromPg = true;
      }
    } catch (err) {
      console.error('[LASER CRM Server] Failed to load sessions from PostgreSQL:', err);
    }
  }

  if (!loadedSessionsFromPg) {
    try {
      if (fs.existsSync(sessionsFilePath)) {
        const rawSessions = JSON.parse(fs.readFileSync(sessionsFilePath, 'utf8'));
        if (rawSessions && typeof rawSessions === 'object') {
          for (const [tok, sess] of Object.entries(rawSessions)) {
            if (tok && sess && typeof sess === 'object' && typeof sess.employeeId === 'string') {
              activeSessions.set(tok, {
                employeeId: sess.employeeId,
                createdAt: String(sess.createdAt || nowISO()),
              });
            }
          }
        }
      }
    } catch {
      // ignore corrupt sessions file
    }
  }

  function saveSessionsToDisk() {
    const obj = {};
    for (const [tok, sess] of activeSessions.entries()) {
      obj[tok] = sess;
    }
    if (pgPool) {
      persistSessionsToPg(obj);
    }
    try {
      const tmpPath = `${sessionsFilePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2), 'utf8');
      fs.renameSync(tmpPath, sessionsFilePath);
    } catch (err) {
      if (!pgPool) {
        console.error('[LASER CRM Server] Failed to persist sessions.json:', err);
      }
    }
  }

  function isAuthorizedAdmin(req, parsedUrl) {
    if (!allowRemoteAdmin) {
      return isLocalAddress(req.socket.remoteAddress);
    }
    if (adminKey) {
      const headerKey = String(req.headers['x-admin-key'] || '').trim();
      const queryKey = parsedUrl ? String(parsedUrl.searchParams.get('adminKey') || '').trim() : '';
      return headerKey === adminKey || queryKey === adminKey;
    }
    return true;
  }

  // Active WebSocket clients
  const wsClients = new Set();

  function getConnectedEmployeesList() {
    const map = new Map();
    for (const c of wsClients) {
      if (c.role === 'employee' && c.employeeId) {
        map.set(c.employeeId, {
          id: c.employeeId,
          name: c.employeeName || c.employeeId,
          connectedAt: c.connectedAt,
        });
      }
    }
    return Array.from(map.values());
  }

  function broadcastClientsStatus() {
    const connectedEmployees = getConnectedEmployeesList();
    for (const c of wsClients) {
      if (c.role === 'admin') {
        c.sendJSON({ type: 'CLIENTS_STATUS', connectedEmployees });
      }
    }
  }

  function broadcastDbSync(excludeSocket = null) {
    const empSnapshot = sanitizeSnapshotForEmployee(db);
    for (const c of wsClients) {
      if (excludeSocket && c.socket === excludeSocket) continue;
      if (c.role === 'admin') {
        c.sendJSON({ type: 'DB_SYNC', snapshot: db });
      } else {
        c.sendJSON({ type: 'DB_SYNC', snapshot: empSnapshot });
      }
    }
  }

  function revokeEmployeeAccess(employeeId, reason) {
    let removedAny = false;
    // Delete all tokens for this employee
    for (const [tok, sess] of activeSessions.entries()) {
      if (sess.employeeId === employeeId) {
        activeSessions.delete(tok);
        removedAny = true;
      }
    }
    if (removedAny) saveSessionsToDisk();
    // Immediately notify and close all WS connections for this employee
    for (const c of Array.from(wsClients)) {
      if (c.role === 'employee' && c.employeeId === employeeId) {
        c.sendJSON({
          type: 'FORCE_LOGOUT',
          employee_id: employeeId,
          reason: reason || 'تم إيقاف حسابك من قبل الإدارة',
        });
        setTimeout(() => c.close(4003, 'Employee disabled'), 50);
      }
    }
    broadcastClientsStatus();
  }

  function validateEmployeeRequest(req) {
    const employeeId = String(req.headers['x-employee-id'] || '').trim();
    const token = String(req.headers['x-employee-token'] || '').trim();
    if (!employeeId) {
      return { ok: false, status: 401, code: 'UNAUTHORIZED', error: 'يرجى تسجيل الدخول أولاً' };
    }
    const emp = (db.employees || []).find((e) => e.id === employeeId);
    if (!emp) {
      return { ok: false, status: 403, code: 'EMPLOYEE_DISABLED', error: 'تم حذف أو إيقاف حساب الموظف من قبل الإدارة' };
    }
    if (!emp.is_active) {
      return { ok: false, status: 403, code: 'EMPLOYEE_DISABLED', error: 'تم إيقاف حسابك من قبل الإدارة' };
    }
    const session = activeSessions.get(token);
    if (!session || session.employeeId !== employeeId) {
      return { ok: false, status: 401, code: 'SESSION_EXPIRED', error: 'انتهت جلسة الدخول، يرجى إعادة تسجيل الدخول' };
    }
    return { ok: true, employee: emp };
  }

  function applyCreateClient(input, emp) {
    const trimmed = String(input.name || '').trim();
    if (!trimmed) return { ok: false, error: 'يرجى إدخال اسم العميل' };

    const norm = normalizeArabicName(trimmed);
    const dup = db.clients.find((c) => c.normalized_name === norm);
    if (dup) {
      return { ok: false, duplicate: dup, error: 'العميل مسجل مسبقاً في قاعدة البيانات' };
    }

    const id = `c-${String(db.counters.client).padStart(4, '0')}`;
    db.counters.client += 1;

    const client = {
      id,
      name: trimmed,
      normalized_name: norm,
      phone: String(input.phone || '').trim(),
      tier: input.tier === 'جملة' || input.tier === 'VIP' ? input.tier : 'مفرق',
      followup_priority: input.followup_priority === 'عالية' ? 'عالية' : 'عادية',
      notes: String(input.notes || '').trim(),
      created_by: emp.name,
      created_at: nowISO(),
    };

    db.clients.unshift(client);
    return { ok: true, client };
  }

  function applyCreateOrder(input, emp) {
    const client = db.clients.find((c) => c.id === input.client_id);
    if (!client) return { ok: false, error: 'يرجى اختيار عميل مسجل' };

    const totalSaleRaw = Number(input.total_sale);
    if (!Number.isFinite(totalSaleRaw) || totalSaleRaw <= 0) {
      return { ok: false, error: 'يرجى إدخال قيمة المبيع كامل بشكل صحيح' };
    }

    const total_sale = Number(totalSaleRaw.toFixed(2));
    const paidRaw = input.paid;
    const paid =
      paidRaw === null || paidRaw === undefined || !Number.isFinite(Number(paidRaw))
        ? total_sale
        : Math.max(0, Math.min(total_sale, Number(Number(paidRaw).toFixed(2))));

    const cost = 0;
    const needsCost = true;
    const remaining = Math.max(0, Number((total_sale - paid).toFixed(2)));
    const profit = Number((total_sale - cost).toFixed(2));
    const orderDate = String(input.order_date || '').trim() || todayISO();
    const createdAt = nowISO();

    const orderId = `ORD-${String(db.counters.order).padStart(4, '0')}`;
    db.counters.order += 1;
    const invoiceId = `INV-${String(db.counters.invoice).padStart(4, '0')}`;
    db.counters.invoice += 1;

    const order = {
      id: orderId,
      client_id: client.id,
      client_name: client.name,
      order_date: orderDate,
      cost,
      needsCost,
      total_sale,
      paid,
      remaining,
      profit,
      invoice_id: invoiceId,
      photo_path: String(input.photo_path || ''),
      notes: String(input.notes || '').trim(),
      created_by: emp.name,
      created_by_id: emp.id,
      created_at: createdAt,
    };

    const invoice = {
      id: invoiceId,
      invoice_date: orderDate,
      order_id: orderId,
      client_id: client.id,
      client_name: client.name,
      total_amount: total_sale,
      paid_amount: paid,
      remaining_amount: remaining,
      status: computeInvoiceStatus(total_sale, paid),
      notes: order.notes,
    };

    db.orders.unshift(order);
    db.invoices.unshift(invoice);

    if (paid > 0) {
      const paymentId = db.counters.payment++;
      db.payments.unshift({
        id: paymentId,
        order_id: orderId,
        invoice_id: invoiceId,
        amount: paid,
        paid_at: createdAt,
        received_by: emp.name,
        notes: remaining === 0 ? 'سداد كامل عند إنشاء الطلب' : 'دفعة مقدمة عند إنشاء الطلب',
      });
    }

    return { ok: true, order, invoice };
  }

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      setCorsHeaders(res);
      res.writeHead(204);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = parsedUrl.pathname;

    try {
      // 0. Root health check (for Koyeb / Railway / Fly.io / cloud probes)
      if (req.method === 'GET' && pathname === '/') {
        return sendJson(res, 200, {
          ok: true,
          service: 'LASER CRM Server',
          mode: allowRemoteAdmin ? 'cloud' : 'admin',
          isCloud: allowRemoteAdmin,
          storage: pgPool ? 'postgresql' : 'local-json',
          postgresConnected: Boolean(pgPool),
          timestamp: nowISO(),
        });
      }

      // 1. Health check
      if (req.method === 'GET' && pathname === '/api/health') {
        const currentLan = getLanIPv4Addresses();
        return sendJson(res, 200, {
          ok: true,
          mode: allowRemoteAdmin ? 'cloud' : 'admin',
          isCloud: allowRemoteAdmin,
          storage: pgPool ? 'postgresql' : 'local-json',
          postgresConnected: Boolean(pgPool),
          port,
          lanAddresses: currentLan,
          lanUrls: currentLan.map((ip) => `http://${ip}:${port}`),
          localUrl: `http://127.0.0.1:${port}`,
          connectedEmployees: getConnectedEmployeesList(),
          dbFilePath,
          version: db.version,
          timestamp: nowISO(),
        });
      }

      // 1b. Serve uploaded order photos from PostgreSQL crm_photos (falling back to local disk)
      if ((req.method === 'GET' || req.method === 'HEAD') && pathname.startsWith('/uploads/')) {
        let rawFilename = '';
        try {
          rawFilename = decodeURIComponent(pathname.slice('/uploads/'.length)).trim();
        } catch {
          return sendJson(res, 400, { ok: false, error: 'اسم الملف غير صالح' });
        }
        if (!isValidSafeFilename(rawFilename)) {
          return sendJson(res, 400, { ok: false, error: 'اسم الملف غير صالح' });
        }
        const photo = await loadPhoto(rawFilename);
        if (!photo) {
          return sendJson(res, 404, { ok: false, error: 'الصورة غير موجودة' });
        }
        setCorsHeaders(res);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.writeHead(200, {
          'Content-Type': photo.mimeType,
          'Content-Length': photo.data.length,
        });
        if (req.method === 'HEAD') {
          res.end();
        } else {
          res.end(photo.data);
        }
        return;
      }

      // 1c. Upload order photo (Admin or authenticated Employee) -> stored in crm_photos (and disk fallback)
      if (req.method === 'POST' && (pathname === '/api/uploads' || pathname === '/api/photos')) {
        const role = String(req.headers['x-client-role'] || '').trim();
        const isAdminReq = role === 'admin' && isAuthorizedAdmin(req, parsedUrl);
        if (!isAdminReq) {
          const auth = validateEmployeeRequest(req);
          if (!auth.ok) {
            return sendJson(res, auth.status, { ok: false, code: auth.code, error: auth.error });
          }
        }

        const contentType = String(req.headers['content-type'] || '').toLowerCase();
        let filenameHint = String(req.headers['x-filename'] || parsedUrl.searchParams.get('filename') || '').trim();
        let mimeType = '';
        let fileBuffer = null;

        if (contentType.includes('application/json') || !contentType.startsWith('image/')) {
          const body = await readJsonBody(req);
          filenameHint = String(body.filename || filenameHint || '').trim();
          if (typeof body.dataUrl === 'string' && body.dataUrl.trim()) {
            const parsedImg = parseDataUrlImage(body.dataUrl);
            if (!parsedImg) {
              return sendJson(res, 400, { ok: false, error: 'صيغة الصورة (dataUrl) غير صالحة' });
            }
            mimeType = parsedImg.mimeType;
            fileBuffer = parsedImg.buffer;
          } else if (typeof body.data_base64 === 'string' && body.data_base64.trim()) {
            mimeType = String(body.mime_type || guessMimeTypeFromFilename(filenameHint)).trim() || 'image/jpeg';
            fileBuffer = Buffer.from(body.data_base64.trim(), 'base64');
          } else {
            return sendJson(res, 400, { ok: false, error: 'يرجى إرسال بيانات الصورة' });
          }
        } else {
          mimeType = contentType.split(';')[0].trim() || 'image/jpeg';
          fileBuffer = await readRawBody(req);
        }

        if (!fileBuffer || fileBuffer.length === 0) {
          return sendJson(res, 400, { ok: false, error: 'ملف الصورة فارغ' });
        }

        const saved = await savePhoto(filenameHint, mimeType, fileBuffer);
        return sendJson(res, 201, {
          ok: true,
          filename: saved.filename,
          url: `/uploads/${encodeURIComponent(saved.filename)}`,
          mime_type: saved.mimeType,
          size: saved.size,
          storage: pgPool ? 'postgresql' : 'local-disk',
        });
      }

      // 2. Public active employees list (for Employee login screen, never exposes PINs)
      if (req.method === 'GET' && pathname === '/api/employees/public') {
        const employees = (db.employees || [])
          .filter((e) => e.is_active)
          .map((e) => ({
            id: e.id,
            name: e.name,
            role: e.role,
            is_active: Boolean(e.is_active),
          }));
        return sendJson(res, 200, { ok: true, employees });
      }

      // 3. Employee login (validates PIN and is_active against authoritative server DB)
      if (req.method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const empId = String(body.employee_id || '').trim();
        const pin = normalizeDigits(body.pin_code || '').trim();

        if (!empId || !pin) {
          return sendJson(res, 400, {
            ok: false,
            code: 'MISSING_FIELDS',
            error: 'يرجى اختيار الموظف وإدخال رمز الدخول PIN',
          });
        }

        const emp = (db.employees || []).find((e) => e.id === empId);
        if (!emp) {
          return sendJson(res, 401, {
            ok: false,
            code: 'INVALID_CREDENTIALS',
            error: 'حساب الموظف غير موجود',
          });
        }

        if (!emp.is_active) {
          return sendJson(res, 403, {
            ok: false,
            code: 'EMPLOYEE_DISABLED',
            error: 'تم إيقاف هذا الحساب من قبل الإدارة — لا يمكنك تسجيل الدخول',
          });
        }

        if (normalizeDigits(emp.pin_code).trim() !== pin) {
          return sendJson(res, 401, {
            ok: false,
            code: 'INVALID_PIN',
            error: 'رمز الدخول PIN غير صحيح لهذا الموظف',
          });
        }

        const token = crypto.randomBytes(24).toString('hex');
        activeSessions.set(token, { employeeId: emp.id, createdAt: nowISO() });
        saveSessionsToDisk();

        return sendJson(res, 200, {
          ok: true,
          token,
          employee: {
            id: emp.id,
            name: emp.name,
            pin_code: '',
            role: emp.role,
            is_active: true,
            created_at: emp.created_at,
          },
          snapshot: sanitizeSnapshotForEmployee(db),
        });
      }

      // 4. Employee logout
      if (req.method === 'POST' && pathname === '/api/auth/logout') {
        const token = String(req.headers['x-employee-token'] || '').trim();
        if (token && activeSessions.delete(token)) {
          saveSessionsToDisk();
        }
        for (const c of Array.from(wsClients)) {
          if (c.role === 'employee' && c.token === token) {
            c.close(1000, 'Logged out');
          }
        }
        return sendJson(res, 200, { ok: true });
      }

      // 5. Get snapshot (Admin local/remote OR authenticated active Employee)
      if (req.method === 'GET' && pathname === '/api/snapshot') {
        const role = String(req.headers['x-client-role'] || '').trim();
        if (role === 'admin' && isAuthorizedAdmin(req, parsedUrl)) {
          return sendJson(res, 200, {
            ok: true,
            snapshot: db,
            connectedEmployees: getConnectedEmployeesList(),
          });
        }

        const auth = validateEmployeeRequest(req);
        if (!auth.ok) {
          return sendJson(res, auth.status, { ok: false, code: auth.code, error: auth.error });
        }
        return sendJson(res, 200, { ok: true, snapshot: sanitizeSnapshotForEmployee(db) });
      }

      // 6. Update snapshot (Admin only)
      if (req.method === 'PUT' && pathname === '/api/snapshot') {
        const role = String(req.headers['x-client-role'] || '').trim();
        if (role !== 'admin' || !isAuthorizedAdmin(req, parsedUrl)) {
          return sendJson(res, 403, { ok: false, code: 'ADMIN_ONLY', error: 'صلاحية الإدارة فقط' });
        }

        const body = await readJsonBody(req);
        const incoming = body && body.snapshot ? body.snapshot : body;
        if (!incoming || !Array.isArray(incoming.clients) || !Array.isArray(incoming.orders)) {
          return sendJson(res, 400, { ok: false, error: 'بيانات قاعدة البيانات غير صالحة' });
        }

        const prevEmployees = new Map((db.employees || []).map((e) => [e.id, e]));
        db = normalizeSnapshot(incoming, preferredUrl);
        saveDbToDisk();

        // Detect deactivated, deleted, or PIN-changed employees and kick them immediately
        const nextEmployees = new Map((db.employees || []).map((e) => [e.id, e]));
        for (const [empId, prevEmp] of prevEmployees.entries()) {
          const nextEmp = nextEmployees.get(empId);
          if (!nextEmp) {
            revokeEmployeeAccess(empId, 'تم حذف حسابك من قبل الإدارة');
          } else if (!nextEmp.is_active) {
            revokeEmployeeAccess(empId, 'تم إيقاف حسابك من قبل الإدارة');
          } else if (normalizeDigits(nextEmp.pin_code).trim() !== normalizeDigits(prevEmp.pin_code).trim()) {
            revokeEmployeeAccess(empId, 'تم تعديل رمز الدخول الخاص بك من قبل الإدارة، يرجى إعادة تسجيل الدخول');
          }
        }

        broadcastDbSync();
        return sendJson(res, 200, {
          ok: true,
          snapshot: db,
          connectedEmployees: getConnectedEmployeesList(),
        });
      }

      // 6b. Admin Employee CRUD endpoints (syncs directly with DB and kicks revoked employees)
      if (req.method === 'GET' && pathname === '/api/admin/employees') {
        const role = String(req.headers['x-client-role'] || '').trim();
        if (role !== 'admin' || !isAuthorizedAdmin(req, parsedUrl)) {
          return sendJson(res, 403, { ok: false, code: 'ADMIN_ONLY', error: 'صلاحية الإدارة فقط' });
        }
        return sendJson(res, 200, { ok: true, employees: db.employees || [] });
      }

      if (req.method === 'POST' && pathname === '/api/admin/employees') {
        const role = String(req.headers['x-client-role'] || '').trim();
        if (role !== 'admin' || !isAuthorizedAdmin(req, parsedUrl)) {
          return sendJson(res, 403, { ok: false, code: 'ADMIN_ONLY', error: 'صلاحية الإدارة فقط' });
        }

        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const pinCode = normalizeDigits(body.pin_code || '').trim();
        const empRole = body.role === 'admin' ? 'admin' : 'employee';
        const isActive = body.is_active !== false;

        if (!name) {
          return sendJson(res, 400, { ok: false, error: 'يرجى إدخال اسم الموظف' });
        }
        if (!pinCode) {
          return sendJson(res, 400, { ok: false, error: 'يرجى إدخال رمز الدخول PIN' });
        }

        if (!Array.isArray(db.employees)) db.employees = [];
        if (!db.counters.employee || db.counters.employee < 1) db.counters.employee = db.employees.length + 1;

        let newId = String(body.id || '').trim();
        if (!newId || db.employees.some((e) => e.id === newId)) {
          newId = `EMP-${String(db.counters.employee).padStart(2, '0')}`;
          db.counters.employee += 1;
        } else {
          const match = /^EMP-(\d+)$/i.exec(newId);
          if (match) {
            const num = Number(match[1]);
            if (Number.isFinite(num) && num >= db.counters.employee) {
              db.counters.employee = num + 1;
            }
          }
        }

        const employee = {
          id: newId,
          name,
          pin_code: pinCode,
          role: empRole,
          is_active: isActive,
          created_at: nowISO(),
        };

        db.employees.push(employee);
        saveDbToDisk();
        broadcastDbSync();

        return sendJson(res, 201, {
          ok: true,
          employee,
          snapshot: db,
          connectedEmployees: getConnectedEmployeesList(),
        });
      }

      if (req.method === 'PUT' && pathname.startsWith('/api/admin/employees/')) {
        const role = String(req.headers['x-client-role'] || '').trim();
        if (role !== 'admin' || !isAuthorizedAdmin(req, parsedUrl)) {
          return sendJson(res, 403, { ok: false, code: 'ADMIN_ONLY', error: 'صلاحية الإدارة فقط' });
        }

        const empId = decodeURIComponent(pathname.slice('/api/admin/employees/'.length)).trim();
        const emp = (db.employees || []).find((e) => e.id === empId);
        if (!emp) {
          return sendJson(res, 404, { ok: false, error: 'حساب الموظف غير موجود' });
        }

        const body = await readJsonBody(req);
        const prevPin = normalizeDigits(emp.pin_code).trim();
        const prevActive = Boolean(emp.is_active);

        if (body.name !== undefined) {
          const nextName = String(body.name || '').trim();
          if (!nextName) return sendJson(res, 400, { ok: false, error: 'يرجى إدخال اسم الموظف' });
          emp.name = nextName;
        }
        if (body.pin_code !== undefined) {
          const nextPin = normalizeDigits(body.pin_code || '').trim();
          if (!nextPin) return sendJson(res, 400, { ok: false, error: 'يرجى إدخال رمز الدخول PIN' });
          emp.pin_code = nextPin;
        }
        if (emp.id !== 'EMP-01') {
          if (body.role === 'admin' || body.role === 'employee') {
            emp.role = body.role;
          }
          if (typeof body.is_active === 'boolean') {
            emp.is_active = body.is_active;
          }
        } else {
          emp.role = 'admin';
          emp.is_active = true;
        }

        saveDbToDisk();

        if (!emp.is_active && prevActive) {
          revokeEmployeeAccess(emp.id, 'تم إيقاف حسابك من قبل الإدارة');
        } else if (!emp.is_active) {
          revokeEmployeeAccess(emp.id, 'تم إيقاف حسابك من قبل الإدارة');
        } else if (normalizeDigits(emp.pin_code).trim() !== prevPin) {
          revokeEmployeeAccess(emp.id, 'تم تعديل رمز الدخول الخاص بك من قبل الإدارة، يرجى إعادة تسجيل الدخول');
        }

        broadcastDbSync();
        return sendJson(res, 200, {
          ok: true,
          employee: emp,
          snapshot: db,
          connectedEmployees: getConnectedEmployeesList(),
        });
      }

      if (req.method === 'DELETE' && pathname.startsWith('/api/admin/employees/')) {
        const role = String(req.headers['x-client-role'] || '').trim();
        if (role !== 'admin' || !isAuthorizedAdmin(req, parsedUrl)) {
          return sendJson(res, 403, { ok: false, code: 'ADMIN_ONLY', error: 'صلاحية الإدارة فقط' });
        }

        const empId = decodeURIComponent(pathname.slice('/api/admin/employees/'.length)).trim();
        if (empId === 'EMP-01') {
          return sendJson(res, 400, { ok: false, error: 'لا يمكن حذف حساب المدير الرئيسي' });
        }

        const exists = (db.employees || []).some((e) => e.id === empId);
        if (!exists) {
          return sendJson(res, 404, { ok: false, error: 'حساب الموظف غير موجود' });
        }

        db.employees = db.employees.filter((e) => e.id !== empId);
        saveDbToDisk();
        revokeEmployeeAccess(empId, 'تم حذف حسابك من قبل الإدارة');
        broadcastDbSync();

        return sendJson(res, 200, {
          ok: true,
          deletedId: empId,
          snapshot: db,
          connectedEmployees: getConnectedEmployeesList(),
        });
      }

      // 7. Employee atomic create client
      if (req.method === 'POST' && pathname === '/api/employee/client') {
        const auth = validateEmployeeRequest(req);
        if (!auth.ok) {
          return sendJson(res, auth.status, { ok: false, code: auth.code, error: auth.error });
        }

        const body = await readJsonBody(req);
        const result = applyCreateClient(body, auth.employee);
        if (!result.ok) {
          return sendJson(res, 409, result);
        }

        saveDbToDisk();
        broadcastDbSync();
        return sendJson(res, 200, {
          ok: true,
          client: result.client,
          snapshot: sanitizeSnapshotForEmployee(db),
        });
      }

      // 8. Employee atomic create order
      if (req.method === 'POST' && pathname === '/api/employee/order') {
        const auth = validateEmployeeRequest(req);
        if (!auth.ok) {
          return sendJson(res, auth.status, { ok: false, code: auth.code, error: auth.error });
        }

        const body = await readJsonBody(req);
        const result = applyCreateOrder(body, auth.employee);
        if (!result.ok) {
          return sendJson(res, 400, result);
        }

        saveDbToDisk();
        broadcastDbSync();
        return sendJson(res, 200, {
          ok: true,
          order: result.order,
          invoice: result.invoice,
          snapshot: sanitizeSnapshotForEmployee(db),
        });
      }

      // 9. Employee offline queue batch sync
      if (req.method === 'POST' && pathname === '/api/employee/sync-queue') {
        const auth = validateEmployeeRequest(req);
        if (!auth.ok) {
          return sendJson(res, auth.status, { ok: false, code: auth.code, error: auth.error });
        }

        const body = await readJsonBody(req);
        const items = Array.isArray(body.items) ? body.items : [];
        let syncedCount = 0;
        const failedItems = [];

        for (const item of items) {
          if (!item || typeof item !== 'object') continue;
          if (item.type === 'create_client') {
            const r = applyCreateClient(item.payload || {}, auth.employee);
            if (r.ok) syncedCount += 1;
            else failedItems.push({ queue_id: item.queue_id, error: r.error });
          } else if (item.type === 'create_order') {
            const r = applyCreateOrder(item.payload || {}, auth.employee);
            if (r.ok) syncedCount += 1;
            else failedItems.push({ queue_id: item.queue_id, error: r.error });
          }
        }

        if (syncedCount > 0) {
          saveDbToDisk();
          broadcastDbSync();
        }

        return sendJson(res, 200, {
          ok: true,
          syncedCount,
          failedItems,
          snapshot: sanitizeSnapshotForEmployee(db),
        });
      }

      return sendJson(res, 404, { ok: false, error: 'Endpoint not found' });
    } catch (err) {
      if (err && err.message === 'PAYLOAD_TOO_LARGE') {
        return sendJson(res, 413, { ok: false, error: 'حجم البيانات كبير جداً' });
      }
      if (err && err.message === 'INVALID_JSON') {
        return sendJson(res, 400, { ok: false, error: 'صيغة JSON غير صالحة' });
      }
      console.error('[LASER CRM Server] Request error:', err);
      return sendJson(res, 500, { ok: false, error: 'خطأ داخلي في الخادم' });
    }
  });

  // WebSocket Upgrade Handler (/ws)
  server.on('upgrade', (req, socket) => {
    try {
      const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      if (parsedUrl.pathname !== '/ws') {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      const key = req.headers['sec-websocket-key'];
      if (!key) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      const role = parsedUrl.searchParams.get('role') === 'admin' ? 'admin' : 'employee';
      const employeeId = (parsedUrl.searchParams.get('employeeId') || '').trim();
      const token = (parsedUrl.searchParams.get('token') || '').trim();

      // Accept WebSocket handshake first so we can send structured FORCE_LOGOUT / AUTH_ERROR frames cleanly
      const acceptKey = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          `Sec-WebSocket-Accept: ${acceptKey}\r\n\r\n`
      );

      let employeeName = null;
      if (role === 'admin') {
        if (!isAuthorizedAdmin(req, parsedUrl)) {
          const msg = JSON.stringify({
            type: 'AUTH_ERROR',
            code: 'ADMIN_ONLY',
            reason: 'غير مصرح بالاتصال كإدارة بهذا الخادم',
          });
          socket.write(encodeWsFrame(0x1, Buffer.from(msg, 'utf8')));
          setTimeout(() => {
            try {
              socket.end(encodeWsFrame(0x8, Buffer.alloc(0)));
            } catch {
              socket.destroy();
            }
          }, 50);
          return;
        }
      } else {
        const emp = (db.employees || []).find((e) => e.id === employeeId);
        if (!emp || !emp.is_active) {
          const msg = JSON.stringify({
            type: 'FORCE_LOGOUT',
            employee_id: employeeId,
            reason: 'تم إيقاف حسابك من قبل الإدارة',
          });
          socket.write(encodeWsFrame(0x1, Buffer.from(msg, 'utf8')));
          setTimeout(() => {
            try {
              socket.end(encodeWsFrame(0x8, Buffer.alloc(0)));
            } catch {
              socket.destroy();
            }
          }, 50);
          return;
        }
        const sess = activeSessions.get(token);
        if (!sess || sess.employeeId !== employeeId) {
          const msg = JSON.stringify({
            type: 'AUTH_ERROR',
            code: 'SESSION_EXPIRED',
            reason: 'انتهت جلسة الدخول، يرجى إعادة تسجيل الدخول',
          });
          socket.write(encodeWsFrame(0x1, Buffer.from(msg, 'utf8')));
          setTimeout(() => {
            try {
              socket.end(encodeWsFrame(0x8, Buffer.alloc(0)));
            } catch {
              socket.destroy();
            }
          }, 50);
          return;
        }
        employeeName = emp.name;
      }

      const wsClient = createWsClient(
        socket,
        { role, employeeId, employeeName, token },
        (client, msg) => {
          if (msg && msg.type === 'PING') {
            client.missedPongs = 0;
            client.sendJSON({ type: 'PONG', ts: Date.now() });
          }
        },
        (client) => {
          wsClients.delete(client);
          if (client.role === 'employee') {
            broadcastClientsStatus();
          }
        }
      );

      wsClients.add(wsClient);

      wsClient.sendJSON({
        type: 'WELCOME',
        role,
        serverTime: nowISO(),
        connectedEmployees: getConnectedEmployeesList(),
      });
      wsClient.sendJSON({
        type: 'DB_SYNC',
        snapshot: role === 'admin' ? db : sanitizeSnapshotForEmployee(db),
      });

      if (role === 'employee') {
        broadcastClientsStatus();
      }
    } catch (err) {
      console.error('[LASER CRM Server] WS upgrade error:', err);
      try {
        socket.destroy();
      } catch {
        // ignore
      }
    }
  });

  // Periodic heartbeat ping every 10s to prune dead connections
  const heartbeatInterval = setInterval(() => {
    for (const c of Array.from(wsClients)) {
      if (c.missedPongs >= 2) {
        c.close(1001, 'Ping timeout');
        continue;
      }
      c.missedPongs += 1;
      c.ping();
    }
  }, 10000);
  if (typeof heartbeatInterval.unref === 'function') {
    heartbeatInterval.unref();
  }

  return new Promise((resolve, reject) => {
    server.once('error', (err) => {
      clearInterval(heartbeatInterval);
      if (pgPool) {
        pgPool.end().catch(() => {});
      }
      reject(err);
    });

    server.listen(port, '0.0.0.0', () => {
      const actualPort = server.address().port;
      const getInfo = () => {
        const addrs = getLanIPv4Addresses();
        return {
          running: true,
          mode: allowRemoteAdmin ? 'cloud' : 'admin',
          isCloud: allowRemoteAdmin,
          storage: pgPool ? 'postgresql' : 'local-json',
          postgresConnected: Boolean(pgPool),
          port: actualPort,
          localUrl: `http://127.0.0.1:${actualPort}`,
          lanAddresses: addrs,
          lanUrls: addrs.map((ip) => `http://${ip}:${actualPort}`),
          dbFilePath,
          connectedEmployees: getConnectedEmployeesList(),
        };
      };

      console.log(
        `[LASER CRM Server] Listening on http://0.0.0.0:${actualPort} (mode: ${allowRemoteAdmin ? 'cloud' : 'local-lan'}, storage: ${pgPool ? 'postgresql' : dbFilePath})`
      );

      resolve({
        server,
        port: actualPort,
        localUrl: `http://127.0.0.1:${actualPort}`,
        dbFilePath,
        storage: pgPool ? 'postgresql' : 'local-json',
        getInfo,
        async close() {
          clearInterval(heartbeatInterval);
          for (const c of Array.from(wsClients)) {
            c.close(1001, 'Server shutting down');
          }
          await new Promise((resClose) => {
            server.close(() => resClose());
          });
          await Promise.allSettled([pgDbWriteChain, pgSessionsWriteChain]);
          if (pgPool) {
            try {
              await pgPool.end();
            } catch (err) {
              console.error('[LASER CRM Server] Error closing PostgreSQL pool:', err);
            }
          }
        },
      });
    });
  });
}

module.exports = { startAdminServer };

if (require.main === module) {
  const port = Number(process.env.PORT || process.env.LASER_CRM_PORT || DEFAULT_PORT);
  const dataDir = process.env.DATA_DIR || process.env.LASER_CRM_DATA_DIR || path.join(process.cwd(), 'data');
  startAdminServer({
    userDataDir: dataDir,
    port,
    allowRemoteAdmin: true,
    adminKey: process.env.ADMIN_KEY || '',
    databaseUrl: process.env.DATABASE_URL || '',
  })
    .then((handle) => {
      const shutdown = () => {
        Promise.resolve(handle.close()).finally(() => process.exit(0));
      };
      process.on('SIGTERM', shutdown);
      process.on('SIGINT', shutdown);
    })
    .catch((err) => {
      console.error('[LASER CRM Server] Startup error:', err);
      process.exit(1);
    });
}
