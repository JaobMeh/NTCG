// Echtzeit-Server: verwaltet private Räume und ist die einzige Stelle, die den Spielzustand ändert.
// Clients schicken nur Aktionen; der Server prüft sie mit der Engine und verteilt das Ergebnis.
// Jeder Spieler bekommt nur seine eigene Sicht (verdeckte Karten und das Deck des Gegners bleiben geheim).

import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import {
  TESTMODE_RULES,
  createGame,
  createView,
  tryAction,
  type Action,
  type DeckList,
  type GameState,
  type PlayerId,
} from '@naruto-tcg/shared';

interface Room {
  code: string;
  sockets: Partial<Record<PlayerId, string>>;
  decks: Partial<Record<PlayerId, DeckList>>;
  state: GameState | null;
}

const rooms = new Map<string, Room>();
const PORT = Number(process.env.PORT ?? 3001);

// Im Betrieb liefert der Server auch die gebaute Webseite aus (packages/client/dist), damit alles unter
// einer Adresse läuft. Ohne Build (Entwicklung) antwortet er nur mit einem Lebenszeichen.
const CLIENT_DIST = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../client/dist');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json',
};

const http = createServer((req, res) => {
  if (!existsSync(join(CLIENT_DIST, 'index.html'))) {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('NTCG server is running.');
    return;
  }
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = normalize(join(CLIENT_DIST, urlPath));
  if (!file.startsWith(CLIENT_DIST)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(CLIENT_DIST, 'index.html'); // Seite neu laden geht immer
  const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
  const cache = file.includes(`${join(CLIENT_DIST, 'assets')}`) ? 'public, max-age=31536000, immutable' : 'no-cache';
  res.writeHead(200, { 'content-type': type, 'cache-control': cache });
  res.end(readFileSync(file));
});
// Im Testbetrieb sind alle Herkünfte erlaubt; für den echten Betrieb CLIENT_ORIGIN setzen.
const io = new Server(http, { cors: { origin: process.env.CLIENT_ORIGIN ?? '*' } });

function newCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code: string;
  do code = Array.from({ length: 5 }, () => chars[randomInt(chars.length)]).join('');
  while (rooms.has(code));
  return code;
}

function broadcast(room: Room) {
  if (!room.state) return;
  for (const p of ['p1', 'p2'] as const) {
    const sid = room.sockets[p];
    if (sid) io.to(sid).emit('state', createView(room.state, p));
  }
}

/** Antwort-Funktion absichern: Ein fehlerhafter Client soll den Server nicht abstürzen lassen. */
function safeReply(reply: unknown): (r: unknown) => void {
  return typeof reply === 'function' ? (reply as (r: unknown) => void) : () => {};
}

/** Raum verlassen (beim Trennen oder wenn ein Spieler einen neuen Raum öffnet). */
function leaveRoom(room: Room, me: PlayerId) {
  if (room.sockets[me] === undefined) return;
  delete room.sockets[me];
  const other = room.sockets[me === 'p1' ? 'p2' : 'p1'];
  if (other) io.to(other).emit('opponentLeft');
  if (!room.sockets.p1 && !room.sockets.p2) rooms.delete(room.code);
}

function startGame(room: Room) {
  room.state = createGame({
    decks: { p1: room.decks.p1!, p2: room.decks.p2! },
    rules: TESTMODE_RULES,
    seed: randomInt(2 ** 31),
    firstPlayer: randomInt(2) === 0 ? 'p1' : 'p2', // wie Münzwurf
  });
}

io.on('connection', (socket) => {
  let room: Room | null = null;
  let me: PlayerId | null = null;

  socket.on('createRoom', (deck: DeckList, rawReply: unknown) => {
    const reply = safeReply(rawReply);
    if (room && me) leaveRoom(room, me);
    const code = newCode();
    room = { code, sockets: { p1: socket.id }, decks: { p1: deck }, state: null };
    rooms.set(code, room);
    me = 'p1';
    reply({ ok: true, code, player: me });
  });

  socket.on('joinRoom', (code: string, deck: DeckList, rawReply: unknown) => {
    const reply = safeReply(rawReply);
    const r = rooms.get(String(code ?? '').trim().toUpperCase());
    if (!r) return reply({ ok: false, error: 'Room not found.' });
    if (r.sockets.p2) return reply({ ok: false, error: 'This room is already full.' });
    if (r === room) return reply({ ok: false, error: 'You are already in this room.' });
    if (room && me) leaveRoom(room, me);
    r.sockets.p2 = socket.id;
    r.decks.p2 = deck;
    room = r;
    me = 'p2';
    try {
      startGame(r);
    } catch (e) {
      delete r.sockets.p2;
      room = null;
      me = null;
      return reply({ ok: false, error: (e as Error).message });
    }
    reply({ ok: true, code: r.code, player: me });
    broadcast(r);
  });

  socket.on('action', (action: Action, rawReply: unknown) => {
    const reply = safeReply(rawReply);
    if (!room?.state || !me) return reply({ ok: false, error: 'You are not in a running game.' });
    if (!action || typeof action !== 'object' || typeof action.type !== 'string') return reply({ ok: false, error: 'Invalid action.' });
    if (action.player !== me) return reply({ ok: false, error: 'You can only act for yourself.' });
    let result: ReturnType<typeof tryAction>;
    try {
      result = tryAction(room.state, action);
    } catch (e) {
      // Ein unerwarteter Engine-Fehler soll nur diese Aktion ablehnen, nicht den ganzen Server beenden.
      console.error('Engine error', action, e);
      return reply({ ok: false, error: 'Something went wrong with this action.' });
    }
    if (!result.ok) return reply(result);
    room.state = result.state;
    reply({ ok: true });
    broadcast(room);
  });

  socket.on('rematch', (rawReply: unknown) => {
    const reply = safeReply(rawReply);
    if (!room || room.state?.phase !== 'gameOver' || !room.sockets.p1 || !room.sockets.p2) {
      return reply({ ok: false, error: 'A rematch is only possible after the game is over and both players are present.' });
    }
    try {
      startGame(room);
    } catch (e) {
      return reply({ ok: false, error: (e as Error).message });
    }
    reply({ ok: true });
    broadcast(room);
  });

  socket.on('disconnect', () => {
    // TODO (Phase 2): Reconnect – Raum eine Weile offen halten statt ihn zu löschen.
    if (room && me) leaveRoom(room, me);
  });
});

http.listen(PORT, () => {
  console.log(`NTCG server running on port ${PORT}.`);
});
