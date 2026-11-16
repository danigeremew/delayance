import Image from 'next/image';

/** The Delayance mark, from the same file the app's BrandLogo uses. */
export const LOGO_SRC = '/delayance-logo.png';

export function Eyebrow({
  children,
  tone = 'light',
}: {
  children: string;
  tone?: 'light' | 'dark';
}) {
  return (
    <p className={`wl-eyebrow wl-eyebrow--${tone}`}>
      <span aria-hidden="true" className="wl-eyebrow-rule" />
      {children}
    </p>
  );
}

export function LogoMark({ size, className }: { size: number; className?: string }) {
  return (
    <Image
      src={LOGO_SRC}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className={className}
    />
  );
}

export function LogoLockup({ className }: { className?: string }) {
  return (
    <span className={`wl-logo ${className ?? ''}`.trim()}>
      <LogoMark size={28} />
      <span className="wl-logo-name">Delayance</span>
    </span>
  );
}
