import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import quizle, { pointsFor } from './server.ts';
import { QUESTIONS } from './questions.ts';

describe('Quizle', () => {
  it('hat saubere Fragen', () => {
    for (const q of QUESTIONS) {
      expect(new Set(q.a).size).toBe(4);
      expect(q.q.endsWith('?')).toBe(true);
    }
  });

  it('gibt schnellen Antworten mehr Punkte und Serien Zuschlag', () => {
    expect(pointsFor(0, 20_000, 1)).toBe(1000);
    expect(pointsFor(20_000, 20_000, 1)).toBe(500);
    expect(pointsFor(0, 20_000, 3)).toBe(1200);
  });

  it('verrät die richtige Antwort erst nach der Frage', () => {
    const h = harness(quizle, 3, { category: 'schweiz', count: 5, seconds: 10 });
    h.tick(); // Intro
    expect(h.state.phase).toBe('question');
    const v = h.view('p1');
    expect(v.correct).toBeNull();
    expect(JSON.stringify(v)).not.toContain('"correct":0');
    const right = h.state.questions[0].correct;
    h.act('p1', { type: 'answer', choice: right });
    h.act('p2', { type: 'answer', choice: (right + 1) % 4 });
    h.act('p2', { type: 'answer', choice: right }); // zweite Antwort zählt nicht
    expect(h.state.phase).toBe('question');
    h.act('p3', { type: 'answer', choice: right });
    expect(h.state.phase).toBe('reveal');
    expect(h.view('p1').correct).toBe(right);
    expect(h.state.scores.p1).toBe(1000);
    expect(h.state.scores.p2).toBe(0);
  });

  it('läuft bis zum Ende', () => {
    const h = harness(quizle, 2, { category: 'mixed', count: 5, seconds: 10 });
    let guard = 0;
    while (!quizle.isOver(h.state) && guard++ < 50) h.tick();
    expect(h.state.phase).toBe('over');
    expect(h.state.index).toBe(4);
  });
});
