import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import schach from './server.ts';
import { START_FEN, applyMove, findMove, insufficientMaterial, parseFen, san, sqFromName } from './engine.ts';
import { diffMoves } from './motion.ts';

const sq = sqFromName;
function play(h: ReturnType<typeof harness<any>>, moves: string[]) {
  for (const m of moves) {
    const pos = parseFen(h.state.fen);
    const id = pos.turn === 'w' ? h.state.white : h.state.black;
    h.act(id, { type: 'move', from: sq(m.slice(0, 2)), to: sq(m.slice(2, 4)), promo: m[4] });
  }
}

describe('Schach', () => {
  it('Schäfermatt', () => {
    const h = harness(schach, 2, schach.defaultSettings);
    play(h, ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7']);
    expect(h.state.moves.map((m: { san: string }) => m.san)).toEqual(['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#']);
    expect(h.state.outcome).toEqual({ result: 'checkmate', winner: 'w' });
    // Matt bleibt kurz auf dem Brett stehen, dann kommen die Resultate
    expect(schach.isOver(h.state)).toBe(false);
    expect([...h.timers.keys()]).toEqual(['outro']);
    h.tick();
    expect(schach.isOver(h.state)).toBe(true);
    const res = schach.results(h.state);
    expect(res.find((r) => r.playerId === h.state.white)!.points).toBe(2);
  });

  it('lehnt illegale Züge und fremde Züge ab', () => {
    const h = harness(schach, 2, schach.defaultSettings);
    h.act(h.state.black, { type: 'move', from: sq('e7'), to: sq('e5') });
    h.act(h.state.white, { type: 'move', from: sq('e2'), to: sq('e5') });
    expect(h.state.moves).toHaveLength(0);
  });

  it('Rochade, en passant, Umwandlung und SAN', () => {
    let p = parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(san(p, findMove(p, sq('e1'), sq('g1'))!)).toBe('O-O');
    p = applyMove(p, findMove(p, sq('e1'), sq('c1'))!);
    expect(p.board[sq('d1')]).toBe('wR');
    expect(p.castling).toBe('kq');
    p = parseFen('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
    const ep = findMove(p, sq('e5'), sq('d6'))!;
    expect(ep.enPassant).toBe(true);
    expect(applyMove(p, ep).board[sq('d5')]).toBe('');
    p = parseFen('4k3/1P6/8/8/8/8/8/4K3 w - - 0 1');
    const promo = findMove(p, sq('b7'), sq('b8'), 'N')!;
    expect(san(p, promo)).toBe('b8=N');
    expect(san(p, findMove(p, sq('b7'), sq('b8'))!)).toBe('b8=Q+');
  });

  it('Remis: Patt und zu wenig Material', () => {
    const h = harness(schach, 2, schach.defaultSettings);
    h.state.fen = '7k/8/6K1/8/8/8/8/5Q2 w - - 0 1';
    h.state.moves = [{ san: 'x', from: 0, to: 0, fen: '', spent: 0 }, { san: 'y', from: 0, to: 0, fen: '', spent: 0 }];
    play(h, ['f1f7']);
    expect(h.state.outcome).toEqual({ result: 'stalemate', winner: null });
    expect(insufficientMaterial(parseFen('8/8/8/4k3/8/8/2B5/4K3 w - - 0 1').board)).toBe(true);
    expect(insufficientMaterial(parseFen('8/8/8/4k3/8/8/2R5/4K3 w - - 0 1').board)).toBe(false);
  });

  it('Remis anbieten und annehmen, Aufgeben', () => {
    const h = harness(schach, 2, schach.defaultSettings);
    h.act(h.state.white, { type: 'draw-offer' });
    expect(h.state.drawOffer).toBe('w');
    h.act(h.state.black, { type: 'draw-accept' });
    expect(h.state.outcome).toEqual({ result: 'agreement', winner: null });
    const g = harness(schach, 2, schach.defaultSettings);
    g.act(g.state.black, { type: 'resign' });
    expect(g.state.outcome).toEqual({ result: 'resign', winner: 'w' });
  });

  it('Uhr: läuft erst nach dem ersten Zugpaar, Zeit um = verloren', () => {
    const h = harness(schach, 2, { control: '1+0', color: 'random' });
    play(h, ['e2e4', 'e7e5']);
    expect(h.state.clock.w).toBe(60_000);
    h.tick();
    expect(h.state.outcome).toEqual({ result: 'timeout', winner: 'b' });
    // Kein erster Zug: verloren wegen Abwesenheit
    const g = harness(schach, 2, schach.defaultSettings);
    g.tick();
    expect(g.state.outcome).toEqual({ result: 'abandon', winner: 'b' });
  });
});

describe('Schach: Animation der Züge', () => {
  const board = (fen: string) => parseFen(fen).board;
  it('erkennt Zug, Schlagen, Rochade und Umwandlung', () => {
    const start = board(START_FEN);
    const e4 = board('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1');
    expect(diffMoves(start, e4)).toEqual({ moves: [{ from: 52, to: 36 }], gone: [], jump: false });
    // Rochade: König und Turm gleiten
    const before = board('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const after = board('r3k2r/8/8/8/8/8/8/R4RK1 b kq - 1 1');
    expect(diffMoves(before, after).moves).toEqual(expect.arrayContaining([{ from: 60, to: 62 }, { from: 63, to: 61 }]));
    // Schlagen: geschlagene Figur verblasst
    const cap = diffMoves(board('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1'), board('4k3/8/8/3P4/8/8/8/4K3 b - - 0 1'));
    expect(cap.moves).toEqual([{ from: 36, to: 27 }]);
    expect(cap.gone).toEqual([{ sq: 27, pc: 'bP' }]);
    // Umwandlung: Bauer gleitet und wird Dame
    const promo = diffMoves(board('4k3/P7/8/8/8/8/8/4K3 w - - 0 1'), board('Q3k3/8/8/8/8/8/8/4K3 b - - 0 1'));
    expect(promo.moves).toEqual([{ from: 8, to: 0 }]);
  });
});
