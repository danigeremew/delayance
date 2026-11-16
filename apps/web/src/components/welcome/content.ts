import type { IconName } from './icons';

/**
 * Copy and scripted demo data for the public /welcome landing page.
 *
 * Section copy comes from the Figma design ("delayance" file, frame
 * " Delayance Landing Page"). Items marked DEMO are scripted examples that
 * the design implies (tabs, timelines, citations) but does not spell out;
 * edit them freely — nothing here talks to the API.
 */

export const NAV_LINKS = [
  { href: '#concept', label: 'Product' },
  { href: '#ai-workspace', label: 'AI workspace' },
  { href: '#workflow', label: 'Workflow' },
  { href: '#how-it-works', label: 'How it works' },
  { href: '#use-cases', label: 'Use cases' },
] as const;

export const EARLY_ACCESS_ANCHOR = '#early-access';

/* ------------------------------------------------------------------ */
/* Concept                                                             */
/* ------------------------------------------------------------------ */

export interface ConceptRow {
  ide: string;
  delayance: string;
  /** Description revealed when the row is active. Reuses copy from elsewhere on the page. */
  detail: string;
}

export const CONCEPT_ROWS: readonly ConceptRow[] = [
  {
    ide: 'Workspace & files',
    delayance: 'Projects that hold your documents',
    detail: 'Every document lives with the context it belongs to.',
  },
  {
    ide: 'Docs & dependencies',
    delayance: 'Sources and Project Memory',
    detail: 'Answers can reference the material attached to your project.',
  },
  {
    ide: 'Completion & refactor',
    delayance: 'AI Write and AI Edit',
    detail:
      'Bring in AI where you need it, always aware of the document and the project around it.',
  },
  {
    ide: 'Inline diff',
    delayance: 'Accept or reject proposals',
    detail: 'Proposed edits and drafts stay pending until you decide.',
  },
  {
    ide: 'Linter',
    delayance: 'AI Review and Document Intelligence',
    detail:
      'Document Intelligence surfaces structural, reference and citation issues before you share.',
  },
  {
    ide: 'Version control',
    delayance: 'Version History',
    detail: 'Track versions as the work evolves, including the moments AI changes were accepted.',
  },
];

/* ------------------------------------------------------------------ */
/* Scripted document used by both workspace mockups                    */
/* ------------------------------------------------------------------ */

/** DEMO: the design truncates these paragraphs; the endings are written to match. */
export const DEMO_DOCUMENT = {
  title: 'Customer Retention in Subscription Software',
  summaryHeading: '1. Summary',
  summary:
    'This study examines why mid-market customers cancel subscription software within their first year. We combined 38 customer interviews with usage data from 1,800 accounts.',
  selected:
    'It is important to note that, based on the data that we have collected, it appears that customers who do not complete onboarding in the first two weeks are significantly more likely to churn at a later point in time.',
  revised:
    'Customers who skip onboarding in their first two weeks are 2.3× more likely to cancel within a year [2].',
  findingsHeading: '2. Findings',
  findings:
    'Interview participants most often cited unclear setup steps and a lack of guidance after their first login [1]. Accounts with no onboarding contact cancelled at nearly twice the rate [2].',
  pricing:
    'Pricing was rarely the primary reason for cancellation, though it was frequently mentioned as a secondary factor.',
  // DEMO: inserted when the AI Write example is previewed.
  recommendationsHeading: '3. Recommendations',
  recommendations:
    'Give every new account an onboarding contact and a guided setup checklist in its first week, and track day-14 completion as a leading indicator of retention [2].',
} as const;

/* ------------------------------------------------------------------ */
/* AI modes                                                            */
/* ------------------------------------------------------------------ */

export type AiMode = 'ask' | 'edit' | 'write' | 'review';

export interface AiModeDemo {
  id: AiMode;
  number: string;
  label: string;
  tag: string;
  description: string;
  prompt: string;
  promptLabel: string;
  status: string;
  response: string;
  /** Whether the response is a proposal that can be previewed in the document. */
  proposes: boolean;
}

export const AI_MODES: readonly AiModeDemo[] = [
  {
    id: 'ask',
    number: '01',
    label: 'Ask',
    tag: 'Read-only',
    description: 'Question the document, project context or sources. Nothing in the draft changes.',
    prompt: 'Which sources support the onboarding finding?',
    promptLabel: 'ask · document',
    status: 'Answer · read-only',
    // DEMO
    response:
      'Two sources support it: the Usage Cohort Analysis (Table 3) [2] and the interview transcripts [1]. Nothing in the draft was changed.',
    proposes: false,
  },
  {
    id: 'edit',
    number: '02',
    label: 'Edit',
    tag: 'Selection → proposal',
    // DEMO
    description: 'Select text and get a rewrite you can preview in place, then accept or reject.',
    prompt: 'Make the selected sentence concise and cite the supporting source.',
    promptLabel: 'edit · selection',
    status: 'Pending · 1 op(s)',
    response:
      'Rewrote the selected sentence to be concise and added the supporting citation [2]. Preview it in the document to accept or reject.',
    proposes: true,
  },
  {
    id: 'write',
    number: '03',
    label: 'Write',
    tag: 'Context-aware drafting',
    // DEMO
    description:
      'Draft new sections from your Project Memory and sources, delivered as a proposal.',
    prompt: 'Draft a short Recommendations section from the findings.',
    promptLabel: 'write · after 2. Findings',
    status: 'Pending · 1 op(s)',
    response:
      'Drafted a 3. Recommendations section (112 words) grounded in Project Memory and your sources [1][2]. Preview it in the document to accept or reject.',
    proposes: true,
  },
  {
    id: 'review',
    number: '04',
    label: 'Review',
    tag: 'Quality checks',
    // DEMO
    description: 'Check the draft for unsupported claims, missing citations and structural issues.',
    prompt: 'Review this draft before I share it.',
    promptLabel: 'review · document',
    status: '3 issues · awaiting approval',
    response:
      'Found 3 issues: a claim without a citation, a wordy sentence in 1. Summary, and a skipped heading level under 2. Findings. Each fix is queued for your approval.',
    proposes: false,
  },
];

export const AI_FEATURES = [
  {
    icon: 'fileDiff',
    title: 'Proposals, not overwrites',
    body: 'Edits and new sections appear as reviewable changes you accept or reject.',
  },
  {
    icon: 'link',
    title: 'Grounded in your sources',
    body: 'Answers can reference the material attached to your project.',
  },
  {
    icon: 'shieldCheck',
    title: 'You stay in control',
    body: 'Ask mode is read-only. Nothing changes in the document without your approval.',
  },
] as const;

/* ------------------------------------------------------------------ */
/* Connected workflow                                                  */
/* ------------------------------------------------------------------ */

export type MemoryKind = 'Instruction' | 'Fact' | 'Decision' | 'Open question';

export const MEMORY_FILTERS: readonly ('All' | MemoryKind)[] = [
  'All',
  'Instruction',
  'Fact',
  'Decision',
  'Open question',
];

export const MEMORY_ITEMS: readonly { kind: MemoryKind; text: string }[] = [
  { kind: 'Instruction', text: 'Write for an executive audience. Keep sections under 300 words.' },
  { kind: 'Fact', text: '38 interviews were completed and transcribed.' },
  { kind: 'Fact', text: 'Cohort data covers 1,800 accounts, January to September.' },
  { kind: 'Decision', text: 'Focus recommendations on onboarding, not pricing.' },
  { kind: 'Open question', text: 'Do enterprise accounts follow the same pattern?' },
];

export interface SourceCitation {
  id: 1 | 2 | 3;
  title: string;
  type: string;
  excerpt: string;
  locator: string;
}

export const SOURCE_CITATIONS: readonly SourceCitation[] = [
  {
    id: 1,
    // DEMO
    title: 'Customer Interview Transcripts',
    type: 'Transcripts',
    excerpt: 'Setup felt like guesswork. We never knew what the next step was supposed to be.',
    locator: 'Participant 14',
  },
  {
    id: 2,
    title: 'Usage Cohort Analysis',
    type: 'Report',
    excerpt: 'Accounts without completed onboarding by day 14 show the highest cancellation rate.',
    locator: 'Table 3',
  },
  {
    id: 3,
    // DEMO
    title: 'Time-to-Value in B2B Software',
    type: 'Paper',
    excerpt: 'Products that show value in the first two weeks keep customers measurably longer.',
    locator: 'p. 7',
  },
];

export interface OutlineEntry {
  label: string;
  /** Indentation in px, from the design. */
  indent: number;
  strong?: boolean;
  /** DEMO: flagged by the scripted health check (heading level skipped). */
  issue?: boolean;
}

export const OUTLINE_ENTRIES: readonly OutlineEntry[] = [
  { label: 'Customer Retention in Subscription Software', indent: 8, strong: true },
  { label: '1. Summary', indent: 22 },
  { label: '2. Findings', indent: 22 },
  { label: 'Interview themes', indent: 50, issue: true },
  { label: '2.2 Usage patterns', indent: 36 },
  { label: '3. Recommendations', indent: 22 },
];

/** DEMO: result of "Run health check". */
export const HEALTH_RESULTS = [
  { label: 'Structure', value: '1 issue', tone: 'warn' },
  { label: 'Citations', value: '3 linked', tone: 'ok' },
  { label: 'References', value: 'All valid', tone: 'ok' },
] as const;

export interface VersionEntry {
  id: string;
  label: string;
  time: string;
  text: string;
}

export const VERSIONS: readonly VersionEntry[] = [
  // DEMO: v1–v4
  {
    id: 'v1',
    label: 'Initial draft',
    time: 'Mon 09:12',
    text: 'Customers who do not finish onboarding seem to leave more often.',
  },
  {
    id: 'v2',
    label: 'Interview data added',
    time: 'Mon 15:40',
    text: 'Interviews suggest customers who do not finish onboarding leave more often.',
  },
  {
    id: 'v3',
    label: 'Cohort data added',
    time: 'Tue 11:05',
    text: 'It is important to note that, based on the data that we have collected, customers who do not complete onboarding are more likely to churn.',
  },
  {
    id: 'v4',
    label: 'AI Edit accepted',
    time: 'Tue 16:22',
    text: 'Customers who skip onboarding in their first two weeks are more likely to cancel within a year.',
  },
  {
    id: 'v5',
    label: 'AI Review fixes',
    time: 'Wed 10:03',
    text: 'Customers who skip onboarding in their first two weeks are 2.3× more likely to cancel within a year [2].',
  },
];

/* ------------------------------------------------------------------ */
/* How it works                                                        */
/* ------------------------------------------------------------------ */

export const STEPS = [
  {
    title: 'Create a project',
    body: 'A project is the home for related documents and everything the AI should know about them.',
  },
  {
    title: 'Add or create documents',
    body: 'Start from a blank page or import an existing office document such as DOCX.',
  },
  {
    title: 'Add sources and context',
    body: 'Attach source material and record instructions, facts and decisions in Project Memory.',
  },
  {
    title: 'Write and format',
    body: 'Use the professional editor for headings, styles and the everyday mechanics of writing.',
  },
  {
    title: 'Ask, write, edit or review',
    body: 'Bring in AI where you need it, always aware of the document and the project around it.',
  },
  {
    title: 'Accept or reject changes',
    body: 'Proposed edits and drafts stay pending until you decide. Accepted changes are versioned.',
  },
  {
    title: 'Check health and structure',
    body: 'Document Intelligence surfaces structural, reference and citation issues before you share.',
  },
  {
    title: 'Export or keep iterating',
    body: 'Export in practical formats, or continue revising with the full history intact.',
  },
] as const;

/* ------------------------------------------------------------------ */
/* Use cases                                                           */
/* ------------------------------------------------------------------ */

export interface UseCase {
  id: string;
  label: string;
  icon: IconName;
  eyebrow: string;
  heading: string;
  chips: readonly string[];
  points: readonly string[];
}

export const USE_CASES: readonly UseCase[] = [
  {
    id: 'researchers',
    label: 'Researchers',
    icon: 'bookMarked',
    eyebrow: 'For researchers',
    heading: 'Keep claims tied to evidence.',
    chips: ['Papers', 'Literature reviews', 'Research reports'],
    points: [
      'Attach sources and cite them as you write',
      'Ask what the material actually says before you commit to a claim',
      'Review drafts for missing citations and consistency',
    ],
  },
  // DEMO: the design only details the Researchers tab.
  {
    id: 'students',
    label: 'Students',
    icon: 'graduationCap',
    eyebrow: 'For students',
    heading: 'Turn reading into a structured paper.',
    chips: ['Theses', 'Essays', 'Lab reports'],
    points: [
      'Keep course readings attached to the draft',
      'Check headings and references before you submit',
      'Ask for feedback without losing your own voice',
    ],
  },
  {
    id: 'professionals',
    label: 'Professionals',
    icon: 'briefcase',
    eyebrow: 'For professionals',
    heading: 'Ship reports your team can trust.',
    chips: ['Proposals', 'Briefs', 'Policies'],
    points: [
      'Write to a house style stored in Project Memory',
      'Review drafts for consistency before they circulate',
      'Export DOCX for colleagues who work in office editors',
    ],
  },
  {
    id: 'writers',
    label: 'Writers',
    icon: 'feather',
    eyebrow: 'For writers',
    heading: 'Draft long-form work with full context.',
    chips: ['Articles', 'Books', 'Scripts'],
    points: [
      'Keep notes, sources and decisions beside the draft',
      'Draft new sections that match what is already written',
      'Accept only the changes that sound like you',
    ],
  },
  {
    id: 'consultants',
    label: 'Consultants',
    icon: 'presentation',
    eyebrow: 'For consultants',
    heading: 'Deliver client documents with confidence.',
    chips: ['Client reports', 'Proposals', 'Audits'],
    points: [
      "Keep each client's material in its own project",
      'Ground recommendations in attached evidence',
      'Track every revision before the final hand-off',
    ],
  },
  {
    id: 'teams',
    label: 'Teams',
    icon: 'users',
    eyebrow: 'For teams',
    heading: 'Share context, not just files.',
    chips: ['Handbooks', 'Specs', 'Knowledge bases'],
    points: [
      'Agree on instructions and facts once, in Project Memory',
      'Review proposals before anything changes',
      'Keep a full version trail as documents evolve',
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Footer                                                              */
/* ------------------------------------------------------------------ */

export const FOOTER_COLUMNS = [
  {
    title: 'Product',
    links: [
      { href: '#concept', label: 'Overview' },
      { href: '#ai-workspace', label: 'AI workspace' },
      { href: '#workflow', label: 'Connected workflow' },
    ],
  },
  {
    title: 'Learn',
    links: [
      { href: '#how-it-works', label: 'How it works' },
      { href: '#use-cases', label: 'Use cases' },
      { href: EARLY_ACCESS_ANCHOR, label: 'Early access' },
    ],
  },
] as const;
