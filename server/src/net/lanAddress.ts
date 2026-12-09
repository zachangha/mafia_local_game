/**
 * Finds the laptop's LAN IPv4 address so phones on the same Wi-Fi can connect.
 * Skips loopback, link-local and common virtual/VPN adapters, and prefers home-network ranges.
 * PUBLIC_HOST in .env overrides the result.
 */
import os from 'node:os';

const VIRTUAL_ADAPTER = /vethernet|virtualbox|vmware|vbox|wsl|docker|hyper-v|loopback|tailscale|zerotier|hamachi|vpn|tap|tun|utun|bridge|br-|nordlynx|wireguard/i;

export interface LanCandidate {
  iface: string;
  address: string;
  score: number;
}

function scoreAddress(address: string): number {
  if (address.startsWith('192.168.')) return 3;
  if (address.startsWith('10.')) return 2;
  const m = address.match(/^172\.(\d+)\./);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return 1;
  return 0;
}

export function lanCandidates(interfaces = os.networkInterfaces()): LanCandidate[] {
  const out: LanCandidate[] = [];
  for (const [iface, addrs] of Object.entries(interfaces)) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      let score = scoreAddress(a.address);
      if (VIRTUAL_ADAPTER.test(iface)) score -= 10;
      if (/wi-?fi|wlan|wireless|ethernet|^en\d|^eth\d/i.test(iface)) score += 1;
      out.push({ iface, address: a.address, score });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

export function detectLanHost(env = process.env): { host: string; source: 'PUBLIC_HOST' | 'auto' | 'fallback' } {
  const override = env.PUBLIC_HOST?.trim();
  if (override) return { host: override.replace(/^https?:\/\//, '').replace(/\/+$/, ''), source: 'PUBLIC_HOST' };
  const best = lanCandidates()[0];
  if (best) return { host: best.address, source: 'auto' };
  return { host: 'localhost', source: 'fallback' };
}
