import { useEffect, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Star,
  X,
} from 'lucide-react';
import {
  AccountResultOk,
  BONUS_MODE_LABELS,
  BonusMode,
  BonusView,
  CatalogSite,
  SITE_STATUS_LABELS,
  SiteStatus,
  SORT_MODE_LABELS,
  SortMode,
} from '../types';
import {
  domainInitials,
  formatAdded,
  formatMoney,
  formatMoneyCompact,
  formatMultiplier,
} from '../utils/vaultLogic';

export function SiteAvatar({ domain, compact = false }: { domain: string; compact?: boolean }) {
  const palette = [
    'bg-[var(--cyan)]/20 text-[var(--cyan)]',
    'bg-[var(--violet)]/20 text-[var(--violet)]',
    'bg-[var(--pink)]/20 text-[var(--pink)]',
    'bg-[var(--live)]/20 text-[var(--live)]',
  ];
  const idx = (domain.charCodeAt(0) || 0) % palette.length;
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-lg font-bold ${palette[idx]} ${
        compact ? 'h-8 w-8 text-xs' : 'h-9 w-9 text-[13px]'
      }`}
      aria-hidden="true"
    >
      {domainInitials(domain)}
    </div>
  );
}

export function statusColorClass(status: SiteStatus): string {
  switch (status) {
    case SiteStatus.LIVE:
      return 'text-[var(--live)]';
    case SiteStatus.SLOW:
      return 'text-[var(--slow)]';
    case SiteStatus.REDIRECT:
      return 'text-[var(--violet)]';
    case SiteStatus.DEAD:
      return 'text-[var(--dead)]';
    case SiteStatus.CHECKING:
      return 'text-[var(--muted)]';
    default:
      return 'text-[var(--faint)]';
  }
}

export function statusDotClass(status: SiteStatus): string {
  switch (status) {
    case SiteStatus.LIVE:
      return 'bg-[var(--live)]';
    case SiteStatus.SLOW:
      return 'bg-[var(--slow)]';
    case SiteStatus.REDIRECT:
      return 'bg-[var(--violet)]';
    case SiteStatus.DEAD:
      return 'bg-[var(--dead)]';
    case SiteStatus.CHECKING:
      return 'bg-[var(--muted)]';
    default:
      return 'bg-[var(--faint)]';
  }
}

interface SiteCardProps {
  index?: number;
  site: CatalogSite;
  status: SiteStatus;
  isBookmarked: boolean;
  isVisited: boolean;
  showWallets: boolean;
  bonusMode?: BonusMode;
  account?: AccountResultOk;
  bonusText: string | null;
  onVisit: () => void;
  onBookmarkToggle: () => void;
}

function hasAccountUnclaimed(account?: AccountResultOk): boolean {
  if (!account) return false;
  if (typeof account.hasUnclaimed === 'boolean') return account.hasUnclaimed;
  return account.availableBonuses.some(
    (b) => b.inWindow !== false && b.hasClaimAmount !== false
  );
}

export function SiteCard({
  index,
  site,
  status,
  isBookmarked,
  isVisited,
  showWallets,
  bonusMode = BonusMode.NONE,
  account,
  bonusText,
  onVisit,
  onBookmarkToggle,
}: SiteCardProps) {
  const addedLabel = formatAdded(site.addedAt);
  const statusLabel = SITE_STATUS_LABELS[status];
  const walletText =
    showWallets && account ? `${formatMoney(account.cash)} ${account.cashWalletName}` : null;
  const unclaimed = showWallets && hasAccountUnclaimed(account);

  return (
    <article
      className={`vault-surface group rounded-2xl p-3.5 transition-colors hover:border-[var(--cyan)]/45 ${
        isVisited ? 'opacity-90' : ''
      }`}
    >
      <div className="flex items-center gap-3">
        <SiteAvatar domain={site.domain} />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {typeof index === 'number' && (
              <span className="font-mono-code text-xs font-semibold text-[var(--faint)]">
                {index}.
              </span>
            )}
            <a
              href={`https://${site.domain}/`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onVisit}
              className="truncate text-[15px] font-semibold text-[var(--fg)] hover:text-[var(--cyan)]"
            >
              {site.domain}
            </a>
            {isVisited && (
              <span className="rounded bg-[var(--panel2)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)]">
                Visited
              </span>
            )}
            {unclaimed && (
              <span className="rounded bg-[var(--live)]/20 px-1.5 py-0.5 text-[10px] font-bold text-[var(--live)]">
                Unclaimed
              </span>
            )}
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${statusDotClass(status)}`} />
            <span className={statusColorClass(status)}>{statusLabel}</span>
            {addedLabel && <span className="truncate text-[var(--muted)]">· {addedLabel}</span>}
          </div>

          {walletText && (
            <div className="mt-1 text-xs font-semibold text-[var(--cyan)]">{walletText}</div>
          )}
          {bonusText && (
            <div className="mt-0.5 text-xs font-medium text-[var(--pink)]">{bonusText}</div>
          )}
        </div>

        <div className="flex items-center gap-1">
          {showWallets && (
            <span className="font-mono-code mr-1 text-sm font-bold text-[var(--slow)]">
              {account ? formatMoney(account.cash) : '$0'}
            </span>
          )}
          <button
            type="button"
            onClick={onBookmarkToggle}
            aria-label={
              isBookmarked
                ? `Remove bookmark for ${site.domain}`
                : `Bookmark ${site.domain}`
            }
            aria-pressed={isBookmarked}
            className={`flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--panel2)] ${
              isBookmarked ? 'text-[var(--cyan)]' : 'text-[var(--muted)]'
            }`}
          >
            <Bookmark
              className="h-4 w-4"
              fill={isBookmarked ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {showWallets && (
        <>
          <AccountBonusStrip account={account} highlightMode={bonusMode} />
          {account && account.availableBonuses.length > 0 && (
            <AccountBonusesDisclosure bonuses={account.availableBonuses} />
          )}
        </>
      )}
    </article>
  );
}

function AccountBonusStrip({
  account,
  highlightMode = BonusMode.NONE,
}: {
  account?: AccountResultOk;
  highlightMode?: BonusMode;
}) {
  return (
    <div className="mt-3 grid grid-cols-5 gap-1.5">
      <CompactPromoBox
        label="COM"
        bonus={account?.commission}
        isCommission
        highlighted={highlightMode === BonusMode.COMMISSION}
      />
      <CompactPromoBox
        label="SHARE"
        bonus={account?.share}
        highlighted={highlightMode === BonusMode.SHARE}
      />
      <CompactPromoBox
        label="REF"
        bonus={account?.referral}
        highlighted={highlightMode === BonusMode.REFERRAL}
      />
      <CompactPromoBox
        label="NEW"
        bonus={account?.newMember}
        highlighted={highlightMode === BonusMode.NEW}
      />
      <CompactPromoBox
        label="REBATE"
        bonus={account?.rebate}
        highlighted={highlightMode === BonusMode.REBATE}
      />
    </div>
  );
}

function CompactPromoBox({
  label,
  bonus,
  isCommission = false,
  highlighted = false,
}: {
  label: string;
  bonus?: BonusView;
  isCommission?: boolean;
  highlighted?: boolean;
}) {
  const isLit = Boolean(bonus && bonus.hasClaimAmount !== false && bonus.inWindow !== false);

  const badgeText = (() => {
    if (!isLit || !bonus) return null;
    if (isCommission) {
      return bonus.minBet !== undefined && bonus.minBet >= 0.01
        ? `Bet ${formatMoneyCompact(bonus.minBet)}`
        : null;
    }
    if (bonus.turnoverRatio !== undefined && bonus.turnoverRatio > 0) {
      return formatMultiplier(bonus.turnoverRatio);
    }
    if (bonus.minBet !== undefined && bonus.minBet >= 0.01) {
      return `Bet ${formatMoneyCompact(bonus.minBet)}`;
    }
    return null;
  })();

  const minLine =
    isLit && bonus && bonus.minWithdrawal !== undefined
      ? `↓ ${formatMoneyCompact(bonus.minWithdrawal)}`
      : null;

  const maxDisplay =
    isLit && bonus
      ? bonus.maxWithdrawalDisplay ??
        (bonus.maxWithdrawal !== undefined ? formatMoneyCompact(bonus.maxWithdrawal) : null)
      : null;
  const maxLine = maxDisplay ? `↑ ${maxDisplay}` : null;

  return (
    <div
      className={`flex min-w-0 flex-col items-center justify-start rounded-xl border px-1.5 py-2 text-center transition-colors ${
        highlighted
          ? 'border-[var(--cyan)] bg-[var(--cyan)]/15 ring-1 ring-[var(--cyan)]/40'
          : isLit
            ? 'border-[var(--border)] bg-[var(--panel2)]'
            : 'border-[var(--border)]/70 bg-[var(--panel2)]/55'
      }`}
    >
      <div className="flex w-full items-center justify-center gap-1">
        <span
          className={`truncate text-[9px] font-extrabold tracking-wider uppercase ${
            highlighted ? 'text-[var(--cyan)]' : 'text-[var(--faint)]'
          }`}
        >
          {label}
        </span>
        {badgeText && (
          <span className="font-mono-code shrink-0 rounded bg-[var(--panel)] px-1 py-0.5 text-[8px] font-bold text-[var(--slow)]">
            {badgeText}
          </span>
        )}
      </div>

      <div
        className={`font-mono-code mt-1 w-full truncate text-xs font-extrabold ${
          isLit ? 'text-[var(--live)]' : 'text-[var(--faint)]'
        }`}
      >
        {isLit && bonus ? bonus.amountDisplay : '—'}
      </div>

      {(minLine || maxLine) && (
        <div className="mt-1 flex w-full flex-col gap-0.5 text-[9px] leading-tight text-[var(--muted)]">
          {minLine && <span className="truncate">{minLine}</span>}
          {maxLine && <span className="truncate">{maxLine}</span>}
        </div>
      )}
    </div>
  );
}

function AccountBonusesDisclosure({ bonuses }: { bonuses: BonusView[] }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--panel2)]/80 p-2.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full cursor-pointer items-center justify-between text-left text-xs font-medium text-[var(--fg)]"
      >
        <span>All bonuses on this account ({bonuses.length})</span>
        {expanded ? (
          <ChevronUp className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div className="mt-2 divide-y divide-[var(--border)]">
          {bonuses.map((bonus, i) => {
            const isActive = bonus.inWindow !== false && bonus.hasClaimAmount !== false;
            return (
              <div
                key={`${bonus.dedupeKey ?? bonus.name}-${i}`}
                className="py-1.5 first:pt-0.5 last:pb-0.5"
              >
                <div className="flex items-start justify-between gap-2 text-xs">
                  <div className="flex min-w-0 items-center gap-1.5">
                    {isActive && (
                      <Star
                        className="h-3.5 w-3.5 shrink-0 fill-[var(--slow)] text-[var(--slow)]"
                        aria-label="In-window claimable bonus"
                      />
                    )}
                    <span
                      className={`truncate font-medium ${
                        isActive ? 'text-[var(--fg)]' : 'text-[var(--faint)]'
                      }`}
                    >
                      {bonus.name}
                    </span>
                  </div>
                  <span
                    className={`font-mono-code shrink-0 font-bold ${
                      isActive ? 'text-[var(--live)]' : 'text-[var(--faint)]'
                    }`}
                  >
                    {isActive ? bonus.amountDisplay : '—'}
                  </span>
                </div>
                {bonus.detail && (
                  <p
                    className={`mt-0.5 text-[10px] leading-relaxed ${
                      isActive ? 'text-[var(--muted)]' : 'text-[var(--faint)]'
                    }`}
                  >
                    {bonus.detail}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ResultCard({ row }: { row: AccountResultOk }) {
  const unclaimed = hasAccountUnclaimed(row);

  const limits = [
    row.cashWalletName,
    row.cashMinWithdrawal ? `Min ${formatMoney(row.cashMinWithdrawal)}` : null,
    row.cashMaxWithdrawal ? `Max ${formatMoney(row.cashMaxWithdrawal)}` : 'No max shown',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <article className="vault-surface rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <SiteAvatar domain={row.domain} compact />
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <h3 className="truncate text-base font-bold text-[var(--fg)]">{row.domain}</h3>
            {unclaimed && (
              <span className="rounded bg-[var(--live)]/20 px-1.5 py-0.5 text-[10px] font-bold text-[var(--live)]">
                Unclaimed
              </span>
            )}
          </div>
        </div>
        <a
          href={`https://${row.domain}/`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${row.domain} in a new tab`}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg bg-[var(--panel2)] px-3 py-1.5 text-xs font-semibold text-[var(--cyan)] hover:bg-[var(--cyan)]/15"
        >
          Open
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      </div>

      <div className="mt-2 flex flex-wrap items-baseline gap-2">
        <span className="font-mono-code text-2xl font-extrabold text-[var(--live)]">
          {formatMoney(row.cash)}
        </span>
        <span className="text-xs text-[var(--muted)]">{limits}</span>
      </div>

      <AccountBonusStrip account={row} />

      {row.availableBonuses.length > 0 && (
        <AccountBonusesDisclosure bonuses={row.availableBonuses} />
      )}
    </article>
  );
}

export function HowAccountsWorkBanner() {
  return (
    <section className="vault-surface rounded-2xl p-4">
      <h2 className="text-sm font-bold text-[var(--fg)]">How your accounts work</h2>
      <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
        Bookmark a site, then open the fetcher and sign in with the phone number and password you
        already use. Only sites that accept that login are kept. Nothing here is paid — no fetch
        packs and no rented cards.
      </p>
    </section>
  );
}

export function StorySection() {
  const items = [
    {
      title: 'The list',
      desc: 'New, best, unverified, share, and the long tail stay grouped. Search, hide sites you have already opened, and bookmark only the ones that are yours.',
    },
    {
      title: 'The fetch',
      desc: 'The same phone and password is tried on the wallet login these sites share. A hit keeps the site. A rejection does not.',
    },
    {
      title: 'What you see',
      desc: 'Cash, commission, share, referral, welcome, and rebate — plus the rest of the bonuses sitting on the account. Unlimited checks. No credits to buy.',
    },
  ];

  return (
    <section className="mt-8">
      <h2 className="text-base font-bold text-[var(--fg)]">
        One place for the sites you actually use
      </h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {items.map((item) => (
          <div key={item.title} className="vault-surface rounded-2xl p-3.5">
            <h3 className="text-xs font-bold text-[var(--cyan)]">{item.title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">{item.desc}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ResponsibleGamblingFooter({ savedCount }: { savedCount?: number }) {
  return (
    <footer className="mt-8 border-t border-[var(--border)] py-6 text-center">
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
        <span className="rounded border border-[var(--dead)] bg-[var(--dead)]/20 px-1.5 py-0.5 text-[10px] font-bold text-[var(--dead)]">
          18+
        </span>
        <span className="font-bold text-[var(--fg)]">Gamble responsibly.</span>
        <span className="text-[var(--muted)]">Only use money you can afford to lose.</span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-center gap-1.5 text-xs">
        <span className="text-[var(--muted)]">Need help?</span>
        <a
          href="https://www.gamblinghelponline.org.au/"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-[var(--cyan)] hover:underline"
        >
          Gambling Help Online — 1800 858 858
        </a>
        <span className="text-[var(--faint)]">·</span>
        <a
          href="https://www.betstop.gov.au/"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-[var(--cyan)] hover:underline"
        >
          BetStop
        </a>
      </div>
      <p className="mx-auto mt-2 max-w-xl text-[11px] leading-relaxed text-[var(--faint)]">
        Pokies Vault checks sites you already use. It does not take bets, sell fetches, or rent
        listings. Passwords stay in this browser.
        {typeof savedCount === 'number' ? ` ${savedCount} saved accounts.` : ''}
      </p>
    </footer>
  );
}

export function AddDomainModal({
  isOpen,
  onDismiss,
  onAdd,
}: {
  isOpen: boolean;
  onDismiss: () => void;
  onAdd: (raw: string) => string | null;
}) {
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onDismiss]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const err = onAdd(input);
    if (err) {
      setError(err);
    } else {
      setInput('');
      setError(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-domain-title"
    >
      <button
        type="button"
        aria-label="Close add domain backdrop"
        onClick={onDismiss}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 id="add-domain-title" className="text-lg font-bold text-[var(--fg)]">
            Add a domain
          </h2>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close add domain dialog"
            className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--panel2)] hover:text-[var(--fg)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
          It is saved as one of your accounts and can be fetched with the same phone and password.
        </p>

        <label htmlFor="add-domain-input" className="mt-4 block text-xs font-semibold text-[var(--fg)]">
          Domain
        </label>
        <input
          id="add-domain-input"
          type="text"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setError(null);
          }}
          placeholder="e.g. 9au.com"
          autoFocus
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'add-domain-error' : undefined}
          className="vault-input mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-sm"
        />
        {error && (
          <p id="add-domain-error" role="alert" className="mt-1.5 text-xs text-[var(--dead)]">
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--muted)] hover:text-[var(--fg)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="vault-gradient-bg min-h-[44px] cursor-pointer rounded-xl px-4 py-2 text-sm font-bold text-[var(--ink)]"
          >
            Save site
          </button>
        </div>
      </form>
    </div>
  );
}

export function SortFilterModal({
  isOpen,
  currentSort,
  currentBonus,
  mineOnly,
  onSortSelected,
  onBonusSelected,
  onMineOnlyToggled,
  onDismiss,
}: {
  isOpen: boolean;
  currentSort: SortMode;
  currentBonus: BonusMode;
  mineOnly: boolean;
  onSortSelected: (mode: SortMode) => void;
  onBonusSelected: (mode: BonusMode) => void;
  onMineOnlyToggled: () => void;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onDismiss]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sort-filter-title"
    >
      <button
        type="button"
        aria-label="Close sort and filter backdrop"
        onClick={onDismiss}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 id="sort-filter-title" className="text-lg font-bold text-[var(--fg)]">
            Sort and filter
          </h2>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close sort and filter dialog"
            className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--panel2)] hover:text-[var(--fg)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <fieldset className="mt-4">
          <legend className="text-xs font-bold tracking-wide text-[var(--cyan)]">Sort order</legend>
          <div className="mt-2 flex flex-col gap-1.5">
            {Object.values(SortMode).map((mode) => {
              const selected = currentSort === mode;
              return (
                <label
                  key={mode}
                  className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm ${
                    selected
                      ? 'border-[var(--cyan)] bg-[var(--cyan)]/10 text-[var(--cyan)]'
                      : 'border-[var(--border)] bg-[var(--panel2)] text-[var(--fg)]'
                  }`}
                >
                  <input
                    type="radio"
                    name="sortMode"
                    checked={selected}
                    onChange={() => onSortSelected(mode)}
                    className="h-4 w-4 accent-[var(--cyan)]"
                  />
                  <span>{SORT_MODE_LABELS[mode]}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="mt-5">
          <legend className="text-xs font-bold tracking-wide text-[var(--cyan)]">
            Show on cards
          </legend>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {Object.values(BonusMode).map((mode) => {
              const selected = currentBonus === mode;
              return (
                <label
                  key={mode}
                  className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                    selected
                      ? 'border-[var(--cyan)] bg-[var(--cyan)]/10 text-[var(--cyan)]'
                      : 'border-[var(--border)] bg-[var(--panel2)] text-[var(--fg)]'
                  }`}
                >
                  <input
                    type="radio"
                    name="bonusMode"
                    checked={selected}
                    onChange={() => onBonusSelected(mode)}
                    className="h-4 w-4 accent-[var(--cyan)]"
                  />
                  <span>{BONUS_MODE_LABELS[mode]}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="mt-5">
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-3 py-2.5 text-sm text-[var(--fg)]">
            <input
              type="checkbox"
              checked={mineOnly}
              onChange={onMineOnlyToggled}
              className="h-4 w-4 accent-[var(--cyan)]"
            />
            <span>My accounts only</span>
          </label>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onDismiss}
            className="vault-gradient-bg min-h-[44px] cursor-pointer rounded-xl px-5 py-2 text-sm font-bold text-[var(--ink)]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmScanModal({
  isOpen,
  totalCount,
  onDismiss,
  onConfirm,
}: {
  isOpen: boolean;
  totalCount: number;
  onDismiss: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onDismiss]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-scan-title"
    >
      <button
        type="button"
        aria-label="Close scan confirmation backdrop"
        onClick={onDismiss}
        className="fixed inset-0 cursor-default bg-transparent"
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-2xl">
        <h2 id="confirm-scan-title" className="text-lg font-bold text-[var(--fg)]">
          Scan every listed site?
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
          This tries your password on {totalCount} domains and keeps only the ones that sign in. It
          can take several minutes. You can stop it at any time.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--muted)] hover:text-[var(--fg)]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onDismiss();
            }}
            className="vault-gradient-bg min-h-[44px] cursor-pointer rounded-xl px-4 py-2 text-sm font-bold text-[var(--ink)]"
          >
            Scan my login
          </button>
        </div>
      </div>
    </div>
  );
}
