/**
 * Source Query Protocol — A2S_INFO
 * Реализация на чистом Node.js (dgram) без сторонних библиотек.
 * Поддерживает challenge-response (патч декабря 2020).
 *
 * Valve Developer Wiki:
 * https://developer.valvesoftware.com/wiki/Server_Queries
 */

"use strict";

const dgram = require("dgram");

// ─── Константы протокола ───────────────────────────────────────────────────

const HEADER          = Buffer.from([0xff, 0xff, 0xff, 0xff]);
const A2S_INFO_QUERY  = Buffer.from([0x54, ...Buffer.from("Source Engine Query\0")]);
const A2S_PLAYER_REQ  = Buffer.from([0x55]); // + 4 bytes challenge
const S2C_CHALLENGE   = 0x41; // 'A' — сервер просит challenge
const A2S_INFO_REPLY  = 0x49; // 'I'
const A2S_PLAYER_REPLY = 0x44; // 'D'

// ─── Утилиты парсинга буфера ───────────────────────────────────────────────

/**
 * Читает null-terminated строку из буфера начиная с позиции offset.
 * Возвращает { value: string, offset: number }.
 */
function readString(buf, offset) {
  const end = buf.indexOf(0x00, offset);
  if (end === -1) return { value: buf.slice(offset).toString("utf8"), offset: buf.length };
  return { value: buf.slice(offset, end).toString("utf8"), offset: end + 1 };
}

// ─── Основная функция запроса ──────────────────────────────────────────────

/**
 * Отправляет UDP-пакет и ждёт ответа.
 * @param {Buffer}  packet   — пакет для отправки
 * @param {string}  host
 * @param {number}  port
 * @param {number}  timeout  — мс
 * @returns {Promise<Buffer>}
 */
function sendAndReceive(packet, host, port, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket("udp4");
    let timer;

    const cleanup = () => {
      clearTimeout(timer);
      try { socket.close(); } catch (_) { /* already closed */ }
    };

    timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timeout: сервер не ответил за " + timeout + " мс"));
    }, timeout);

    socket.once("message", (msg) => {
      cleanup();
      resolve(msg);
    });

    socket.once("error", (err) => {
      cleanup();
      reject(err);
    });

    socket.send(packet, port, host, (err) => {
      if (err) { cleanup(); reject(err); }
    });
  });
}

// ─── A2S_INFO ─────────────────────────────────────────────────────────────

/**
 * Делает запрос A2S_INFO к Source-серверу.
 * Автоматически обрабатывает challenge-response.
 *
 * @param {string} host
 * @param {number} port
 * @param {number} timeout мс (по умолчанию 5000)
 * @returns {Promise<ServerInfo>}
 */
async function queryInfo(host, port, timeout = 5000) {
  // Шаг 1: первый запрос (без challenge)
  let request = Buffer.concat([HEADER, A2S_INFO_QUERY]);
  let response = await sendAndReceive(request, host, port, timeout);

  // Пропускаем 4-байтовый header (FF FF FF FF)
  let offset = 4;
  const type = response[offset++];

  // Шаг 2: если сервер ответил challenge (0x41) — повторяем запрос с ним
  if (type === S2C_CHALLENGE) {
    const challenge = response.slice(offset, offset + 4);
    request = Buffer.concat([HEADER, A2S_INFO_QUERY, challenge]);
    response = await sendAndReceive(request, host, port, timeout);
    offset = 4;
    const newType = response[offset++];
    if (newType !== A2S_INFO_REPLY) {
      throw new Error(`Неожиданный тип ответа: 0x${newType.toString(16)}`);
    }
  } else if (type !== A2S_INFO_REPLY) {
    throw new Error(`Неожиданный тип ответа: 0x${type.toString(16)}`);
  }

  // ── Парсинг ответа A2S_INFO ──────────────────────────────────────────────
  const version = response[offset++];

  let r;
  r = readString(response, offset); const name = r.value;      offset = r.offset;
  r = readString(response, offset); const map = r.value;       offset = r.offset;
  r = readString(response, offset); const folder = r.value;    offset = r.offset;
  r = readString(response, offset); const game = r.value;      offset = r.offset;

  const appId      = response.readInt16LE(offset); offset += 2;
  const players    = response[offset++];
  const maxPlayers = response[offset++];
  const bots       = response[offset++];
  const serverType = String.fromCharCode(response[offset++]);
  const os         = String.fromCharCode(response[offset++]);
  const password   = response[offset++] === 1;
  const vac        = response[offset++] === 1;

  r = readString(response, offset); const gameVersion = r.value; offset = r.offset;

  return {
    version,
    name,
    map,
    folder,
    game,
    appId,
    players,
    maxPlayers,
    bots,
    serverType, // 'd' = dedicated, 'l' = listen, 'p' = SourceTV proxy
    os,         // 'l' = Linux, 'w' = Windows, 'm' = macOS
    password,
    vac,
    gameVersion,
  };
}

// ─── A2S_PLAYER ───────────────────────────────────────────────────────────

/**
 * Делает запрос A2S_PLAYER.
 * Возвращает список игроков [{index, name, score, duration}].
 *
 * @param {string} host
 * @param {number} port
 * @param {number} timeout мс
 * @returns {Promise<Player[]>}
 */
async function queryPlayers(host, port, timeout = 5000) {
  // Сначала получаем challenge
  const challengeReq = Buffer.concat([HEADER, A2S_PLAYER_REQ, Buffer.from([0xff, 0xff, 0xff, 0xff])]);
  const challengeRes = await sendAndReceive(challengeReq, host, port, timeout);

  let offset = 4;
  const cType = challengeRes[offset++];
  if (cType !== S2C_CHALLENGE) {
    throw new Error(`A2S_PLAYER challenge: ожидался 0x41, получен 0x${cType.toString(16)}`);
  }
  const challenge = challengeRes.slice(offset, offset + 4);

  // Теперь реальный запрос
  const request = Buffer.concat([HEADER, A2S_PLAYER_REQ, challenge]);
  const response = await sendAndReceive(request, host, port, timeout);

  offset = 4;
  const type = response[offset++];
  if (type !== A2S_PLAYER_REPLY) {
    throw new Error(`A2S_PLAYER reply: ожидался 0x44, получен 0x${type.toString(16)}`);
  }

  const count = response[offset++];
  const players = [];

  for (let i = 0; i < count; i++) {
    const index = response[offset++];
    const r = readString(response, offset);
    const name = r.value; offset = r.offset;
    const score    = response.readInt32LE(offset); offset += 4;
    const duration = response.readFloatLE(offset); offset += 4;
    players.push({ index, name, score, duration });
  }

  return players;
}

// ─── Экспорт ──────────────────────────────────────────────────────────────

module.exports = { queryInfo, queryPlayers };