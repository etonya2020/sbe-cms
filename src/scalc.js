// Results analysis shared by the server (student portal) and the browser (staff pages).
// Pure functions, no imports; written so build.mjs can inline them into the page.
export function scRankOf(list, key) {            // competition ranking: 1,2,2,4 ; list = [{id, v}]
  var s = list.filter(function (x) { return x[key] != null }).sort(function (a, b) { return b[key] - a[key] }), out = {}, last = null, pos = 0;
  s.forEach(function (x, i) { if (last === null || x[key] !== last) { pos = i + 1; last = x[key] } out[x.id] = pos });
  return { pos: out, n: s.length };
}
export function scAnalyse(inp) {
  var term = inp.term || '', as = (inp.assessments || []).filter(function (a) { return !term || a.term === term });
  var stu = {}, subjPos = {}, asRank = {}, byCls = {}, byLvl = {};
  (inp.students || []).forEach(function (s) { stu[s.id] = { cls: s.cls, lvl: (inp.clsLevel || {})[s.cls] || s.cls, subs: {}, tot: 0, k: 0, mean: null }; (byCls[s.cls] = byCls[s.cls] || []).push(s.id); var l = stu[s.id].lvl; (byLvl[l] = byLvl[l] || []).push(s.id) });
  var raw = {};                                   // student -> subject -> [pct]
  as.forEach(function (a) {
    var mk = (inp.marks || {})[a.id] || {}, max = +a.max || 100, list = [];
    Object.keys(mk).forEach(function (sid) {
      var v = mk[sid]; if (typeof v !== 'number' || !stu[sid]) return;
      var p = v * 100 / max; (raw[sid] = raw[sid] || {}); (raw[sid][a.subj] = raw[sid][a.subj] || []).push(p); list.push({ id: sid, p: p });
    });
    var r = scRankOf(list, 'p'), o = {}; list.forEach(function (x) { o[x.id] = { pos: r.pos[x.id], n: r.n, pct: x.p } }); asRank[a.id] = o;
  });
  Object.keys(raw).forEach(function (sid) {
    var o = stu[sid], tot = 0, k = 0;
    Object.keys(raw[sid]).forEach(function (sj) { var v = raw[sid][sj], m = v.reduce(function (x, y) { return x + y }, 0) / v.length; o.subs[sj] = { pct: m, n: v.length }; tot += m; k++ });
    o.tot = tot; o.k = k; o.mean = k ? tot / k : null;
  });
  var rankGroup = function (groups, f) {
    Object.keys(groups).forEach(function (g) {
      var ids = groups[g], r = scRankOf(ids.map(function (id) { return { id: id, v: stu[id].mean } }), 'v');
      ids.forEach(function (id) { f(id, r.pos[id], r.n) });
      var subs = {}; ids.forEach(function (id) { Object.keys(stu[id].subs).forEach(function (sj) { subs[sj] = 1 }) });
      Object.keys(subs).forEach(function (sj) {
        var rr = scRankOf(ids.map(function (id) { return { id: id, v: stu[id].subs[sj] ? stu[id].subs[sj].pct : null } }), 'v');
        ids.forEach(function (id) { if (rr.pos[id]) { var d = (subjPos[sj] = subjPos[sj] || {}); d[id] = d[id] || {}; f.kind === 'c' ? (d[id].cls = rr.pos[id], d[id].nCls = rr.n) : (d[id].lvl = rr.pos[id], d[id].nLvl = rr.n) } });
      });
    });
  };
  var fc = function (id, p, n) { stu[id].posCls = p; stu[id].nCls = n }; fc.kind = 'c';
  var fl = function (id, p, n) { stu[id].posLvl = p; stu[id].nLvl = n }; fl.kind = 'l';
  rankGroup(byCls, fc); rankGroup(byLvl, fl);
  return { stu: stu, subjPos: subjPos, asRank: asRank, assessments: as };
}
export function scGradeOf(grading, pct) {
  var g = (grading || []).slice().sort(function (a, b) { return b.min - a.min });
  for (var i = 0; i < g.length; i++) if (pct >= g[i].min) return { g: g[i].g, r: g[i].r || '' };
  return { g: '', r: '' };
}
