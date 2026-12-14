/**
 * webcheck.js — утилиты для проверки веб-сервиса:
 *   - HTTP/HTTPS статус и время ответа
 *   - SSL/TLS сертификат (срок действия, издатель, CN)
 *   - DNS резолюция (A, AAAA, MX, NS, TXT)
 *   - WHOIS (через TCP-соединение с whois-сервером)
 */

'use strict';

const https   = require('https');
const http    = require('http');
const dns     = require('dns').promises;
const net     = require('net');
const tls     = require('tls');

// ─────────────────────────────────────────────
// 1. HTTP / HTTPS — статус и время ответа
// ─────────────────────────────────────────────

/**
 * Проверяет HTTP/HTTPS эндпоинт.
 * @param {string} target  — домен или полный URL (с или без схемы)
 * @param {number} [timeoutMs=8000]
 * @returns {Promise<{
 *   url: string,
 *   statusCode: number|null,
 *   statusText: string,
 *   responseTimeMs: number,
 *   redirectTo: string|null,
 *   error: string|null
 * }>}
 */
async function checkHttp(target, timeoutMs = 8000) {
  // нормализуем URL: если нет схемы — пробуем https
  const rawUrl = /^https?:\/\//i.test(target) ? target : `https://${target}`;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return { url: rawUrl, statusCode: null, statusText: '—', responseTimeMs: 0, redirectTo: null, error: 'Неверный URL' };
  }

  const lib = url.protocol === 'http:' ? http : https;
  const start = Date.now();

  return new Promise((resolve) => {
    const req = lib.request(
      url,
      {
        method: 'HEAD',
        timeout: timeoutMs,
        headers: { 'User-Agent': 'Discord-WebCheck-Bot/1.0' },
        // не следуем редиректам — фиксируем их
        maxRedirects: 0,
      },
      (res) => {
        const responseTimeMs = Date.now() - start;
        const statusCode = res.statusCode ?? null;
        const redirectTo = [301, 302, 303, 307, 308].includes(statusCode)
          ? (res.headers.location ?? null)
          : null;

        res.resume(); // consume body
        resolve({
          url: url.href,
          statusCode,
          statusText: statusMessage(statusCode),
          responseTimeMs,
          redirectTo,
          error: null,
        });
      }
    );

    req.on('error', (e) => {
      resolve({
        url: url.href,
        statusCode: null,
        statusText: '—',
        responseTimeMs: Date.now() - start,
        redirectTo: null,
        error: e.message,
      });
    });

    req.on('timeout', () => {
      req.destroy();
      resolve({
        url: url.href,
        statusCode: null,
        statusText: '—',
        responseTimeMs: timeoutMs,
        redirectTo: null,
        error: `Тайм-аут (>${timeoutMs} мс)`,
      });
    });

    req.end();
  });
}

// ─────────────────────────────────────────────
// 2. SSL / TLS — информация о сертификате
// ─────────────────────────────────────────────

/**
 * Получает информацию об SSL/TLS-сертификате домена.
 * @param {string} hostname
 * @param {number} [port=443]
 * @param {number} [timeoutMs=8000]
 * @returns {Promise<{
 *   valid: boolean,
 *   subject: string,
 *   issuer: string,
 *   validFrom: string,
 *   validTo: string,
 *   daysLeft: number,
 *   protocol: string,
 *   error: string|null
 * }>}
 */
async function checkSsl(hostname, port = 443, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const socket = tls.connect(
      { host: hostname, port, servername: hostname, rejectUnauthorized: false },
      () => {
        try {
          const cert = socket.getPeerCertificate(false);
          const proto = socket.getProtocol();

          if (!cert || !cert.subject) {
            socket.destroy();
            return resolve({ valid: false, subject: '—', issuer: '—', validFrom: '—', validTo: '—', daysLeft: 0, protocol: proto, error: 'Сертификат не получен' });
          }

          const validFrom = new Date(cert.valid_from);
          const validTo   = new Date(cert.valid_to);
          const now       = new Date();
          const daysLeft  = Math.floor((validTo - now) / 86_400_000);
          const valid     = socket.authorized || daysLeft > 0;

          socket.destroy();
          resolve({
            valid,
            subject : certName(cert.subject),
            issuer  : certName(cert.issuer),
            validFrom: fmtDate(validFrom),
            validTo  : fmtDate(validTo),
            daysLeft,
            protocol : proto ?? '—',
            error    : null,
          });
        } catch (e) {
          socket.destroy();
          resolve({ valid: false, subject: '—', issuer: '—', validFrom: '—', validTo: '—', daysLeft: 0, protocol: '—', error: e.message });
        }
      }
    );

    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      resolve({ valid: false, subject: '—', issuer: '—', validFrom: '—', validTo: '—', daysLeft: 0, protocol: '—', error: `Тайм-аут TLS (>${timeoutMs} мс)` });
    });

    socket.on('error', (e) => {
      resolve({ valid: false, subject: '—', issuer: '—', validFrom: '—', validTo: '—', daysLeft: 0, protocol: '—', error: e.message });
    });
  });
}

// ─────────────────────────────────────────────
// 3. DNS — A, AAAA, MX, NS, TXT записи
// ─────────────────────────────────────────────

/**
 * Резолвит набор DNS-записей для домена.
 * @param {string} hostname
 * @returns {Promise<{
 *   a    : string[],
 *   aaaa : string[],
 *   mx   : string[],
 *   ns   : string[],
 *   txt  : string[],
 *   cname: string|null,
 *   error: string|null
 * }>}
 */
async function checkDns(hostname) {
  const safeResolve = async (fn) => { try { return await fn(); } catch { return []; } };

  const [a, aaaa, mx, ns, txt, cname] = await Promise.all([
    safeResolve(() => dns.resolve4(hostname)),
    safeResolve(() => dns.resolve6(hostname)),
    safeResolve(() => dns.resolveMx(hostname).then(r => r.sort((x,y) => x.priority - y.priority).map(r => `${r.exchange} (pri ${r.priority})`))),
    safeResolve(() => dns.resolveNs(hostname)),
    safeResolve(() => dns.resolveTxt(hostname).then(r => r.map(a => a.join('')))),
    safeResolve(() => dns.resolveCname(hostname).then(r => r[0] ?? null)).catch(() => null),
  ]);

  return { a, aaaa, mx, ns, txt, cname, error: (a.length === 0 && aaaa.length === 0) ? 'A/AAAA записи не найдены' : null };
}

// ─────────────────────────────────────────────
// 4. WHOIS — через TCP-соединение (порт 43)
// ─────────────────────────────────────────────

/**
 * Выполняет WHOIS-запрос через TCP (RFC 3912).
 * Определяет подходящий WHOIS-сервер по TLD.
 * @param {string} hostname
 * @param {number} [timeoutMs=10000]
 * @returns {Promise<{
 *   raw       : string,
 *   registrar : string,
 *   createdAt : string,
 *   expiresAt : string,
 *   updatedAt : string,
 *   nameServers: string[],
 *   status    : string[],
 *   error     : string|null
 * }>}
 */
async function checkWhois(hostname, timeoutMs = 10_000) {
  // Шаг 1: Узнаём WHOIS-сервер для TLD через iana
  const tld = hostname.split('.').pop().toLowerCase();
  let whoisServer = await resolveWhoisServer(tld);
  if (!whoisServer) whoisServer = `whois.nic.${tld}`;

  // Шаг 2: Делаем запрос
  let raw;
  try {
    raw = await whoisQuery(whoisServer, hostname, timeoutMs);
  } catch (e) {
    return { raw: '', registrar: '—', createdAt: '—', expiresAt: '—', updatedAt: '—', nameServers: [], status: [], error: e.message };
  }

  // Шаг 3: Если есть вложенный WHOIS-сервер (Registrar WHOIS Server) — делаем второй запрос
  const nested = extractField(raw, /registrar whois server\s*:\s*(.+)/i);
  if (nested) {
    try {
      const raw2 = await whoisQuery(nested.trim(), hostname, timeoutMs);
      if (raw2.length > raw.length) raw = raw2;
    } catch { /* используем первый ответ */ }
  }

  return parseWhois(raw);
}

// ─────────────────────────────────────────────
// Внутренние хелперы
// ─────────────────────────────────────────────

/** Получает WHOIS-сервер для TLD через IANA */
async function resolveWhoisServer(tld) {
  try {
    const raw = await whoisQuery('whois.iana.org', tld, 6000);
    return extractField(raw, /whois\s*:\s*(.+)/i);
  } catch {
    return null;
  }
}

/** Выполняет TCP WHOIS-запрос */
function whoisQuery(server, query, timeoutMs) {
  return new Promise((resolve, reject) => {
    let data = '';
    const socket = net.createConnection({ host: server, port: 43 }, () => {
      socket.write(`${query}\r\n`);
    });
    socket.setEncoding('utf8');
    socket.setTimeout(timeoutMs);
    socket.on('data', (chunk) => { data += chunk; });
    socket.on('end',  () => resolve(data));
    socket.on('timeout', () => { socket.destroy(); reject(new Error(`WHOIS тайм-аут (${server})`)); });
    socket.on('error', reject);
  });
}

/** Парсит сырой WHOIS-текст в структурированный объект */
function parseWhois(raw) {
  const get  = (re) => extractField(raw, re) ?? '—';
  const getArr = (re) => {
    const matches = [];
    let m;
    const globalRe = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    while ((m = globalRe.exec(raw)) !== null) {
      const val = m[1].trim();
      if (val && !matches.includes(val)) matches.push(val);
    }
    return matches;
  };

  const registrar  = get(/registrar\s*:\s*(.+)/i);
  const createdAt  = get(/creat(?:ion|ed)[^:]*:\s*(.+)/i);
  const expiresAt  = get(/expir(?:y|ation|es)[^:]*:\s*(.+)/i);
  const updatedAt  = get(/updat(?:ed|e)[^:]*:\s*(.+)/i);
  const nameServers = getArr(/name\s*server\s*:\s*(.+)/i);
  const status      = getArr(/(?:domain\s+)?status\s*:\s*(.+)/i);

  return { raw, registrar, createdAt, expiresAt, updatedAt, nameServers: nameServers.slice(0, 6), status: status.slice(0, 6), error: null };
}

/** Извлекает первое совпадение regex (группа 1) */
function extractField(text, re) {
  const m = text.match(re);
  return m ? m[1].trim() : null;
}

/** Читаемое имя из объекта сертификата {CN, O, ...} */
function certName(obj) {
  if (!obj) return '—';
  return obj.CN ?? obj.O ?? Object.values(obj)[0] ?? '—';
}

/** Форматирует дату */
function fmtDate(d) {
  if (!(d instanceof Date) || isNaN(d)) return '—';
  return d.toISOString().slice(0, 10);
}

/** HTTP статус → текстовое описание */
function statusMessage(code) {
  const map = {
    200: 'OK', 201: 'Created', 204: 'No Content',
    301: 'Moved Permanently', 302: 'Found', 304: 'Not Modified',
    307: 'Temporary Redirect', 308: 'Permanent Redirect',
    400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden',
    404: 'Not Found', 405: 'Method Not Allowed', 429: 'Too Many Requests',
    500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable',
    504: 'Gateway Timeout',
  };
  return map[code] ?? (code ? `HTTP ${code}` : '—');
}

module.exports = { checkHttp, checkSsl, checkDns, checkWhois };
