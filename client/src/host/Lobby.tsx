/** Host lobby: room code, big QR code, players, game settings, voice settings, start. */
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { C2S, THEME_PRESETS, TIMER_LIMITS, type HostView, type Settings, type Tone } from '@mafia/shared';
import { request } from '../socket';
import { VoicePanel } from './VoicePanel';

export function Lobby({ view, onStart, onNewRoom }: { view: HostView; onStart: () => void; onNewRoom: () => void }) {
  const [qr, setQr] = useState<string>('');
  useEffect(() => {
    QRCode.toDataURL(view.joinUrl, { width: 520, margin: 1, color: { dark: '#000000', light: '#ffffff' } })
      .then(setQr)
      .catch(() => setQr(''));
  }, [view.joinUrl]);

  const count = view.players.length;
  const need = Math.max(0, view.minPlayers - count);
  const joinBase = view.joinUrl.replace(/\/[A-Z]{4}$/, '');

  return (
    <div className="mx-auto grid max-w-7xl gap-8 p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* Join info */}
      <section className="card flex flex-col items-center gap-5 text-center">
        <h1 className="font-display text-5xl font-bold tracking-tight text-red-600">MAFIA</h1>
        {qr ? <img src={qr} alt="QR code to join" className="w-80 max-w-full rounded-2xl bg-white p-3" /> : <div className="h-80" />}
        <div>
          <div className="label">Room code</div>
          <div className="font-mono text-7xl font-bold tracking-[0.2em]">{view.code}</div>
        </div>
        <p className="text-lg text-neutral-400">
          Scan the code, or go to <span className="font-mono text-neutral-100">{joinBase}</span>
        </p>
        {/localhost|127\.0\.0\.1/.test(view.joinUrl) && (
          <p className="rounded-lg bg-amber-900/50 p-3 text-amber-200">
            The join link uses localhost, so phones can't reach it. Set PUBLIC_HOST in .env to this laptop's Wi-Fi IP.
          </p>
        )}
        <button className="text-sm text-neutral-500 underline" onClick={onNewRoom}>
          Start a new room
        </button>
      </section>

      <div className="flex flex-col gap-6">
        {/* Players */}
        <section className="card">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-2xl font-semibold">Players</h2>
            <span className="text-neutral-400">
              {count} / {view.maxPlayers}
            </span>
          </div>
          {count === 0 ? (
            <p className="text-neutral-500">Waiting for players to join…</p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {view.players.map((p) => (
                <li key={p.id} className="group flex items-center justify-between rounded-lg bg-neutral-800 px-3 py-2 animate-fade-in">
                  <span className={`truncate text-lg ${p.connected ? '' : 'text-neutral-500'}`}>
                    {p.name}
                    {!p.connected && ' (away)'}
                  </span>
                  <button
                    title="Remove"
                    className="ml-2 text-neutral-500 opacity-0 hover:text-red-500 group-hover:opacity-100"
                    onClick={() => void request(C2S.HOST_KICK, { playerId: p.id })}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          {view.devBots && (
            <div className="mt-4 flex gap-2">
              <button className="btn-ghost text-sm" onClick={() => void request(C2S.HOST_ADD_BOTS, { count: 1 })}>
                + 1 bot
              </button>
              <button
                className="btn-ghost text-sm"
                onClick={() => void request(C2S.HOST_ADD_BOTS, { count: Math.max(1, view.minPlayers - count) })}
              >
                Fill to {view.minPlayers}
              </button>
            </div>
          )}
        </section>

        <GameSettings settings={view.settings} />
        <VoicePanel view={view} />

        <button className="btn-primary py-5 text-2xl" disabled={!view.canStart} onClick={onStart}>
          {need > 0 ? `Need ${need} more player${need === 1 ? '' : 's'}` : 'Start game'}
        </button>
      </div>
    </div>
  );
}

function GameSettings({ settings }: { settings: Settings }) {
  const [theme, setTheme] = useState(settings.theme);
  useEffect(() => setTheme(settings.theme), [settings.theme]);
  const update = (patch: Partial<Settings>) => void request(C2S.HOST_UPDATE_SETTINGS, patch);
  const isPreset = THEME_PRESETS.includes(settings.theme);

  return (
    <section className="card grid gap-4">
      <h2 className="text-2xl font-semibold">Story</h2>
      <div>
        <span className="label">Setting</span>
        <div className="mb-2 flex flex-wrap gap-2">
          {THEME_PRESETS.map((t) => (
            <button
              key={t}
              onClick={() => update({ theme: t })}
              className={`rounded-full px-3 py-1 text-sm ${settings.theme === t ? 'bg-red-700' : 'bg-neutral-800 hover:bg-neutral-700'}`}
            >
              {t}
            </button>
          ))}
        </div>
        <input
          className="input"
          placeholder="…or type your own setting"
          value={isPreset ? '' : theme}
          onChange={(e) => setTheme(e.target.value)}
          onBlur={() => theme.trim() && theme !== settings.theme && update({ theme })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          maxLength={80}
        />
      </div>
      <div>
        <span className="label">Tone</span>
        <div className="flex gap-2">
          {(['funny', 'dramatic', 'dark'] as Tone[]).map((t) => (
            <button
              key={t}
              onClick={() => update({ tone: t })}
              className={`flex-1 rounded-xl py-2 capitalize ${settings.tone === t ? 'bg-red-700' : 'bg-neutral-800 hover:bg-neutral-700'}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {(
          [
            ['nightSec', 'Night'],
            ['discussSec', 'Discussion'],
            ['voteSec', 'Vote'],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            <span className="label">{label} (sec)</span>
            <input
              type="number"
              className="input"
              min={TIMER_LIMITS[key].min}
              max={TIMER_LIMITS[key].max}
              step={15}
              defaultValue={settings[key]}
              key={settings[key]}
              onBlur={(e) => update({ [key]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
    </section>
  );
}
