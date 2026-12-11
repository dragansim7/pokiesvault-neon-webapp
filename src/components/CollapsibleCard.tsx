import { ReactNode, useState } from 'react';
import { ChevronDown, ChevronUp, Cpu, RefreshCw, Shield } from 'lucide-react';
import { EgressIpInfo, FetchTransportMode } from '../types';

interface CollapsibleCardProps {
  title: ReactNode;
  ariaLabel: string;
  summary?: ReactNode;
  leading?: ReactNode;
  headerRight?: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (nextOpen: boolean) => void;
  titleClassName?: string;
  cardClassName?: string;
  bodyClassName?: string;
  children: ReactNode;
}

export function CollapsibleCard({
  title,
  ariaLabel,
  summary,
  leading,
  headerRight,
  defaultOpen = true,
  open: controlledOpen,
  onToggle,
  titleClassName = 'text-xs font-extrabold tracking-wider text-[var(--fg)] uppercase',
  cardClassName = '',
  bodyClassName = 'px-4 py-3.5',
  children,
}: CollapsibleCardProps) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const handleToggle = () => {
    const next = !isOpen;
    if (controlledOpen === undefined) {
      setInternalOpen(next);
    }
    onToggle?.(next);
  };

  return (
    <section aria-label={ariaLabel} className={`vault-surface rounded-2xl ${cardClassName}`}>
      <div className="flex items-center justify-between gap-2 px-4 py-2.5">
        <button
          type="button"
          onClick={handleToggle}
          aria-expanded={isOpen}
          className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {leading}
            <div className="min-w-0 flex-1">
              <div className={`truncate ${titleClassName}`}>{title}</div>
              {!isOpen && summary && (
                <div className="font-mono-code mt-0.5 truncate text-[11px] text-[var(--muted)] tabular-nums">
                  {summary}
                </div>
              )}
            </div>
          </div>

          {!headerRight && (
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--panel2)] text-[var(--muted)]">
              {isOpen ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
          )}
        </button>

        {headerRight && (
          <div className="flex shrink-0 items-center gap-1.5">
            {headerRight}
            <button
              type="button"
              onClick={handleToggle}
              aria-expanded={isOpen}
              aria-label={isOpen ? `Collapse ${ariaLabel}` : `Expand ${ariaLabel}`}
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--panel2)] text-[var(--muted)] hover:border-[var(--cyan)]/50 hover:text-[var(--fg)]"
            >
              {isOpen ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        )}
      </div>

      {isOpen && (
        <div className={`border-t border-[var(--border)] ${bodyClassName}`}>{children}</div>
      )}
    </section>
  );
}

interface OutgoingIpCardProps {
  info: EgressIpInfo;
  transportMode: FetchTransportMode;
  merchantCacheCount: number;
  disabled: boolean;
  onChangeTransportMode: (mode: FetchTransportMode) => void;
  onRefresh: () => void;
  onClearCache: () => void;
  defaultOpen?: boolean;
}

export function OutgoingIpCard({
  info,
  transportMode,
  merchantCacheCount,
  disabled,
  onChangeTransportMode,
  onRefresh,
  onClearCache,
  defaultOpen = false,
}: OutgoingIpCardProps) {
  const isDirect = transportMode === 'direct';

  const statusColor = info.isLoading
    ? 'text-[var(--cyan)]'
    : info.error
      ? 'text-[var(--dead)]'
      : isDirect && !info.isCloudOrHosting
        ? 'text-[var(--live)]'
        : info.isCloudOrHosting
          ? 'text-[var(--slow)]'
          : 'text-[var(--live)]';

  const dotColor = info.isLoading
    ? 'bg-[var(--cyan)]'
    : info.error
      ? 'bg-[var(--dead)]'
      : isDirect && !info.isCloudOrHosting
        ? 'bg-[var(--live)]'
        : info.isCloudOrHosting
          ? 'bg-[var(--slow)]'
          : 'bg-[var(--live)]';

  const badgeLabel = info.isLoading
    ? 'RESOLVING…'
    : info.error
      ? 'OFFLINE'
      : isDirect
        ? 'DIRECT · THIS DEVICE'
        : info.isCloudOrHosting
          ? 'SERVER · CLOUD IP'
          : 'SERVER · PROXY';

  const compactRoute = isDirect ? 'Direct' : 'Server proxy';
  const compactIp = info.isLoading ? 'Resolving…' : info.ip || 'Unknown';
  const compactPing = !info.isLoading && info.pingMs > 0 ? `${info.pingMs} ms` : null;
  const compactSummary = [compactRoute, compactIp, compactPing, `IDs: ${merchantCacheCount}`]
    .filter(Boolean)
    .join(' · ');

  const geoLine = info.isLoading
    ? isDirect
      ? 'Detecting this device’s Wi-Fi / mobile data IP…'
      : 'Querying server egress IP…'
    : [
        info.isp || (isDirect ? 'Local Device Network' : 'Direct Network'),
        info.asn,
        [info.city, info.countryCode].filter(Boolean).join(', '),
      ]
        .filter(Boolean)
        .join(' · ');

  return (
    <CollapsibleCard
      ariaLabel="Outgoing network and route"
      defaultOpen={defaultOpen}
      leading={<span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />}
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span>OUTGOING NETWORK &amp; ROUTE</span>
          <span
            className={`rounded-md border border-current/40 bg-current/10 px-1.5 py-0.5 text-[9px] font-extrabold ${statusColor}`}
          >
            {badgeLabel}
          </span>
        </span>
      }
      titleClassName="text-[11px] font-extrabold tracking-wider text-[var(--fg)]"
      summary={compactSummary}
      bodyClassName="px-3.5 py-3.5"
    >
      {/* Route Mode Toggle */}
      <div
        role="group"
        aria-label="Network route mode"
        className="mb-3 grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel2)] p-1"
      >
        <button
          type="button"
          disabled={disabled}
          aria-pressed={isDirect}
          onClick={() => onChangeTransportMode('direct')}
          className={`min-h-[38px] cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            isDirect
              ? 'bg-[var(--cyan)]/20 text-[var(--cyan)] ring-1 ring-[var(--cyan)]/50'
              : 'text-[var(--muted)] hover:text-[var(--fg)]'
          }`}
        >
          This device (Direct)
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-pressed={!isDirect}
          onClick={() => onChangeTransportMode('server')}
          className={`min-h-[38px] cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            !isDirect
              ? 'bg-[var(--violet)]/25 text-[var(--fg)] ring-1 ring-[var(--violet)]/50'
              : 'text-[var(--muted)] hover:text-[var(--fg)]'
          }`}
        >
          Server proxy
        </button>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-code text-sm font-extrabold text-[var(--fg)]">
              {info.isLoading ? 'Resolving IP…' : info.ip}
            </span>
            {!info.isLoading && info.pingMs > 0 && (
              <span className="font-mono-code rounded-md border border-[var(--border)] bg-[var(--panel2)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--cyan)] tabular-nums">
                {info.pingMs} ms
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">{geoLine}</p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={info.isLoading}
          aria-label="Refresh public IP"
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--panel2)] text-[var(--cyan)] hover:border-[var(--cyan)] disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${info.isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel2)] px-2.5 py-1.5 text-[11px] text-[var(--fg)]">
          <Shield className="h-3.5 w-3.5 shrink-0 text-[var(--cyan)]" aria-hidden="true" />
          <span className="truncate font-semibold">
            {isDirect ? 'Uses your Wi-Fi / mobile data IP directly' : `Mask: ${info.activeMask}`}
          </span>
        </div>

        <button
          type="button"
          onClick={onClearCache}
          className="font-mono-code inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel2)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--cyan)] hover:border-[var(--cyan)]"
        >
          <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
          IDs: {merchantCacheCount} · Clear
        </button>
      </div>
    </CollapsibleCard>
  );
}
