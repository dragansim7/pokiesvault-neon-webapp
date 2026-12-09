import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-[var(--slow)]/40 bg-[var(--slow)]/15 px-4 py-2 text-center text-xs font-semibold text-[var(--slow)]"
    >
      <span className="inline-flex items-center justify-center gap-2">
        <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          Offline mode — saved accounts, directory, and cached bonuses remain available on this
          device.
        </span>
      </span>
    </div>
  );
}
