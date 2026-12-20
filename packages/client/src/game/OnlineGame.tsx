// Online-Modus: verbindet sich mit dem Server, erstellt einen Raum oder tritt einem bei.
import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { DeckList, GameView, PlayerId } from '@naruto-tcg/shared';
import { Board } from './Board.tsx';
import type { PlayerAction } from './helpers.ts';

// Entwicklung (Vite auf Port 5173/4173): Server auf derselben Adresse, Port 3001.
// Im Betrieb liefert der Server die Webseite selbst aus, dann ist es dieselbe Adresse.
const DEV_PORTS = ['5173', '4173'];
const SERVER_URL =
  import.meta.env.VITE_SERVER_URL ?? (DEV_PORTS.includes(location.port) ? `${location.protocol}//${location.hostname}:3001` : location.origin);

interface Props {
  deck: DeckList;
  joinCode: string | null; // null = Raum erstellen
  showImages: boolean;
  onLeave: () => void;
}

interface Reply {
  ok: boolean;
  error?: string;
  code?: string;
  player?: PlayerId;
}

export function OnlineGame({ deck, joinCode, showImages, onLeave }: Props) {
  const socketRef = useRef<Socket | null>(null);
  const [status, setStatus] = useState('Connecting to the server …');
  const [code, setCode] = useState<string | null>(null);
  const [view, setView] = useState<GameView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const socket = io(SERVER_URL, { transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    socket.on('connect', () => {
      const handle = (r: Reply) => {
        if (!r.ok) {
          setStatus(`Error: ${r.error}`);
          return;
        }
        setCode(r.code ?? null);
        setStatus(joinCode ? 'Joined, the game is starting …' : 'Waiting for your opponent …');
      };
      if (joinCode) socket.emit('joinRoom', joinCode, deck, handle);
      else socket.emit('createRoom', deck, handle);
    });
    socket.on('connect_error', () => setStatus(`Cannot reach the server (${SERVER_URL}). Is "npm run dev" running?`));
    socket.on('state', (v: GameView) => {
      setView(v);
      setNotice(null);
    });
    socket.on('opponentLeft', () => setNotice('Your opponent has left the game.'));
    return () => {
      socket.disconnect();
    };
  }, [deck, joinCode]);

  function act(a: PlayerAction) {
    if (!view) return;
    socketRef.current?.emit('action', { ...a, player: view.me }, (r: Reply) => setError(r.ok ? null : (r.error ?? 'Unknown error')));
  }

  if (!view) {
    return (
      <div className="lobby-wait">
        <h2>Online game</h2>
        <p>{status}</p>
        {code && !joinCode && (
          <p className="room-code">
            Room code: <strong>{code}</strong>
            <br />
            <small>Send this code to your opponent. They enter it under “Join room”.</small>
          </p>
        )}
        <button className="secondary" onClick={onLeave}>Cancel</button>
      </div>
    );
  }

  const names = view.me === 'p1' ? { p1: 'You', p2: 'Opponent' } : { p1: 'Opponent', p2: 'You' };
  return (
    <Board
      view={view}
      names={names}
      act={act}
      error={error}
      onDismissError={() => setError(null)}
      showImages={showImages}
      onLeave={onLeave}
      onRestart={() => socketRef.current?.emit('rematch', (r: Reply) => !r.ok && setError(r.error ?? null))}
      notice={notice}
    />
  );
}
