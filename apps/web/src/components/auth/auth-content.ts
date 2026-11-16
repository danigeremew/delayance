/**
 * Copy and demo data for the sign-in and signup screens (Figma file "delayance",
 * frames "Signin", "Signup" and "Verify email").
 *
 * The design's compliance badges (SOC 2, ISO 27001, 99.99% SLA, end-to-end
 * encryption) and third-party integration tiles describe things Delayance does
 * not have. They are replaced here with statements that are true of the
 * product today; see docs/LIMITATIONS.md before adding any new claim.
 */

export const STAGE_COPY = {
  eyebrow: 'AI document workspace • DOCX native',
  heading: ['Everything you need.', 'One ambient canvas.'],
  body: 'Draft, cite and review DOCX documents with an AI assistant that only changes your text after you accept it.',
  dragHint: 'Grab, toss & stack feature tiles',
  restack: 'Re-stack',
} as const;

export const TRUST_COPY = {
  topBadge: 'Private, revocable sessions',
  bottomBadge: 'Files kept in private storage',
  panelNote: 'AI edits need your approval',
  panelMono: ['scrypt hashing', 'HttpOnly sessions'],
} as const;

export const BOTTOM_LINKS = [
  { label: 'About Delayance', href: '/welcome' },
  { label: 'Reset password', href: '/forgot-password' },
] as const;

type TileTone = 'core' | 'ink' | 'blue' | 'cyan' | 'light';

export interface FeatureTile {
  id: string;
  label: string;
  tone: TileTone;
  /** Position and tilt inside the 508 × 760 stage, taken from the Signin frame. */
  x: number;
  y: number;
  rotate: number;
  marker:
    | { kind: 'dot'; color: string }
    | { kind: 'dots'; colors: readonly string[] }
    | { kind: 'badge'; text: string; color: string; radius: number; size: number }
    | { kind: 'core' };
}

/** Features Delayance actually ships, laid out like the design's integration tiles. */
export const FEATURE_TILES: readonly FeatureTile[] = [
  {
    id: 'write',
    label: 'Write',
    tone: 'light',
    x: 265,
    y: 258,
    rotate: 1.55,
    marker: { kind: 'dot', color: '#2D8CFF' },
  },
  {
    id: 'outline',
    label: 'Outline',
    tone: 'ink',
    x: 187,
    y: 309,
    rotate: -4,
    marker: { kind: 'dot', color: '#FFFFFF' },
  },
  {
    id: 'sources',
    label: 'Sources',
    tone: 'light',
    x: 289,
    y: 329,
    rotate: -8.14,
    marker: { kind: 'dot', color: '#0C6B52' },
  },
  {
    id: 'core',
    label: 'Delayance Core',
    tone: 'core',
    x: 18.46,
    y: 338.73,
    rotate: 2.23,
    marker: { kind: 'core' },
  },
  {
    id: 'ask',
    label: 'Ask',
    tone: 'blue',
    x: 44.56,
    y: 408.14,
    rotate: 8.66,
    marker: { kind: 'dot', color: '#FFFFFF' },
  },
  {
    id: 'citations',
    label: 'Citations',
    tone: 'light',
    x: 341,
    y: 422,
    rotate: 1.22,
    marker: { kind: 'dot', color: '#4A154B' },
  },
  {
    id: 'review',
    label: 'Review',
    tone: 'cyan',
    x: 196,
    y: 435,
    rotate: -9.3,
    marker: { kind: 'dot', color: '#FFFFFF' },
  },
  {
    id: 'pdf',
    label: 'PDF export',
    tone: 'light',
    x: 71.55,
    y: 477.33,
    rotate: -0.75,
    marker: { kind: 'badge', text: 'P', color: '#B3261E', radius: 2, size: 12 },
  },
  {
    id: 'versions',
    label: 'Version history',
    tone: 'light',
    x: 330,
    y: 493.07,
    rotate: -7.48,
    marker: { kind: 'dot', color: '#FF7A59' },
  },
  {
    id: 'docx',
    label: 'Word .docx',
    tone: 'light',
    x: 214,
    y: 533,
    rotate: 0.06,
    marker: { kind: 'badge', text: 'W', color: '#185ABD', radius: 2, size: 12 },
  },
  {
    id: 'health',
    label: 'Health checks',
    tone: 'light',
    x: 319.18,
    y: 550.97,
    rotate: -6.96,
    marker: { kind: 'dot', color: '#0057FF' },
  },
  {
    id: 'comments',
    label: 'Comments',
    tone: 'light',
    x: 91,
    y: 561,
    rotate: 3.42,
    marker: { kind: 'dots', colors: ['#F24E1E', '#A259FF', '#0ACF83'] },
  },
  {
    id: 'references',
    label: 'Cross-references',
    tone: 'light',
    x: 12,
    y: 617,
    rotate: 4.52,
    marker: { kind: 'badge', text: '¶', color: '#4285F4', radius: 4, size: 14 },
  },
  {
    id: 'edit',
    label: 'Edit',
    tone: 'light',
    x: 181.27,
    y: 627.88,
    rotate: -2.86,
    marker: { kind: 'dot', color: '#0C6B52' },
  },
  {
    id: 'auto',
    label: 'Auto',
    tone: 'light',
    x: 329.78,
    y: 638.01,
    rotate: 7.25,
    marker: { kind: 'dot', color: '#7B61FF' },
  },
];
