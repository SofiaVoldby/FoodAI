// The SERVER computes the diff (docs/04 §4.3): base file at baseCommitSha vs the proposed content.
// What the admin reviews is exactly what gets committed.
import { createTwoFilesPatch } from 'diff';

export function fileDiff(p: string, oldContent: string | null, newContent: string, baseSha: string) {
  const patch = createTwoFilesPatch(oldContent === null ? '/dev/null' : `a/${p}`, `b/${p}`, oldContent ?? '', newContent, baseSha.slice(0, 7), 'proposed', { context: 3 });
  let additions = 0;
  let deletions = 0;
  for (const line of patch.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) additions++;
    else if (line.startsWith('-') && !line.startsWith('---')) deletions++;
  }
  return { patch, additions, deletions };
}
