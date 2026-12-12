// Valid-move finder for E2E scripts (mirrors the client pre-check).
function validMoves(board) {
  const n = board.length, res = [];
  const col = (g, r, c) => (r >= 0 && r < n && c >= 0 && c < n && g[r][c] && g[r][c][0] >= 0 ? g[r][c][0] : -2);
  const matchAt = (g, r, c) => {
    const k = col(g, r, c); if (k < 0) return false;
    let h = 1, v = 1;
    for (let i = c - 1; col(g, r, i) === k; i--) h++;
    for (let i = c + 1; col(g, r, i) === k; i++) h++;
    for (let i = r - 1; col(g, i, c) === k; i--) v++;
    for (let i = r + 1; col(g, i, c) === k; i++) v++;
    return h >= 3 || v >= 3;
  };
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) for (const [r2, c2] of [[r, c + 1], [r + 1, c]]) {
    if (r2 >= n || c2 >= n) continue;
    const pa = board[r][c], pb = board[r2][c2];
    let ok = (pa[1] && pb[1]) || pa[1] === "prism" || pb[1] === "prism";
    if (!ok) {
      const g = board.map((x) => x.slice()); g[r][c] = pb; g[r2][c2] = pa;
      ok = matchAt(g, r, c) || matchAt(g, r2, c2);
    }
    if (ok) res.push([[r, c], [r2, c2]]);
  }
  return res;
}

module.exports = { validMoves };
