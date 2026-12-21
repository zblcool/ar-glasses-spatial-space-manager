import changelog from '../../../CHANGELOG.md?raw';

export interface ReleaseNotes {
  version: string;
  date: string;
  points: string[];
}

/** The update notes (CHANGELOG.md), newest first: each "## version — date" section's bullet points. */
export function releaseNotes(text = changelog): ReleaseNotes[] {
  const out: ReleaseNotes[] = [];
  for (const part of text.split(/^## /m).slice(1)) {
    const [head, ...lines] = part.split('\n');
    const m = head.match(/^(\S+)(?:\s+[—-]\s+(\S+))?/);
    if (!m) continue;
    const points = lines.filter((l) => /^- /.test(l)).map((l) => l.slice(2).replace(/`([^`]+)`/g, '$1').trim());
    out.push({ version: m[1], date: m[2] ?? '', points });
  }
  return out;
}

/** Is version a newer than b (dotted numbers)? */
export function newer(a: string, b: string): boolean {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0);
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}
