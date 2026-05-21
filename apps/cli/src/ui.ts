// Terminal UI helpers — header, spinner, colors, badges

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  indigo: '\x1b[94m',
} as const;

export const color = {
  bold: (s: string) => `${C.bold}${s}${C.reset}`,
  dim: (s: string) => `${C.dim}${s}${C.reset}`,
  red: (s: string) => `${C.red}${s}${C.reset}`,
  green: (s: string) => `${C.green}${s}${C.reset}`,
  yellow: (s: string) => `${C.yellow}${s}${C.reset}`,
  blue: (s: string) => `${C.blue}${s}${C.reset}`,
  cyan: (s: string) => `${C.cyan}${s}${C.reset}`,
  magenta: (s: string) => `${C.magenta}${s}${C.reset}`,
  white: (s: string) => `${C.white}${s}${C.reset}`,
  indigo: (s: string) => `${C.indigo}${s}${C.reset}`,
};

export function header(): void {
  console.log();
  console.log(color.bold(color.indigo('  CodeMind')));
  console.log(color.dim('  Autonomous Memory Agent for Codebases'));
  console.log(color.dim('  ' + '─'.repeat(40)));
  console.log();
}

export function divider(): void {
  console.log(color.dim('  ' + '─'.repeat(40)));
}

export function success(msg: string): void {
  console.log(color.green('  ✓ ') + msg);
}

export function fail(msg: string): void {
  console.log(color.red('  ✗ ') + msg);
}

export function info(msg: string): void {
  console.log(color.dim('  → ') + msg);
}

export function step(n: number, total: number, msg: string): void {
  console.log(color.dim(`  [${n}/${total}] `) + msg);
}

const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

export function spinner(text: string): { stop: (final?: string) => void } {
  let i = 0;
  const id = setInterval(() => {
    process.stdout.write(`\r  ${color.cyan(FRAMES[i % FRAMES.length]!)} ${text}  `);
    i++;
  }, 80);

  return {
    stop(final?: string) {
      clearInterval(id);
      process.stdout.write('\r' + ' '.repeat(text.length + 8) + '\r');
      if (final) console.log(`  ${final}`);
    },
  };
}

const CATEGORY_COLORS: Record<string, (s: string) => string> = {
  architectural_decision: color.blue,
  convention: color.cyan,
  domain_knowledge: color.green,
  bug_fix: color.red,
  tech_debt: color.yellow,
  security_note: color.magenta,
  performance_note: color.white,
};

export function categoryBadge(cat: string): string {
  const fn = CATEGORY_COLORS[cat] ?? color.dim;
  return fn(`[${cat.replace(/_/g, ' ')}]`);
}

export function confidenceBadge(conf: number): string {
  const pct = Math.round(conf * 100);
  const label = `${pct}%`;
  if (conf >= 0.8) return color.green(label);
  if (conf >= 0.6) return color.yellow(label);
  return color.red(label);
}
