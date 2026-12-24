/** Sits at the top of the window edge while a sidebar is hidden, so it can always be brought back. */
export function SidebarExpandTab({
  side,
  label,
  top,
  disabled,
  onClick,
}: {
  side: 'left' | 'right';
  label: string;
  top: number;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="dl-sidebar-expand"
      data-side={side}
      style={{ top }}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path
          d={side === 'left' ? 'M4.5 2.5 8 6l-3.5 3.5' : 'M7.5 2.5 4 6l3.5 3.5'}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
