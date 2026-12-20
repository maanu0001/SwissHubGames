/**
 * Kleine, vollständige Schach-Regeln: legale Züge (inkl. Rochade,
 * en passant, Umwandlung), Schach/Matt/Patt, Remis durch Material,
 * dreifache Wiederholung und 50-Züge-Regel, dazu SAN-Notation.
 *
 * Felder 0–63: 0 = a8, 7 = h8, 56 = a1, 63 = h1 (Zeile für Zeile von oben).
 */

export type Color = 'w' | 'b';
/** Figur: Farbe + Typ, z. B. `wK`, `bP`; leeres Feld = ''. */
export type Piece = string;

export interface Position {
  board: Piece[];
  turn: Color;
  /** Rochaderechte, Teilmenge von `KQkq`. */
  castling: string;
  /** En-passant-Zielfeld oder -1. */
  ep: number;
  halfmove: number;
  fullmove: number;
}

export interface Move {
  from: number;
  to: number;
  piece: Piece;
  captured: Piece;
  promo?: 'Q' | 'R' | 'B' | 'N';
  castle?: 'K' | 'Q';
  enPassant?: boolean;
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const fileOf = (sq: number) => sq % 8;
export const rankOf = (sq: number) => 8 - Math.floor(sq / 8); // 1–8
export const sqName = (sq: number) => `${'abcdefgh'[fileOf(sq)]}${rankOf(sq)}`;
export function sqFromName(n: string): number {
  const f = 'abcdefgh'.indexOf(n[0]);
  const r = Number(n[1]);
  return f < 0 || !(r >= 1 && r <= 8) ? -1 : (8 - r) * 8 + f;
}
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

export function parseFen(fen: string): Position {
  const [rows, turn, castling, ep, half, full] = fen.split(' ');
  const board: Piece[] = [];
  for (const ch of rows.replace(/\//g, '')) {
    if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) board.push('');
    else board.push((ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase());
  }
  return { board, turn: turn === 'b' ? 'b' : 'w', castling: castling === '-' ? '' : castling, ep: ep && ep !== '-' ? sqFromName(ep) : -1, halfmove: Number(half) || 0, fullmove: Number(full) || 1 };
}

export function toFen(p: Position): string {
  let rows = '';
  for (let r = 0; r < 8; r++) {
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const pc = p.board[r * 8 + f];
      if (!pc) empty++;
      else {
        if (empty) rows += empty;
        empty = 0;
        rows += pc[0] === 'w' ? pc[1] : pc[1].toLowerCase();
      }
    }
    if (empty) rows += empty;
    if (r < 7) rows += '/';
  }
  return `${rows} ${p.turn} ${p.castling || '-'} ${p.ep >= 0 ? sqName(p.ep) : '-'} ${p.halfmove} ${p.fullmove}`;
}

/** Stellung ohne Zugzähler – für die dreifache Wiederholung. */
export const repetitionKey = (p: Position) => toFen(p).split(' ').slice(0, 4).join(' ');

const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const ROOK_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const BISHOP_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

const at = (f: number, r: number) => (f < 0 || f > 7 || r < 0 || r > 7 ? -1 : r * 8 + f); // r = Zeilenindex 0..7 von oben

/** Wird Feld `sq` von Farbe `by` angegriffen? */
export function attacked(board: Piece[], sq: number, by: Color): boolean {
  const f = sq % 8;
  const r = Math.floor(sq / 8);
  // Bauern: weisse Bauern greifen nach oben an (Zeilenindex kleiner)
  const pr = by === 'w' ? r + 1 : r - 1;
  for (const df of [-1, 1]) {
    const s = at(f + df, pr);
    if (s >= 0 && board[s] === `${by}P`) return true;
  }
  for (const [df, dr] of KNIGHT) {
    const s = at(f + df, r + dr);
    if (s >= 0 && board[s] === `${by}N`) return true;
  }
  for (const [df, dr] of KING) {
    const s = at(f + df, r + dr);
    if (s >= 0 && board[s] === `${by}K`) return true;
  }
  for (const [dirs, types] of [[ROOK_DIRS, 'RQ'], [BISHOP_DIRS, 'BQ']] as const) {
    for (const [df, dr] of dirs) {
      let nf = f + df;
      let nr = r + dr;
      for (;;) {
        const s = at(nf, nr);
        if (s < 0) break;
        const pc = board[s];
        if (pc) {
          if (pc[0] === by && types.includes(pc[1])) return true;
          break;
        }
        nf += df;
        nr += dr;
      }
    }
  }
  return false;
}

export const kingSquare = (board: Piece[], c: Color) => board.indexOf(`${c}K`);
export function inCheck(p: Position, c: Color = p.turn): boolean {
  const k = kingSquare(p.board, c);
  return k >= 0 && attacked(p.board, k, other(c));
}

function pseudoMoves(p: Position): Move[] {
  const out: Move[] = [];
  const me = p.turn;
  const them = other(me);
  const add = (from: number, to: number, extra: Partial<Move> = {}) => out.push({ from, to, piece: p.board[from], captured: p.board[to], ...extra });
  for (let sq = 0; sq < 64; sq++) {
    const pc = p.board[sq];
    if (!pc || pc[0] !== me) continue;
    const f = sq % 8;
    const r = Math.floor(sq / 8);
    const type = pc[1];
    if (type === 'P') {
      const dir = me === 'w' ? -1 : 1;
      const startRow = me === 'w' ? 6 : 1;
      const lastRow = me === 'w' ? 0 : 7;
      const pushPromo = (to: number, extra: Partial<Move> = {}) => {
        if (Math.floor(to / 8) === lastRow) for (const promo of ['Q', 'R', 'B', 'N'] as const) add(sq, to, { ...extra, promo });
        else add(sq, to, extra);
      };
      const one = at(f, r + dir);
      if (one >= 0 && !p.board[one]) {
        pushPromo(one);
        const two = at(f, r + 2 * dir);
        if (r === startRow && !p.board[two]) add(sq, two);
      }
      for (const df of [-1, 1]) {
        const t = at(f + df, r + dir);
        if (t < 0) continue;
        if (p.board[t] && p.board[t][0] === them) pushPromo(t);
        else if (t === p.ep) add(sq, t, { enPassant: true, captured: `${them}P` });
      }
    } else if (type === 'N' || type === 'K') {
      for (const [df, dr] of type === 'N' ? KNIGHT : KING) {
        const t = at(f + df, r + dr);
        if (t >= 0 && (!p.board[t] || p.board[t][0] === them)) add(sq, t);
      }
      if (type === 'K') {
        const row = me === 'w' ? 7 : 0;
        if (sq === row * 8 + 4 && !attacked(p.board, sq, them)) {
          const k = me === 'w' ? 'K' : 'k';
          const q = me === 'w' ? 'Q' : 'q';
          if (p.castling.includes(k) && !p.board[sq + 1] && !p.board[sq + 2] && p.board[sq + 3] === `${me}R` && !attacked(p.board, sq + 1, them) && !attacked(p.board, sq + 2, them)) add(sq, sq + 2, { castle: 'K' });
          if (p.castling.includes(q) && !p.board[sq - 1] && !p.board[sq - 2] && !p.board[sq - 3] && p.board[sq - 4] === `${me}R` && !attacked(p.board, sq - 1, them) && !attacked(p.board, sq - 2, them)) add(sq, sq - 2, { castle: 'Q' });
        }
      }
    } else {
      const dirs = type === 'R' ? ROOK_DIRS : type === 'B' ? BISHOP_DIRS : [...ROOK_DIRS, ...BISHOP_DIRS];
      for (const [df, dr] of dirs) {
        let nf = f + df;
        let nr = r + dr;
        for (;;) {
          const t = at(nf, nr);
          if (t < 0) break;
          if (p.board[t]) {
            if (p.board[t][0] === them) add(sq, t);
            break;
          }
          add(sq, t);
          nf += df;
          nr += dr;
        }
      }
    }
  }
  return out;
}

/** Zug ausführen (ohne Prüfung) und neue Stellung zurückgeben. */
export function applyMove(p: Position, m: Move): Position {
  const board = p.board.slice();
  const me = p.turn;
  board[m.to] = m.promo ? `${me}${m.promo}` : board[m.from];
  board[m.from] = '';
  if (m.enPassant) board[m.to + (me === 'w' ? 8 : -8)] = '';
  if (m.castle === 'K') {
    board[m.from + 1] = board[m.from + 3];
    board[m.from + 3] = '';
  } else if (m.castle === 'Q') {
    board[m.from - 1] = board[m.from - 4];
    board[m.from - 4] = '';
  }
  let castling = p.castling;
  const drop = (chars: string) => {
    for (const c of chars) castling = castling.replace(c, '');
  };
  if (m.piece === 'wK') drop('KQ');
  if (m.piece === 'bK') drop('kq');
  for (const sq of [m.from, m.to]) {
    if (sq === 63) drop('K');
    if (sq === 56) drop('Q');
    if (sq === 7) drop('k');
    if (sq === 0) drop('q');
  }
  const pawnDouble = m.piece[1] === 'P' && Math.abs(m.to - m.from) === 16;
  return {
    board,
    turn: other(me),
    castling,
    ep: pawnDouble ? (m.from + m.to) / 2 : -1,
    halfmove: m.piece[1] === 'P' || m.captured ? 0 : p.halfmove + 1,
    fullmove: p.fullmove + (me === 'b' ? 1 : 0),
  };
}

export function legalMoves(p: Position): Move[] {
  return pseudoMoves(p).filter((m) => !inCheck(applyMove(p, m), p.turn));
}

export function findMove(p: Position, from: number, to: number, promo?: string): Move | null {
  const ms = legalMoves(p).filter((m) => m.from === from && m.to === to);
  if (!ms.length) return null;
  if (ms[0].promo) return ms.find((m) => m.promo === (promo || 'Q')) ?? null;
  return ms[0];
}

/** Zu wenig Material für ein Matt (nach FIDE/chess.com). */
export function insufficientMaterial(board: Piece[]): boolean {
  const pieces = board.map((pc, sq) => ({ pc, sq })).filter((x) => x.pc && x.pc[1] !== 'K');
  if (pieces.length === 0) return true;
  if (pieces.some((x) => 'PRQ'.includes(x.pc[1]))) return false;
  if (pieces.length === 1) return true; // K+L oder K+S gegen K
  // Nur Läufer, alle auf gleicher Feldfarbe
  if (pieces.every((x) => x.pc[1] === 'B')) {
    const colors = new Set(pieces.map((x) => ((x.sq % 8) + Math.floor(x.sq / 8)) % 2));
    return colors.size === 1;
  }
  return false;
}

/** Kann `c` überhaupt noch mattsetzen? (für Zeitüberschreitung) */
export function canMate(board: Piece[], c: Color): boolean {
  const mine = board.filter((pc) => pc && pc[0] === c && pc[1] !== 'K');
  if (mine.some((pc) => 'PRQ'.includes(pc[1]))) return true;
  if (mine.length >= 2) return true;
  // Ein Leichtfigur allein reicht nur, wenn der Gegner noch Figuren hat, die im Weg stehen können.
  if (mine.length === 1) return board.some((pc) => pc && pc[0] !== c && pc[1] !== 'K');
  return false;
}

/** Standard-Notation (SAN), z. B. `Nf3`, `exd5`, `O-O`, `e8=Q+`. */
export function san(p: Position, m: Move): string {
  let s: string;
  if (m.castle) s = m.castle === 'K' ? 'O-O' : 'O-O-O';
  else {
    const type = m.piece[1];
    const capture = Boolean(m.captured);
    if (type === 'P') {
      s = capture ? `${'abcdefgh'[fileOf(m.from)]}x${sqName(m.to)}` : sqName(m.to);
      if (m.promo) s += `=${m.promo}`;
    } else {
      // Mehrdeutigkeit auflösen
      const rivals = legalMoves(p).filter((o) => o.to === m.to && o.piece === m.piece && o.from !== m.from);
      let dis = '';
      if (rivals.length) {
        const sameFile = rivals.some((o) => fileOf(o.from) === fileOf(m.from));
        const sameRank = rivals.some((o) => rankOf(o.from) === rankOf(m.from));
        if (!sameFile) dis = 'abcdefgh'[fileOf(m.from)];
        else if (!sameRank) dis = String(rankOf(m.from));
        else dis = sqName(m.from);
      }
      s = `${type}${dis}${capture ? 'x' : ''}${sqName(m.to)}`;
    }
  }
  const next = applyMove(p, m);
  if (inCheck(next)) s += legalMoves(next).length ? '+' : '#';
  return s;
}

export type Outcome =
  | { result: 'checkmate'; winner: Color }
  | { result: 'stalemate' | 'insufficient' | 'repetition' | 'fifty' | 'agreement' | 'timeout-draw'; winner: null }
  | { result: 'resign' | 'timeout' | 'abandon'; winner: Color };

/** Ende nach einem Zug? `history` = Wiederholungs-Schlüssel aller Stellungen inkl. der aktuellen. */
export function outcomeAfterMove(p: Position, history: string[]): Outcome | null {
  const moves = legalMoves(p);
  if (!moves.length) return inCheck(p) ? { result: 'checkmate', winner: other(p.turn) } : { result: 'stalemate', winner: null };
  if (insufficientMaterial(p.board)) return { result: 'insufficient', winner: null };
  const key = history[history.length - 1];
  if (history.filter((k) => k === key).length >= 3) return { result: 'repetition', winner: null };
  if (p.halfmove >= 100) return { result: 'fifty', winner: null };
  return null;
}

export const PIECE_VALUE: Record<string, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
