import React, { useEffect, useState } from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface HudTelemetryStripProps {
  wakeWordEnabled: boolean;
}

interface BatteryManagerLike {
  level: number;
  charging: boolean;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

export const HudTelemetryStrip: React.FC<HudTelemetryStripProps> = ({
  wakeWordEnabled,
}) => {
  const isOnline = useOnlineStatus();
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );
  const [battery, setBattery] = useState<{ pct: number; charging: boolean } | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      setClock(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    }, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const nav = navigator as unknown as { getBattery?: () => Promise<BatteryManagerLike> };
    if (!nav.getBattery) return;

    let mgr: BatteryManagerLike | null = null;
    const sync = () => {
      if (!mgr) return;
      setBattery({ pct: Math.round(mgr.level * 100), charging: mgr.charging });
    };

    nav
      .getBattery()
      .then((b) => {
        mgr = b;
        sync();
        b.addEventListener('levelchange', sync);
        b.addEventListener('chargingchange', sync);
      })
      .catch(() => undefined);

    return () => {
      if (mgr) {
        mgr.removeEventListener('levelchange', sync);
        mgr.removeEventListener('chargingchange', sync);
      }
    };
  }, []);

  return (
    <div className="flex flex-wrap items-center justify-center lg:justify-start gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums text-slate-400">
      <span className="text-cyan-200">{clock}</span>
      <span aria-hidden="true">·</span>
      <span>{isOnline ? 'Network Online' : 'Network Offline'}</span>
      {battery && (
        <>
          <span aria-hidden="true">·</span>
          <span>
            Power {battery.pct}%{battery.charging ? ' (Charging)' : ''}
          </span>
        </>
      )}
      {wakeWordEnabled && (
        <>
          <span aria-hidden="true">·</span>
          <span className="text-cyan-300">Wake Ready</span>
        </>
      )}
    </div>
  );
};
