import type { Metadata } from 'next';
import { IBM_Plex_Mono, Manrope } from 'next/font/google';
import './welcome.css';

const manrope = Manrope({
  subsets: ['latin'],
  variable: '--wl-font-sans',
  display: 'swap',
});

const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--wl-font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Delayance — Serious documents, written with context',
  description:
    'Delayance pairs a professional office-grade editor with AI that understands your document, your sources and your project.',
};

export default function WelcomeLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${manrope.variable} ${plexMono.variable}`}>{children}</div>;
}
