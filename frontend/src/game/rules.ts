// Client-side pre-check used only for instant feedback. The server re-validates
// every move with the authoritative engine (backend/engine/board.py).
import type { BoardJ } from "../api";

type Cell = [number, number];

function hasMatchAt(b: BoardJ, cells: Cell[]): boolean {
  const n = b.length;
  const color = (r: number, c: number) => {
    const p = r >= 0 && r < n && c >= 0 && c < n ? b[r][c] : null;
    return p && p[0] >= 0 ? p[0] : -2;
  };
  for (const [r, c] of cells) {
    const k = color(r, c);
    if (k < 0) continue;
    let h = 1, v = 1;
    for (let i = c - 1; color(r, i) === k; i--) h++;
    for (let i = c + 1; color(r, i) === k; i++) h++;
    for (let i = r - 1; color(i, c) === k; i--) v++;
    for (let i = r + 1; color(i, c) === k; i++) v++;
    if (h >= 3 || v >= 3) return true;
  }
  return false;
}

export function localSwapValid(board: BoardJ, a: Cell, b: Cell): boolean {
  const n = board.length;
  const inb = ([r, c]: Cell) => r >= 0 && r < n && c >= 0 && c < n;
  if (!inb(a) || !inb(b) || Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) !== 1) return false;
  const pa = board[a[0]][a[1]], pb = board[b[0]][b[1]];
  if (!pa || !pb) return false;
  if (pa[1] && pb[1]) return true;
  if (pa[1] || pb[1]) return true; // rules 1.4.0: a special dragged onto any neighbour fires from its new cell
  const g = board.map((row) => row.slice());
  g[a[0]][a[1]] = pb;
  g[b[0]][b[1]] = pa;
  return hasMatchAt(g, [a, b]);
}
