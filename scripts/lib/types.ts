export interface Finding {
  /** Stable rule id, e.g. W001. Documented in docs/STANDARDS.md. */
  rule: string;
  message: string;
  /** Path relative to the checked repository, with forward slashes. */
  file?: string;
  line?: number;
  /** Defaults to 'error'. Warnings are surfaced without failing the check (e.g. design report mode). */
  severity?: 'error' | 'warn';
}

export type Mode = 'project' | 'factory';

export interface PolicyOptions {
  /** Directory of the repository being checked. */
  target: string;
  mode: Mode;
  /** owner/name of the central factory, e.g. Renso0905/ai-factory. */
  factoryRepo: string;
}
