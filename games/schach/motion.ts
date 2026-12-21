/**
 * Welche Figuren sind von wo nach wo gewandert? Vergleicht zwei Stellungen,
 * damit auch Rochade, Promotion und das Blättern in der Partie gleiten.
 */
export function diffMoves(prev: string[], next: string[]) {
  const removed: number[] = [];
  const added: number[] = [];
  for (let i = 0; i < 64; i++) {
    if (prev[i] === next[i]) continue;
    if (prev[i]) removed.push(i);
    if (next[i]) added.push(i);
  }
  const moves: { from: number; to: number }[] = [];
  const used = new Set<number>();
  for (const to of added) {
    const pc = next[to];
    const dist = (a: number) => Math.abs((a % 8) - (to % 8)) + Math.abs(Math.floor(a / 8) - Math.floor(to / 8));
    // Gleiche Figur – oder ein Bauer, der umgewandelt wurde
    const cands = removed.filter((r) => !used.has(r) && (prev[r] === pc || (prev[r] === `${pc[0]}P` && (to < 8 || to >= 56)) || (pc === `${prev[r][0]}P` && (r < 8 || r >= 56))) && next[r] !== prev[r]);
    if (!cands.length) continue;
    const from = cands.sort((a, b) => dist(a) - dist(b))[0];
    used.add(from);
    moves.push({ from, to });
  }
  // Geschlagen: stand vorher da und ist jetzt weg oder überschrieben
  const gone = removed.filter((r) => !used.has(r)).map((sq) => ({ sq, pc: prev[sq] }));
  return { moves, gone, jump: added.length > 3 };
}
