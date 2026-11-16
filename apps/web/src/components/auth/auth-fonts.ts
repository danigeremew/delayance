import { Manrope, Plus_Jakarta_Sans, Space_Mono } from 'next/font/google';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--au-font-sans',
  display: 'swap',
});

const spaceMono = Space_Mono({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--au-font-mono',
  display: 'swap',
});

/** Manrope is only used for the "Delayance" logo wordmark, as in the design. */
const manrope = Manrope({
  subsets: ['latin'],
  weight: ['700'],
  variable: '--au-font-logo',
  display: 'swap',
});

export const AUTH_FONT_VARIABLES = `${jakarta.variable} ${spaceMono.variable} ${manrope.variable}`;
