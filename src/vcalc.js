// Elections: counting, ranking, ties and turnout. Pure functions, shared by the Worker and the tests.
// posts:     [{ id, name, seats }]
// nominees:  approved nominees [{ id, post, name, cls }]
// ballots:   [{ picks: { postId: [nomineeId, ...] } }]
// roll:      [{ type, cls, level, voted }]
// decisions: { postId: [nomineeId, ...] }  chosen by the election officer to break a tie
export const vtTally = ({ posts, nominees, ballots, roll, decisions }) => {
  decisions = decisions || {};
  const cast = ballots.length;
  const out = posts.map((p) => {
    const noms = nominees.filter((n) => n.post === p.id), votes = {};
    noms.forEach((n) => (votes[n.id] = 0));
    let voted = 0, total = 0;
    ballots.forEach((b) => { const ids = (b.picks && b.picks[p.id]) || []; if (ids.length) voted++; ids.forEach((id) => { if (id in votes) { votes[id]++; total++; } }); });
    const rows = noms.map((n) => ({ id: n.id, name: n.name, cls: n.cls || '', votes: votes[n.id] })).sort((a, b) => b.votes - a.votes || String(a.name).localeCompare(String(b.name)));
    let rank = 0, prev = null;
    rows.forEach((r, i) => { if (r.votes !== prev) { rank = i + 1; prev = r.votes; } r.rank = rank; r.pct = voted ? Math.round((r.votes / voted) * 1000) / 10 : 0; });
    const seats = Math.max(1, Number(p.seats) || 1), unopposed = noms.length > 0 && noms.length <= seats;
    let winners = [], tie = null;
    if (unopposed) winners = rows.map((r) => r.id);
    else if (rows.length) {
      const edge = rows[seats - 1] ? rows[seats - 1].votes : -1, clear = rows.filter((r) => r.votes > edge), group = rows.filter((r) => r.votes === edge);
      const need = seats - clear.length;
      if (edge <= 0) winners = clear.map((r) => r.id);                                   // nobody wins on no votes
      else if (group.length <= need) winners = rows.slice(0, seats).map((r) => r.id);
      else {
        const pick = (decisions[p.id] || []).filter((id) => group.some((g) => g.id === id));
        winners = clear.map((r) => r.id);
        if (pick.length === need) winners = winners.concat(pick);
        else tie = { votes: edge, need, names: group.map((g) => g.name), ids: group.map((g) => g.id), decided: false };
      }
    }
    rows.forEach((r) => { r.win = winners.includes(r.id); r.unopposed = unopposed; r.tied = !!(tie && tie.ids.includes(r.id)); });
    const margin = rows.length > 1 ? rows[0].votes - rows[1].votes : null;
    return { id: p.id, name: p.name, seats, rows, winners, tie, unopposed, voted, abstained: cast - voted, total, margin, empty: !noms.length };
  });
  const grp = (key) => { const m = {}; roll.forEach((r) => { const k = r[key] || '—'; (m[k] = m[k] || { name: k, eligible: 0, voted: 0 }); m[k].eligible++; if (r.voted) m[k].voted++; }); return Object.values(m).map((x) => ({ ...x, pct: x.eligible ? Math.round((x.voted / x.eligible) * 1000) / 10 : 0 })).sort((a, b) => String(a.name).localeCompare(String(b.name))); };
  const eligible = roll.length, voted = roll.filter((r) => r.voted).length;
  return { posts: out, cast, turnout: { eligible, voted, pct: eligible ? Math.round((voted / eligible) * 1000) / 10 : 0, byType: grp('type'), byClass: grp('cls'), byLevel: grp('level') }, unresolved: out.filter((p) => p.tie).length };
};
// A voting code is shown as XXXX-XXXX; people type it in any case and with or without the dash.
export const vtNormCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
