/* Press Box engine: data loading, stat catalogue, rankings, query parsing, projections. */
'use strict';
var PB = (function () {
  const DAY0 = Date.UTC(2000, 0, 1);
  const dnum = s => Math.round((Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) - DAY0) / 864e5);
  const dstr = n => new Date(DAY0 + n * 864e5).toISOString().slice(0, 10);
  const val = (g, x) => typeof x === 'function' ? x(g) : g(x);

  /* ---------- stat builders ---------- */
  // A: per-game average of a summed field. R: ratio of two sums. F: custom formula.
  function A(id, label, f, o = {}) {
    return Object.assign({ id, label, kind: 'avg', f, dec: 1,
      v: (g, n, mode) => mode === 'tot' ? g(f) : mode === 'p36' ? (g('min') ? g(f) / g('min') * 36 : null) : g(f) / n }, o);
  }
  function R(id, label, num, den, o = {}) {
    const sc = o.sc ?? 100;
    return Object.assign({ id, label, kind: 'ratio', pct: sc === 100, dec: sc === 100 ? 1 : 2,
      v: g => { const d = val(g, den); return d ? val(g, num) / d * sc : null; } }, o);
  }
  function F(id, label, fn, o = {}) { return Object.assign({ id, label, kind: 'calc', dec: 1, v: fn }, o); }

  /* ---------- NBA catalogue ---------- */
  const nbaPlayer = [
    A('pts', 'Points', 'pts', { g: 'Scoring', syn: ['points', 'pts', 'scoring', 'score', 'ppg'] }),
    A('reb', 'Rebounds', 'reb', { g: 'Rebounding', syn: ['rebounds', 'boards', 'rebs', 'reb', 'rebounding', 'rpg'] }),
    A('ast', 'Assists', 'ast', { g: 'Playmaking', syn: ['assists', 'dimes', 'ast', 'asts', 'apg'] }),
    A('tpm', '3-pointers made', 'tpm', { g: 'Shooting', syn: ['threes made', '3s made', 'three pointers made', '3-pointers made', '3 pointers made', '3pm', 'threes', '3s', 'three pointers', '3 pointers', '3-pointers', 'triples', 'treys'] }),
    A('pra', 'Pts + reb + ast', 'pra', { g: 'Combos', syn: ['pra', 'points rebounds assists', 'points rebounds and assists', 'pts+reb+ast', 'p+r+a', 'pts reb ast'] }),
    A('pr', 'Pts + reb', 'pr', { g: 'Combos', syn: ['points and rebounds', 'points + rebounds', 'pts+reb', 'p+r'] }),
    A('pa', 'Pts + ast', 'pa', { g: 'Combos', syn: ['points and assists', 'points + assists', 'pts+ast', 'p+a'] }),
    A('ra', 'Reb + ast', 'ra', { g: 'Combos', syn: ['rebounds and assists', 'rebounds + assists', 'reb+ast', 'r+a'] }),
    A('stl', 'Steals', 'stl', { g: 'Defense', syn: ['steals', 'stl', 'spg'] }),
    A('blk', 'Blocks', 'blk', { g: 'Defense', syn: ['blocks', 'blk', 'blocked shots', 'bpg'] }),
    A('stocks', 'Steals + blocks', 'stocks', { g: 'Defense', syn: ['stocks', 'steals and blocks', 'steals + blocks', 'stl+blk'] }),
    A('fp', 'Fantasy points (DK)', 'fp', { g: 'Fantasy', syn: ['fantasy points', 'fantasy', 'dk points', 'draftkings', 'fpts', 'dfs'] }),
    A('min', 'Minutes', 'min', { g: 'Playing time', syn: ['minutes', 'mins', 'playing time', 'mpg'] }),
    A('oreb', 'Offensive rebounds', 'oreb', { g: 'Rebounding', syn: ['offensive rebounds', 'offensive boards', 'oreb', 'orebs'] }),
    A('dreb', 'Defensive rebounds', 'dreb', { g: 'Rebounding', syn: ['defensive rebounds', 'defensive boards', 'dreb', 'drebs'] }),
    A('tov', 'Turnovers', 'tov', { g: 'Playmaking', good: -1, syn: ['turnovers', 'tov', 'giveaways', 'tos'] }),
    R('astto', 'Assist-to-turnover', 'ast', 'tov', { g: 'Playmaking', sc: 1, syn: ['assist to turnover', 'ast/to', 'assist turnover ratio', 'ast to'] , q: ['ast', 2] }),
    A('pf', 'Fouls', 'pf', { g: 'Defense', good: -1, syn: ['fouls', 'personal fouls'] }),
    A('fgm', 'Field goals made', 'fgm', { g: 'Shooting', syn: ['field goals made', 'fgm', 'made shots', 'made field goals', 'field goals'] }),
    A('fga', 'Field goal attempts', 'fga', { g: 'Shooting', syn: ['field goal attempts', 'fga', 'shot attempts', 'shots'] }),
    R('fgp', 'Field goal %', 'fgm', 'fga', { g: 'Shooting', syn: ['field goal percentage', 'field goal %', 'fg%', 'fg pct', 'fg percentage', 'shooting percentage', 'shooting %'], q: ['fga', 6] }),
    A('tpa', '3-point attempts', 'tpa', { g: 'Shooting', syn: ['three point attempts', '3-point attempts', '3 point attempts', '3pa', 'threes attempted', '3s attempted', 'three-point attempts'] }),
    R('tpp', '3-point %', 'tpm', 'tpa', { g: 'Shooting', syn: ['three point percentage', '3-point percentage', '3 point percentage', '3-point %', '3p%', '3pt%', '3pt percentage', 'three point %', 'three-point percentage', '3 point %'], q: ['tpa', 3] }),
    A('ftm', 'Free throws made', 'ftm', { g: 'Shooting', syn: ['free throws made', 'ftm', 'free throws'] }),
    A('fta', 'Free throw attempts', 'fta', { g: 'Shooting', syn: ['free throw attempts', 'fta', 'trips to the line', 'free throws attempted'] }),
    R('ftp', 'Free throw %', 'ftm', 'fta', { g: 'Shooting', syn: ['free throw percentage', 'free throw %', 'ft%', 'ft percentage'], q: ['fta', 2] }),
    A('fg2m', '2-pointers made', 'fg2m', { g: 'Shooting', syn: ['2-pointers made', 'two pointers made', '2 pointers made', '2pm', 'twos'] }),
    A('fg2a', '2-point attempts', 'fg2a', { g: 'Shooting', syn: ['two point attempts', '2-point attempts', '2pa'] }),
    R('fg2p', '2-point %', 'fg2m', 'fg2a', { g: 'Shooting', syn: ['two point percentage', '2-point %', '2p%', '2 point percentage'], q: ['fg2a', 4] }),
    R('ts', 'True shooting %', 'pts', g => 2 * (g('fga') + 0.44 * g('fta')), { g: 'Shooting', syn: ['true shooting', 'ts%', 'true shooting percentage'], q: ['fga', 6] }),
    // rate stats from the box score (Basketball-Reference definitions), using his team's totals in the games he played
    R('usg', 'Usage rate', g => (g('fga') + 0.44 * g('fta') + g('tov')) * g('tmin') / 5, g => g('min') * (g('tfga') + 0.44 * g('tfta') + g('ttov')), { g: 'Advanced', syn: ['usage rate', 'usage', 'usg', 'usg%', 'usage percentage'], q: ['min', 12] }),
    R('astp', 'Assist %', 'ast', g => g('tmin') ? g('min') / (g('tmin') / 5) * g('tfgm') - g('fgm') : 0, { g: 'Advanced', syn: ['assist percentage', 'assist rate', 'ast%', 'assist %'], q: ['min', 12] }),
    R('trbp', 'Rebound %', g => g('reb') * g('tmin') / 5, g => g('min') * (g('treb') + g('oreb_o')), { g: 'Advanced', syn: ['rebound percentage', 'rebound rate', 'trb%', 'reb%', 'rebound %'], q: ['min', 12] }),
    R('orbp', 'Offensive rebound %', g => g('oreb') * g('tmin') / 5, g => g('min') * (g('toreb') + g('odreb')), { g: 'Advanced', syn: ['offensive rebound percentage', 'offensive rebound rate', 'orb%', 'oreb%'], q: ['min', 12] }),
    R('drbp', 'Defensive rebound %', g => g('dreb') * g('tmin') / 5, g => g('min') * (g('tdreb') + g('ooreb')), { g: 'Advanced', syn: ['defensive rebound percentage', 'defensive rebound rate', 'drb%', 'dreb%'], q: ['min', 12] }),
    R('tovp', 'Turnover %', 'tov', g => g('fga') + 0.44 * g('fta') + g('tov'), { g: 'Advanced', syn: ['turnover percentage', 'turnover rate', 'tov%', 'turnover %'], q: ['min', 12] }),
    R('efg', 'Effective FG %', g => g('fgm') + 0.5 * g('tpm'), 'fga', { g: 'Shooting', syn: ['effective field goal', 'efg', 'efg%', 'effective fg'], q: ['fga', 6] }),
    A('dd', 'Double-doubles', 'dd', { g: 'Milestones', rate: 1, syn: ['double doubles', 'double-doubles', 'double double'] }),
    A('td', 'Triple-doubles', 'td', { g: 'Milestones', rate: 1, syn: ['triple doubles', 'triple-doubles', 'triple double'] }),
    A('pm', 'Plus-minus', 'pm', { g: 'Impact', nov: 1, syn: ['plus minus', 'plus-minus', '+/-'] }),
  ];
  const nbaTeam = [
    A('pts', 'Points', 'pts', { g: 'Scoring', al: 'Points allowed', syn: ['points', 'scoring', 'ppg', 'pts'], asyn: ['points allowed', 'opponent points', 'opp ppg'] }),
    F('margin', 'Point differential', (g, n, m, go) => (g('pts') - go('pts')) / n, { g: 'Scoring', own: 1, syn: ['point differential', 'margin', 'differential', 'margin of victory', 'plus minus', 'point diff'] }),
    F('win', 'Win %', (g, n) => g('w') / n * 100, { g: 'Scoring', own: 1, pct: 1, syn: ['win percentage', 'win %', 'wins', 'record', 'winning'] }),
    A('q1', '1st-quarter points', 'q1', { g: 'Scoring', syn: ['first quarter points', '1st quarter points', 'first quarter', '1st quarter', 'q1'] }),
    A('q2', '2nd-quarter points', 'q2', { g: 'Scoring', syn: ['second quarter points', '2nd quarter points', 'second quarter', '2nd quarter', 'q2'] }),
    A('q3', '3rd-quarter points', 'q3', { g: 'Scoring', syn: ['third quarter points', '3rd quarter points', 'third quarter', '3rd quarter', 'q3'] }),
    A('q4', '4th-quarter points', 'q4', { g: 'Scoring', syn: ['fourth quarter points', '4th quarter points', 'fourth quarter', '4th quarter', 'q4', 'crunch time'] }),
    F('h1', '1st-half points', (g, n, m) => (g('q1') + g('q2')) / (m === 'tot' ? 1 : n), { g: 'Scoring', syn: ['first half points', '1st half points', 'first half', '1st half'] }),
    F('h2', '2nd-half points', (g, n, m) => (g('q3') + g('q4')) / (m === 'tot' ? 1 : n), { g: 'Scoring', syn: ['second half points', '2nd half points', 'second half', '2nd half'] }),
    A('bpts', 'Bench points', 'bpts', { g: 'Scoring', syn: ['bench points', 'bench scoring', 'second unit points'] }),
    A('spts', 'Starter points', 'spts', { g: 'Scoring', syn: ['starter points', 'starters points', 'starting lineup points'] }),
    A('pitp', 'Points in the paint', 'pitp', { g: 'Scoring', syn: ['points in the paint', 'paint points', 'paint scoring', 'pitp'] }),
    A('fbp', 'Fast-break points', 'fbp', { g: 'Scoring', syn: ['fast break points', 'fast-break points', 'transition points', 'fast break'] }),
    A('potov', 'Points off turnovers', 'potov', { g: 'Scoring', syn: ['points off turnovers'] }),
    A('poss', 'Pace (possessions)', 'poss', { g: 'Efficiency', syn: ['pace', 'possessions', 'tempo', 'fastest pace'] }),
    R('ortg', 'Offensive rating', 'pts', 'poss', { g: 'Efficiency', al: 'Defensive rating', sc: 100, pct: 0, dec: 1, syn: ['offensive rating', 'ortg', 'points per 100', 'offensive efficiency'], asyn: ['defensive rating', 'drtg', 'defensive efficiency'] }),
    F('net', 'Net rating', (g, n, m, go) => g('poss') && go('poss') ? (g('pts') / g('poss') - go('pts') / go('poss')) * 100 : null, { g: 'Efficiency', own: 1, syn: ['net rating', 'netrtg', 'net efficiency'] }),
    ...['fgm', 'fga', 'fgp', 'tpm', 'tpa', 'tpp', 'ftm', 'fta', 'ftp', 'fg2m', 'fg2a', 'fg2p', 'ts', 'efg'].map(id => Object.assign({}, nbaPlayer.find(s => s.id === id), { q: null })),
    R('tpr', '3-point attempt rate', 'tpa', 'fga', { g: 'Shooting', syn: ['3-point rate', 'three point rate', '3pa rate', '3 point attempt rate'] }),
    R('ftr', 'Free-throw rate', 'fta', 'fga', { g: 'Shooting', syn: ['free throw rate', 'ft rate', 'fta rate'] }),
    A('reb', 'Rebounds', 'reb', { g: 'Rebounding', syn: ['rebounds', 'boards', 'rebounding'] }),
    A('oreb', 'Offensive rebounds', 'oreb', { g: 'Rebounding', syn: ['offensive rebounds', 'offensive boards', 'second chances', 'oreb'] }),
    A('dreb', 'Defensive rebounds', 'dreb', { g: 'Rebounding', syn: ['defensive rebounds', 'defensive boards', 'dreb'] }),
    F('orebp', 'Offensive rebound %', (g, n, m, go) => (g('oreb') + go('dreb')) ? g('oreb') / (g('oreb') + go('dreb')) * 100 : null, { g: 'Rebounding', pct: 1, syn: ['offensive rebound percentage', 'offensive rebound %', 'oreb%'] }),
    A('ast', 'Assists', 'ast', { g: 'Playmaking', syn: ['assists', 'dimes'] }),
    R('astp', 'Assist rate (of made FGs)', 'ast', 'fgm', { g: 'Playmaking', syn: ['assist rate', 'assist percentage', 'ball movement'] }),
    A('tov', 'Turnovers', 'tov', { g: 'Playmaking', good: -1, al: 'Turnovers forced', syn: ['turnovers', 'giveaways'], asyn: ['turnovers forced', 'takeaways', 'forced turnovers'] }),
    R('tovp', 'Turnover %', 'tov', 'poss', { g: 'Playmaking', good: -1, al: 'Opponent turnover %', syn: ['turnover percentage', 'turnover %', 'tov%', 'turnover rate'] }),
    A('stl', 'Steals', 'stl', { g: 'Defense', syn: ['steals'] }),
    A('blk', 'Blocks', 'blk', { g: 'Defense', syn: ['blocks', 'blocked shots'] }),
    A('pf', 'Fouls', 'pf', { g: 'Defense', good: -1, al: 'Fouls drawn', syn: ['fouls', 'personal fouls'], asyn: ['fouls drawn'] }),
    A('lead', 'Largest lead', 'lead', { g: 'Scoring', syn: ['largest lead', 'biggest lead'] }),
    A('tech', 'Technical fouls', 'tech', { g: 'Defense', good: -1, syn: ['technical fouls', 'technicals', 'techs'] }),
  ];
  const nbaPos = [
    // the one player in each starting spot, slotted per game (see slotStarters)
    { id: 'PG1', label: 'starting point guards', short: 'Starting PG', syn: ['starting point guards', 'starting point guard', 'starting pgs', 'starting pg', 'point guards', 'point guard', 'pgs', 'pg', 'pg1'], m: r => r.slot === 1 },
    { id: 'SG1', label: 'starting shooting guards', short: 'Starting SG', syn: ['starting shooting guards', 'starting shooting guard', 'starting sgs', 'starting sg', 'shooting guards', 'shooting guard', 'sgs', 'sg', '2-guards', 'two guards', 'sg1'], m: r => r.slot === 2 },
    { id: 'SF1', label: 'starting small forwards', short: 'Starting SF', syn: ['starting small forwards', 'starting small forward', 'starting sfs', 'starting sf', 'small forwards', 'small forward', 'sfs', 'sf', 'sf1'], m: r => r.slot === 3 },
    { id: 'PF1', label: 'starting power forwards', short: 'Starting PF', syn: ['starting power forwards', 'starting power forward', 'starting pfs', 'starting pf', 'power forwards', 'power forward', 'pfs', 'stretch fours', 'fours', 'pf1'], m: r => r.slot === 4 },
    { id: 'C1', label: 'starting centers', short: 'Starting C', syn: ['starting centers', 'starting center', 'starting centres', 'starting centre', 'starting cs', 'starting c', 'centers', 'centres', 'center', 'centre', 'bigs', 'big men', 'bigmen', 'fives', 'c1'], m: r => r.slot === 5 },
    // every player of a position, starters and bench added together
    { id: 'PG', label: 'all point guards (starters and bench)', short: 'All PGs', syn: ['all point guards', 'every point guard', 'all pgs'], m: (r, P) => P[r.p].p5 === 'PG' },
    { id: 'SG', label: 'all shooting guards (starters and bench)', short: 'All SGs', syn: ['all shooting guards', 'every shooting guard', 'all sgs'], m: (r, P) => P[r.p].p5 === 'SG' },
    { id: 'SF', label: 'all small forwards (starters and bench)', short: 'All SFs', syn: ['all small forwards', 'every small forward', 'all sfs'], m: (r, P) => P[r.p].p5 === 'SF' },
    { id: 'PF', label: 'all power forwards (starters and bench)', short: 'All PFs', syn: ['all power forwards', 'every power forward', 'all pfs'], m: (r, P) => P[r.p].p5 === 'PF' },
    { id: 'C', label: 'all centers (starters and bench)', short: 'All Cs', syn: ['all centers', 'every center', 'all centres', 'all bigs'], m: (r, P) => P[r.p].p5 === 'C' },
    { id: 'G', label: 'all guards', short: 'Guards', syn: ['guards', 'all guards', 'backcourt', 'backcourts'], m: (r, P) => P[r.p].p === 'G' },
    { id: 'F', label: 'all forwards', short: 'Forwards', syn: ['forwards', 'all forwards', 'frontcourt', 'wings'], m: (r, P) => P[r.p].p === 'F' },
    { id: 'ST', label: 'the starting five combined', short: 'Starting five', syn: ['starters', 'starting lineups', 'starting five', 'starting lineup', 'all starters'], m: r => r.st === 1 },
    { id: 'BN', label: 'bench players', short: 'Bench', syn: ['bench players', 'bench', 'reserves', 'second unit', 'backups'], m: r => r.st === 0 },
    { id: 'ALL', label: 'all players', short: 'All', syn: [], m: () => true },
  ];

  /* ---------- NFL catalogue ---------- */
  const nflPlayer = [
    A('ppr', 'Fantasy points (PPR)', 'ppr', { g: 'Fantasy', syn: ['fantasy points', 'fantasy', 'ppr', 'ppr points', 'fpts', 'dfs'] }),
    A('half', 'Fantasy points (half PPR)', 'half', { g: 'Fantasy', syn: ['half ppr', 'half-ppr', 'half point ppr'] }),
    A('fpts', 'Fantasy points (standard)', 'fpts', { g: 'Fantasy', syn: ['standard fantasy', 'standard scoring', 'non-ppr', 'standard points'] }),
    A('pyds', 'Passing yards', 'pyds', { g: 'Passing', syn: ['passing yards', 'pass yards', 'pass yds', 'passing yds', 'yards passing', 'throwing yards', 'passing yardage'] }),
    A('ptd', 'Passing TDs', 'ptd', { g: 'Passing', syn: ['passing touchdowns', 'passing tds', 'pass tds', 'touchdown passes', 'td passes', 'passing td'] }),
    A('cmp', 'Completions', 'cmp', { g: 'Passing', syn: ['completions', 'completed passes'] }),
    A('att', 'Pass attempts', 'att', { g: 'Passing', syn: ['pass attempts', 'passing attempts', 'throws', 'dropbacks'] }),
    R('cmpp', 'Completion %', 'cmp', 'att', { g: 'Passing', syn: ['completion percentage', 'completion %', 'comp %', 'cmp%', 'completion rate', 'accuracy'], q: ['att', 12] }),
    R('ypa', 'Yards per attempt', 'pyds', 'att', { g: 'Passing', sc: 1, syn: ['yards per attempt', 'ypa', 'yards per pass attempt', 'yards per pass'], q: ['att', 12] }),
    A('int', 'Interceptions thrown', 'int', { g: 'Passing', good: -1, syn: ['interceptions thrown', 'picks thrown', 'ints thrown'] }),
    A('sk', 'Sacks taken', 'sk', { g: 'Passing', good: -1, syn: ['sacks taken', 'times sacked', 'sacked'] }),
    A('pair', 'Passing air yards', 'pair', { g: 'Passing', syn: ['passing air yards', 'intended air yards'] }),
    A('pfd', 'Passing first downs', 'pfd', { g: 'Passing', syn: ['passing first downs'] }),
    F('pepa', 'Passing EPA per play', g => (g('att') + g('sk')) ? g('pepa') / (g('att') + g('sk')) : null, { g: 'Passing', dec: 2, syn: ['passing epa', 'epa per dropback', 'qb epa'], q: ['att', 12] }),
    A('ryds', 'Rushing yards', 'ryds', { g: 'Rushing', syn: ['rushing yards', 'rush yards', 'rush yds', 'rushing yds', 'yards rushing', 'ground yards', 'yards on the ground'] }),
    A('car', 'Carries', 'car', { g: 'Rushing', syn: ['carries', 'rush attempts', 'rushing attempts', 'rushes', 'attempts on the ground'] }),
    R('ypc', 'Yards per carry', 'ryds', 'car', { g: 'Rushing', sc: 1, syn: ['yards per carry', 'ypc', 'yards per rush', 'rushing average'], q: ['car', 6] }),
    A('rtd', 'Rushing TDs', 'rtd', { g: 'Rushing', syn: ['rushing touchdowns', 'rushing tds', 'rush tds', 'rushing td', 'ground scores'] }),
    A('rfd', 'Rushing first downs', 'rfd', { g: 'Rushing', syn: ['rushing first downs'] }),
    A('r10', '10+ yard runs', 'r10', { g: 'Rushing', syn: ['10+ yard runs', 'explosive runs', 'long runs', 'big runs', '10 yard runs'] }),
    A('rzc', 'Red-zone carries', 'rzc', { g: 'Rushing', syn: ['red zone carries', 'red-zone carries', 'red zone rushes'] }),
    A('glc', 'Goal-line carries (inside 5)', 'glc', { g: 'Rushing', syn: ['goal line carries', 'goal-line carries', 'goal line work', 'inside the 5'] }),
    A('stf', 'Runs stuffed (0 or less)', 'stf', { g: 'Rushing', good: -1, syn: ['stuffed runs', 'runs stuffed', 'stuffs', 'negative runs'] }),
    F('repa', 'Rushing EPA per carry', g => g('car') ? g('repa') / g('car') : null, { g: 'Rushing', dec: 2, syn: ['rushing epa', 'epa per carry', 'epa per rush'], q: ['car', 6] }),
    A('recyds', 'Receiving yards', 'recyds', { g: 'Receiving', syn: ['receiving yards', 'rec yards', 'rec yds', 'receiving yds', 'yards receiving', 'receiving yardage'] }),
    A('rec', 'Receptions', 'rec', { g: 'Receiving', syn: ['receptions', 'catches', 'recs', 'rec'] }),
    A('tgt', 'Targets', 'tgt', { g: 'Receiving', syn: ['targets', 'looks', 'tgts', 'targeted'] }),
    A('rectd', 'Receiving TDs', 'rectd', { g: 'Receiving', syn: ['receiving touchdowns', 'receiving tds', 'rec tds', 'touchdown catches', 'td catches', 'receiving td'] }),
    R('catchp', 'Catch rate', 'rec', 'tgt', { g: 'Receiving', syn: ['catch rate', 'catch percentage', 'catch %'], q: ['tgt', 3] }),
    R('ypr', 'Yards per catch', 'recyds', 'rec', { g: 'Receiving', sc: 1, syn: ['yards per catch', 'yards per reception', 'ypr', 'average per catch'], q: ['rec', 2] }),
    R('ypt', 'Yards per target', 'recyds', 'tgt', { g: 'Receiving', sc: 1, syn: ['yards per target', 'ypt'], q: ['tgt', 3] }),
    A('rair', 'Air yards (receiving)', 'rair', { g: 'Receiving', syn: ['air yards', 'receiving air yards'] }),
    A('yac', 'Yards after catch', 'yac', { g: 'Receiving', syn: ['yards after catch', 'yac', 'yards after the catch', 'after the catch'] }),
    A('recfd', 'Receiving first downs', 'recfd', { g: 'Receiving', syn: ['receiving first downs'] }),
    A('rec20', '20+ yard catches', 'rec20', { g: 'Receiving', syn: ['20+ yard catches', 'explosive catches', 'long catches', 'big catches', '20 yard catches'] }),
    A('tshare', 'Target share %', 'tshare', { g: 'Receiving', nov: 1, syn: ['target share', 'share of targets'] }),
    A('ashare', 'Air yards share %', 'ashare', { g: 'Receiving', nov: 1, syn: ['air yards share', 'air yard share'] }),
    A('rzt', 'Red-zone targets', 'rzt', { g: 'Receiving', syn: ['red zone targets', 'red-zone targets'] }),
    A('ezt', 'End-zone targets', 'ezt', { g: 'Receiving', syn: ['end zone targets', 'end-zone targets'] }),
    A('dpt', 'Deep targets (20+ air yards)', 'dpt', { g: 'Receiving', syn: ['deep targets', 'deep shots', 'downfield targets'] }),
    A('scrim', 'Scrimmage yards', 'scrim', { g: 'Totals', syn: ['scrimmage yards', 'yards from scrimmage', 'all purpose yards', 'all-purpose yards', 'rushing and receiving yards', 'rush + rec yards'] }),
    A('tds', 'Total TDs', 'tds', { g: 'Totals', syn: ['total touchdowns', 'total tds', 'anytime touchdowns', 'anytime td', 'touchdowns scored'] }),
    A('touches', 'Touches', 'touches', { g: 'Totals', syn: ['touches'] }),
    A('opps', 'Opportunities (carries + targets)', 'opps', { g: 'Totals', syn: ['opportunities', 'opportunity', 'carries and targets', 'usage'] }),
    A('tkl', 'Tackles', 'tkl', { g: 'Defense', syn: ['tackles', 'total tackles', 'combined tackles'] }),
    A('solo', 'Solo tackles', 'solo', { g: 'Defense', syn: ['solo tackles'] }),
    A('tfl', 'Tackles for loss', 'tfl', { g: 'Defense', syn: ['tackles for loss', 'tfl', 'tfls'] }),
    A('dsk', 'Sacks', 'dsk', { g: 'Defense', syn: ['sacks made'] }),
    A('qbh', 'QB hits', 'qbh', { g: 'Defense', syn: ['qb hits', 'quarterback hits'] }),
    A('dint', 'Interceptions', 'dint', { g: 'Defense', syn: ['interceptions caught', 'picks made'] }),
    A('pd', 'Passes defended', 'pd', { g: 'Defense', syn: ['passes defended', 'pass breakups', 'pbus', 'passes defensed'] }),
    A('ff', 'Forced fumbles', 'ff', { g: 'Defense', syn: ['forced fumbles'] }),
    A('dtd', 'Defensive TDs', 'dtd', { g: 'Defense', syn: ['defensive touchdowns', 'defensive tds', 'pick sixes'] }),
    A('fgm', 'Field goals made', 'fgm', { g: 'Kicking', syn: ['field goals made', 'field goals', 'fgs made', 'fgm'] }),
    A('fga', 'Field goal attempts', 'fga', { g: 'Kicking', syn: ['field goal attempts', 'fg attempts', 'fga'] }),
    R('fgp', 'Field goal %', 'fgm', 'fga', { g: 'Kicking', syn: ['field goal percentage', 'field goal %', 'fg%', 'kicking accuracy'], q: ['fga', 1] }),
    A('fg50', '50+ yard field goals', 'fg50', { g: 'Kicking', syn: ['50+ yard field goals', 'long field goals', '50 yard field goals'] }),
    A('xpm', 'Extra points made', 'xpm', { g: 'Kicking', syn: ['extra points', 'extra points made', 'pats', 'xp'] }),
    A('kpts', 'Kicker points', 'kpts', { g: 'Kicking', syn: ['kicker points', 'kicking points'] }),
    A('punts', 'Punts', 'punts', { g: 'Punting', syn: ['punts'] }),
    R('pavg', 'Yards per punt', 'puntyds', 'punts', { g: 'Punting', sc: 1, syn: ['yards per punt', 'punt average', 'punting average'], q: ['punts', 2] }),
    A('in20', 'Punts inside the 20', 'in20', { g: 'Punting', syn: ['punts inside the 20', 'inside the 20', 'pinned inside 20'] }),
    A('kryds', 'Kick return yards', 'kryds', { g: 'Returns', syn: ['kick return yards', 'kickoff return yards'] }),
    A('pryds', 'Punt return yards', 'pryds', { g: 'Returns', syn: ['punt return yards'] }),
    A('fum_lost', 'Fumbles lost', 'fum_lost', { g: 'Totals', good: -1, syn: ['fumbles lost', 'fumbles'] }),
    A('osn', 'Offensive snaps', 'osn', { g: 'Snaps', syn: ['offensive snaps', 'snaps', 'snap count'] }),
    A('opct', 'Offensive snap %', 'opct', { g: 'Snaps', nov: 1, syn: ['snap share', 'snap percentage', 'snap %', 'offensive snap share'] }),
    A('dsn', 'Defensive snaps', 'dsn', { g: 'Snaps', syn: ['defensive snaps'] }),
    A('dpct', 'Defensive snap %', 'dpct', { g: 'Snaps', nov: 1, syn: ['defensive snap share', 'defensive snap %'] }),
  ];
  const own = 1;
  const nflTeam = [
    A('pts', 'Points', 'pts', { g: 'Scoring', al: 'Points allowed', syn: ['points', 'ppg', 'scoring', 'points per game'], asyn: ['points allowed', 'opponent points', 'opp ppg'] }),
    F('margin', 'Point differential', (g, n, m, go) => (g('pts') - go('pts')) / n, { g: 'Scoring', own, syn: ['point differential', 'margin', 'differential', 'point diff', 'margin of victory'] }),
    F('win', 'Win %', (g, n) => g('w') / n * 100, { g: 'Scoring', own, pct: 1, syn: ['win percentage', 'win %', 'wins', 'record'] }),
    F('ats', 'Cover rate (ATS)', g => (g('atsw') + g('atsl')) ? g('atsw') / (g('atsw') + g('atsl')) * 100 : null, { g: 'Betting', own, pct: 1, syn: ['ats', 'against the spread', 'cover rate', 'covers', 'cover', 'spread record'] }),
    F('atsm', 'Average cover margin', (g, n) => g('cm') / n, { g: 'Betting', own, syn: ['cover margin', 'ats margin', 'margin vs spread'] }),
    F('over', 'Overs hit (%)', g => (g('ovr') + g('und')) ? g('ovr') / (g('ovr') + g('und')) * 100 : null, { g: 'Betting', own, pct: 1, syn: ['over rate', 'overs', 'over', 'o/u', 'over under', 'totals'] }),
    F('totpts', 'Combined points', (g, n, m, go) => (g('pts') + go('pts')) / n, { g: 'Betting', own, syn: ['combined points', 'game total', 'total points', 'combined score'] }),
    A('q1', '1st-quarter points', 'q1', { g: 'Scoring', syn: ['first quarter points', '1st quarter points', 'first quarter', '1st quarter'] }),
    A('q2', '2nd-quarter points', 'q2', { g: 'Scoring', syn: ['second quarter points', '2nd quarter points', 'second quarter', '2nd quarter'] }),
    A('q3', '3rd-quarter points', 'q3', { g: 'Scoring', syn: ['third quarter points', '3rd quarter points', 'third quarter', '3rd quarter'] }),
    A('q4', '4th-quarter points', 'q4', { g: 'Scoring', syn: ['fourth quarter points', '4th quarter points', 'fourth quarter', '4th quarter'] }),
    F('h1', '1st-half points', (g, n, m) => (g('q1') + g('q2')) / (m === 'tot' ? 1 : n), { g: 'Scoring', syn: ['first half points', '1st half points', 'first half', '1st half'] }),
    F('h2', '2nd-half points', (g, n, m) => (g('q3') + g('q4') + g('q5')) / (m === 'tot' ? 1 : n), { g: 'Scoring', syn: ['second half points', '2nd half points', 'second half', '2nd half'] }),
    A('yds', 'Total yards', 'yds', { g: 'Offense', syn: ['total yards', 'yards', 'yardage', 'total offense', 'offense'] }),
    R('ypp', 'Yards per play', 'yds', 'plays', { g: 'Offense', sc: 1, syn: ['yards per play', 'ypp'] }),
    A('plays', 'Plays', 'plays', { g: 'Offense', syn: ['plays', 'snaps', 'play count'] }),
    A('fd', 'First downs', 'fd', { g: 'Offense', syn: ['first downs'] }),
    F('epa', 'EPA per play', g => g('plays') ? g('epa0') / g('plays') : null, { g: 'Efficiency', dec: 3, syn: ['epa per play', 'epa', 'expected points added'] }),
    R('succ', 'Success rate', 'succ', 'plays', { g: 'Efficiency', syn: ['success rate'] }),
    F('pepa', 'EPA per dropback', g => g('isdb') ? g('p_epa') / g('isdb') : null, { g: 'Efficiency', dec: 3, syn: ['epa per dropback', 'passing epa', 'pass epa'] }),
    F('repa', 'EPA per rush', g => g('isrun') ? g('r_epa') / g('isrun') : null, { g: 'Efficiency', dec: 3, syn: ['epa per rush', 'rushing epa', 'rush epa'] }),
    R('psucc', 'Dropback success rate', 'p_succ', 'isdb', { g: 'Efficiency', syn: ['pass success rate', 'dropback success'] }),
    R('rsucc', 'Rush success rate', 'r_succ', 'isrun', { g: 'Efficiency', syn: ['rush success rate', 'rushing success rate'] }),
    A('pyds', 'Passing yards', 'pyds', { g: 'Passing', syn: ['passing yards', 'pass yards', 'passing yds', 'pass yds', 'yards passing'] }),
    A('ptd', 'Passing TDs', 'ptd', { g: 'Passing', syn: ['passing touchdowns', 'passing tds', 'pass tds', 'td passes'] }),
    A('cmp', 'Completions', 'cmp', { g: 'Passing', syn: ['completions'] }),
    A('att', 'Pass attempts', 'att', { g: 'Passing', syn: ['pass attempts', 'passing attempts', 'throws'] }),
    R('cmpp', 'Completion %', 'cmp', 'att', { g: 'Passing', syn: ['completion percentage', 'completion %', 'comp %', 'completion rate'] }),
    R('ypa', 'Yards per pass attempt', 'pyds', 'att', { g: 'Passing', sc: 1, syn: ['yards per attempt', 'ypa', 'yards per pass'] }),
    R('passr', 'Pass rate', 'isdb', 'plays', { g: 'Passing', syn: ['pass rate', 'passing rate', 'pass heavy', 'pass play rate'] }),
    A('int', 'Interceptions thrown', 'int', { g: 'Passing', good: -1, al: 'Interceptions (defense)', syn: ['interceptions thrown', 'picks thrown', 'ints thrown'], asyn: ['interceptions', 'picks', 'ints', 'interceptions made'] }),
    A('sk', 'Sacks taken', 'sk', { g: 'Passing', good: -1, al: 'Sacks (defense)', syn: ['sacks allowed', 'sacks taken', 'times sacked', 'sacks given up'], asyn: ['sacks', 'sacks made', 'pass rush'] }),
    R('sackr', 'Sack rate', 'sk', g => g('att') + g('sk'), { g: 'Passing', good: -1, al: 'Sack rate (defense)', syn: ['sack rate allowed'], asyn: ['sack rate', 'pressure'] }),
    A('pair', 'Air yards', 'pair', { g: 'Passing', syn: ['air yards', 'passing air yards'] }),
    A('pyac', 'Yards after catch', 'pyac', { g: 'Passing', syn: ['yards after catch', 'yac', 'yards after the catch'] }),
    A('exp_p', '20+ yard pass plays', 'exp_p', { g: 'Explosives', syn: ['explosive passes', 'big pass plays', '20+ yard passes', '20 yard passes', 'chunk passes'] }),
    A('exp_r', '10+ yard runs', 'exp_r', { g: 'Explosives', syn: ['explosive runs', '10+ yard runs', 'big runs', 'chunk runs', 'long runs'] }),
    F('exp', 'Explosive plays', (g, n, m) => (g('exp_p') + g('exp_r')) / (m === 'tot' ? 1 : n), { g: 'Explosives', syn: ['explosive plays', 'big plays', 'chunk plays', 'explosives'] }),
    A('deep_att', 'Deep pass attempts (20+ air yds)', 'deep_att', { g: 'Pass depth', syn: ['deep pass attempts', 'deep attempts', 'deep shots', 'deep passes'] }),
    A('deep_yds', 'Deep passing yards', 'deep_yds', { g: 'Pass depth', syn: ['deep passing yards', 'deep yards', 'deep ball yards', 'deep ball', 'yards on deep passes'] }),
    R('deepc', 'Deep completion %', 'deep_cmp', 'deep_att', { g: 'Pass depth', syn: ['deep completion percentage', 'deep completion %', 'deep accuracy'] }),
    A('short_yds', 'Short passing yards (<20 air yds)', 'short_yds', { g: 'Pass depth', syn: ['short passing yards', 'short yards', 'underneath yards', 'short passes'] }),
    A('pl_yds', 'Passing yards to the left', 'pl_yds', { g: 'Pass direction', syn: ['passing yards to the left', 'passes to the left', 'left side passing'] }),
    A('pm_yds', 'Passing yards over the middle', 'pm_yds', { g: 'Pass direction', syn: ['passing yards over the middle', 'over the middle', 'middle of the field', 'passes over the middle'] }),
    A('pr_yds', 'Passing yards to the right', 'pr_yds', { g: 'Pass direction', syn: ['passing yards to the right', 'passes to the right', 'right side passing'] }),
    A('ryds', 'Rushing yards', 'ryds', { g: 'Rushing', syn: ['rushing yards', 'rush yards', 'rushing yds', 'rush yds', 'yards rushing', 'ground game', 'run game', 'yards on the ground'] }),
    A('car', 'Rush attempts', 'car', { g: 'Rushing', syn: ['rush attempts', 'carries', 'rushes', 'rushing attempts'] }),
    R('ypc', 'Yards per carry', 'ryds', 'car', { g: 'Rushing', sc: 1, syn: ['yards per carry', 'ypc', 'yards per rush'] }),
    A('rtd', 'Rushing TDs', 'rtd', { g: 'Rushing', syn: ['rushing touchdowns', 'rushing tds', 'rush tds'] }),
    A('rl_yds', 'Rushing yards to the left', 'rl_yds', { g: 'Run direction', syn: ['rushing yards to the left', 'runs to the left', 'left side runs'] }),
    A('rm_yds', 'Rushing yards up the middle', 'rm_yds', { g: 'Run direction', syn: ['rushing yards up the middle', 'up the middle', 'inside runs', 'runs up the middle', 'between the tackles'] }),
    A('rr_yds', 'Rushing yards to the right', 'rr_yds', { g: 'Run direction', syn: ['rushing yards to the right', 'runs to the right', 'right side runs'] }),
    F('rout', 'Outside rushing yards', (g, n, m) => (g('rl_yds') + g('rr_yds')) / (m === 'tot' ? 1 : n), { g: 'Run direction', syn: ['outside rushing yards', 'outside runs', 'runs outside', 'edge runs', 'outside zone'] }),
    R('stuffp', 'Runs stuffed %', 'stuff', 'isrun', { g: 'Rushing', good: -1, al: 'Run-stuff rate (defense)', syn: ['stuffed run rate', 'runs stuffed allowed'], asyn: ['run stuff rate', 'stuff rate', 'stuffed runs'] }),
    R('d3p', '3rd-down conversion %', 'd3c', 'd3a', { g: 'Situational', syn: ['third down conversion', 'third down percentage', '3rd down conversion', '3rd down %', 'third down %', 'third downs', '3rd downs', 'third down'] }),
    A('d3a', '3rd-down attempts', 'd3a', { g: 'Situational', syn: ['third down attempts', '3rd down attempts'] }),
    R('d4p', '4th-down conversion %', 'd4c', 'd4a', { g: 'Situational', syn: ['fourth down conversion', '4th down conversion', '4th down %', 'fourth down %', 'fourth downs'] }),
    A('d4a', '4th-down attempts', 'd4a', { g: 'Situational', syn: ['fourth down attempts', '4th down attempts', 'go for it'] }),
    A('rz', 'Red-zone trips', 'rz', { g: 'Situational', syn: ['red zone trips', 'red-zone trips', 'red zone drives', 'red zone visits'] }),
    R('rztd', 'Red-zone TD %', 'rztd', 'rz', { g: 'Situational', syn: ['red zone td', 'red zone touchdown percentage', 'red zone efficiency', 'red zone scoring', 'red zone %', 'red zone'] }),
    A('to', 'Turnovers', 'to', { g: 'Ball security', good: -1, al: 'Takeaways', syn: ['turnovers', 'giveaways', 'turnovers committed'], asyn: ['takeaways', 'turnovers forced', 'forced turnovers'] }),
    A('fuml', 'Fumbles lost', 'fuml', { g: 'Ball security', good: -1, al: 'Fumble recoveries (defense)', syn: ['fumbles lost', 'fumbles'], asyn: ['fumble recoveries'] }),
    A('pen', 'Penalties', 'pen', { g: 'Discipline', good: -1, syn: ['penalties', 'flags', 'penalized'] }),
    A('peny', 'Penalty yards', 'peny', { g: 'Discipline', good: -1, syn: ['penalty yards', 'penalty yardage'] }),
    F('top', 'Time of possession (min)', (g, n) => g('top_s') / 60 / n, { g: 'Drives', syn: ['time of possession', 'possession time', 'top'] }),
    A('drives', 'Drives', 'drives', { g: 'Drives', syn: ['drives', 'possessions'] }),
    F('ppd', 'Points per drive', (g) => g('drives') ? g('pts') / g('drives') : null, { g: 'Drives', dec: 2, syn: ['points per drive', 'ppd'] }),
    R('tdd', 'Touchdown drive %', 'td_dr', 'drives', { g: 'Drives', syn: ['touchdown drive percentage', 'td drive %', 'touchdown drives'] }),
    R('scd', 'Scoring drive %', 'sc_dr', 'drives', { g: 'Drives', syn: ['scoring drive percentage', 'scoring drives', 'scoring drive %'] }),
    R('tno', '3-and-out %', 'three_out', 'drives', { g: 'Drives', good: -1, syn: ['three and out', 'three and outs', '3 and out', '3-and-out', 'three-and-outs', '3 and outs'] }),
    R('par', 'Play-action rate', 'pa', 'isdb', { g: 'Scheme', syn: ['play action rate', 'play action', 'play-action', 'play action usage'] }),
    F('payds', 'Yards per play-action dropback', g => g('pa') ? g('pa_yds') / g('pa') : null, { g: 'Scheme', syn: ['play action yards', 'yards on play action', 'play-action yards'] }),
    R('scrr', 'Screen rate', 'scr', 'isdb', { g: 'Scheme', syn: ['screen rate', 'screens', 'screen passes'] }),
    A('scr_yds', 'Screen yards', 'scr_yds', { g: 'Scheme', syn: ['screen yards', 'yards on screens'] }),
    R('motr', 'Pre-snap motion rate', 'mot', 'plays', { g: 'Scheme', syn: ['motion rate', 'pre-snap motion', 'motion'] }),
    R('nhr', 'No-huddle rate', 'nhud', 'plays', { g: 'Scheme', syn: ['no huddle', 'no-huddle', 'hurry up', 'up tempo'] }),
    R('blzr', 'Blitzed on (% of dropbacks)', 'blz', 'blz_db', { g: 'Scheme', al: 'Blitz rate (defense)', syn: ['blitzed', 'times blitzed', 'blitz rate faced'], asyn: ['blitz rate', 'blitz', 'blitzes', 'blitzing'] }),
    F('blzy', 'Yards per blitzed dropback', g => g('blz') ? g('blz_yds') / g('blz') : null, { g: 'Scheme', al: 'Yards allowed per blitz', syn: ['yards vs blitz', 'yards against the blitz'], asyn: ['yards allowed when blitzing', 'yards allowed per blitz'] }),
    F('box', 'Defenders in box faced (runs)', g => g('box_n') ? g('box') / g('box_n') : null, { g: 'Scheme', dec: 2, al: 'Defenders in box (defense)', syn: ['box count faced', 'stacked boxes faced'], asyn: ['defenders in the box', 'box count', 'stacked boxes', 'loaded boxes', 'men in the box'] }),
    A('drops', 'Dropped passes', 'drops', { g: 'Scheme', good: -1, syn: ['drops', 'dropped passes', 'dropped balls'] }),
    A('qbh', 'QB hits taken', 'qbh', { g: 'Passing', good: -1, al: 'QB hits (defense)', syn: ['qb hits allowed', 'qb hits taken'], asyn: ['qb hits', 'quarterback hits'] }),
    A('dtfl', 'Tackles for loss (defense)', 'dtfl', { g: 'Defense', syn: ['tackles for loss', 'tfl', 'tfls'] }),
    A('dpd', 'Passes defended (defense)', 'dpd', { g: 'Defense', syn: ['passes defended', 'pass breakups', 'pbus'] }),
    A('dff', 'Forced fumbles (defense)', 'dff', { g: 'Defense', syn: ['forced fumbles'] }),
    A('dtd', 'Defensive TDs', 'dtd', { g: 'Defense', syn: ['defensive touchdowns', 'defensive tds', 'pick sixes'] }),
    A('fgm', 'Field goals made', 'fgm', { g: 'Special teams', syn: ['field goals made', 'field goals', 'fgs'] }),
    A('fga', 'Field goal attempts', 'fga', { g: 'Special teams', syn: ['field goal attempts', 'fg attempts'] }),
    R('fgp', 'Field goal %', 'fgm', 'fga', { g: 'Special teams', syn: ['field goal percentage', 'field goal %', 'fg%'] }),
    A('punts', 'Punts', 'punts', { g: 'Special teams', syn: ['punts'] }),
    A('kryds', 'Kick return yards', 'kryds', { g: 'Special teams', syn: ['kick return yards', 'kickoff return yards'] }),
    A('pryds', 'Punt return yards', 'pryds', { g: 'Special teams', syn: ['punt return yards'] }),
  ];
  const P_ = (r, P) => r.pp || P[r.p].p;
  const nflPos = [
    { id: 'QB', label: 'quarterbacks', short: 'QB', syn: ['quarterbacks', 'quarterback', 'qbs', 'qb', 'signal callers', 'passers'], m: (r, P) => P_(r, P) === 'QB' },
    { id: 'RB', label: 'running backs', short: 'RB', syn: ['running backs', 'running back', 'rbs', 'rb', 'halfbacks', 'tailbacks', 'backs'], m: (r, P) => ['RB', 'FB'].includes(P_(r, P)) },
    { id: 'WR', label: 'wide receivers', short: 'WR', syn: ['wide receivers', 'wide receiver', 'wrs', 'wr', 'receivers', 'receiver', 'wideouts'], m: (r, P) => P_(r, P) === 'WR' },
    { id: 'TE', label: 'tight ends', short: 'TE', syn: ['tight ends', 'tight end', 'tes', 'te'], m: (r, P) => P_(r, P) === 'TE' },
    { id: 'SLOT', label: 'slot receivers', short: 'Slot WR', syn: ['slot receivers', 'slot receiver', 'slot wrs', 'slot wr', 'slot wideouts', 'nickel receivers', 'slot'], m: r => r.role === 'S' },
    { id: 'OUT', label: 'outside receivers', short: 'Outside WR', syn: ['outside receivers', 'outside receiver', 'outside wrs', 'outside wr', 'perimeter receivers', 'boundary receivers', 'outside wideouts'], m: r => r.role === 'O' },
    { id: 'WR1', label: 'WR1s', short: 'WR1', syn: ['wr1s', 'wr1', 'number one receivers', 'no 1 receivers', 'top receivers', 'alpha receivers', 'lead receivers'], m: (r, P) => P_(r, P) === 'WR' && r.dr === 1 },
    { id: 'WR2', label: 'WR2s', short: 'WR2', syn: ['wr2s', 'wr2', 'number two receivers'], m: (r, P) => P_(r, P) === 'WR' && r.dr === 2 },
    { id: 'WR3', label: 'WR3s', short: 'WR3', syn: ['wr3s', 'wr3', 'number three receivers'], m: (r, P) => P_(r, P) === 'WR' && r.dr === 3 },
    { id: 'RB1', label: 'RB1s', short: 'RB1', syn: ['rb1s', 'rb1', 'lead backs', 'bell cows', 'bellcows', 'starting running backs', 'lead running backs'], m: (r, P) => P_(r, P) === 'RB' && r.dr === 1 },
    { id: 'RB2', label: 'RB2s', short: 'RB2', syn: ['rb2s', 'rb2', 'backup running backs', 'change of pace backs'], m: (r, P) => P_(r, P) === 'RB' && r.dr === 2 },
    { id: 'TE1', label: 'TE1s', short: 'TE1', syn: ['te1s', 'te1', 'starting tight ends', 'lead tight ends'], m: (r, P) => P_(r, P) === 'TE' && r.dr === 1 },
    { id: 'FLEX', label: 'RB, WR and TE', short: 'RB/WR/TE', syn: ['flex', 'skill players', 'skill positions', 'pass catchers', 'playmakers'], m: (r, P) => ['RB', 'WR', 'TE', 'FB'].includes(P_(r, P)) },
    { id: 'K', label: 'kickers', short: 'K', syn: ['kickers', 'kicker', 'placekickers'], m: (r, P) => P_(r, P) === 'K' },
    { id: 'P', label: 'punters', short: 'P', syn: ['punters', 'punter'], m: (r, P) => P_(r, P) === 'P' },
    { id: 'DL', label: 'defensive linemen', short: 'DL', syn: ['defensive linemen', 'defensive lineman', 'd-line', 'defensive line', 'dline', 'dl', 'pass rushers', 'edge rushers', 'defensive ends', 'defensive tackles'], m: (r, P) => ['DE', 'DT', 'DL'].includes(P_(r, P)) },
    { id: 'LB', label: 'linebackers', short: 'LB', syn: ['linebackers', 'linebacker', 'lbs', 'lb', 'backers'], m: (r, P) => P_(r, P) === 'LB' },
    { id: 'CB', label: 'cornerbacks', short: 'CB', syn: ['cornerbacks', 'cornerback', 'corners', 'cbs', 'cb'], m: (r, P) => P_(r, P) === 'CB' },
    { id: 'S', label: 'safeties', short: 'S', syn: ['safeties', 'safety'], m: (r, P) => P_(r, P) === 'SAF' },
    { id: 'DB', label: 'defensive backs', short: 'DB', syn: ['defensive backs', 'dbs', 'secondary', 'db'], m: (r, P) => ['CB', 'SAF'].includes(P_(r, P)) },
    { id: 'ALL', label: 'all players', short: 'All', syn: [], m: () => true },
  ];

  const CONFIG = {
    nba: { name: 'NBA', player: nbaPlayer, team: nbaTeam, pos: nbaPos, half: 8, prior: 3, kOpp: 8, kSit: 40, kH2H: 15, sdMargin: 12.5,
      rest: [{ id: 'b2b', label: 'Back-to-back', m: r => r === 1 }, { id: 'rest1', label: '1 day rest', m: r => r === 2 }, { id: 'rest2', label: '2+ days rest', m: r => r >= 3 }],
      defaultStat: () => 'pts' },
    nfl: { name: 'NFL', player: nflPlayer, team: nflTeam, pos: nflPos, half: 4, prior: 1.5, kOpp: 3, kSit: 12, kH2H: 6, sdMargin: 13.5,
      rest: [{ id: 'short', label: 'Short week', m: r => r <= 5 }, { id: 'normal', label: 'Normal week', m: r => r >= 6 && r <= 8 }, { id: 'long', label: 'Extra rest', m: r => r >= 9 }],
      defaultStat: pos => ({ QB: 'pyds', RB: 'ryds', RB1: 'ryds', RB2: 'ryds', K: 'fgm', P: 'punts', DL: 'dsk', LB: 'tkl', CB: 'tkl', S: 'tkl', DB: 'tkl', FLEX: 'ppr' })[pos] || (pos ? 'recyds' : 'pts') },
  };

  /* ---------- data preparation ---------- */
  function rowsOf(t) { return t.r.map(r => { const o = {}; t.f.forEach((f, i) => o[f] = r[i]); return o; }); }

  function deriveNBA(r) {
    r.pra = r.pts + r.reb + r.ast; r.pr = r.pts + r.reb; r.pa = r.pts + r.ast; r.ra = r.reb + r.ast;
    r.stocks = r.stl + r.blk; r.fg2m = r.fgm - r.tpm; r.fg2a = r.fga - r.tpa;
    const tens = [r.pts, r.reb, r.ast, r.stl, r.blk].filter(x => x >= 10).length;
    r.dd = tens >= 2 ? 1 : 0; r.td = tens >= 3 ? 1 : 0;
    r.fp = r.pts + 1.25 * r.reb + 1.5 * r.ast + 2 * r.stl + 2 * r.blk - 0.5 * r.tov + 0.5 * r.tpm + 1.5 * r.dd + 3 * r.td;
  }
  function deriveNFL(r) {
    r.scrim = (r.ryds || 0) + (r.recyds || 0); r.tds = (r.rtd || 0) + (r.rectd || 0);
    r.touches = (r.car || 0) + (r.rec || 0); r.opps = (r.car || 0) + (r.tgt || 0); r.kpts = 3 * (r.fgm || 0) + (r.xpm || 0);
  }

  function prepare(D) {
    const lg = D.league, C = CONFIG[lg];
    const L = { lg, C, raw: D, asof: D.asof, season: D.season, teams: D.teams, games: D.games, players: D.players, next: D.next || [], week: D.week };
    L.games.forEach((g, i) => { g.i = i; g.dn = dnum(g.d); });
    L.asofN = dnum(D.asof);
    const tl = rowsOf(D.tl), pl = rowsOf(D.pl);
    const derive = lg === 'nba' ? deriveNBA : deriveNFL;
    pl.forEach(r => { derive(r); r.dn = L.games[r.g].dn; r.s = 0; });
    // team rows: add bench/starter points (NBA), win flag, betting fields, then mirror opponent fields as o_*
    const key = (g, t) => g * 64 + t;
    const byGT = new Map(); tl.forEach(r => byGT.set(key(r.g, r.t), r));
    if (lg === 'nba') {
      tl.forEach(r => { r.bpts = 0; r.spts = 0; r.fg2m = r.fgm - r.tpm; r.fg2a = r.fga - r.tpa; });
      pl.forEach(r => { const t = byGT.get(key(r.g, r.t)); if (t) t[r.st ? 'spts' : 'bpts'] += r.pts; });
      // each player row carries his team's (and the opponent's) totals for that game, for usage and other rate stats
      const tmin = new Map(); pl.forEach(r => { const k = key(r.g, r.t); tmin.set(k, (tmin.get(k) || 0) + (r.min || 0)); });
      pl.forEach(r => {
        const t = byGT.get(key(r.g, r.t)), o = byGT.get(key(r.g, r.o)) || {};
        if (!t) { ['tmin', 'tfga', 'tfta', 'ttov', 'tfgm', 'treb', 'toreb', 'tdreb', 'oreb_o', 'odreb', 'ooreb'].forEach(f => r[f] = 0); return; }
        r.tmin = Math.max(tmin.get(key(r.g, r.t)) || 0, 240); r.tfga = t.fga; r.tfta = t.fta; r.ttov = t.tov; r.tfgm = t.fgm;
        r.treb = t.reb; r.toreb = t.oreb; r.tdreb = t.dreb; r.oreb_o = o.reb || 0; r.odreb = o.dreb || 0; r.ooreb = o.oreb || 0;
      });
    }
    const fields = Object.keys(tl[0]).filter(f => !['g', 't', 'o', 'h', 'r'].includes(f));
    tl.forEach(r => {
      const o = byGT.get(key(r.g, r.o)); r.dn = L.games[r.g].dn;
      if (!o) return;
      if (lg === 'nfl') {
        r.w = r.pts > o.pts ? 1 : r.pts === o.pts ? 0.5 : 0;
        const cm = (r.pts - o.pts) - r.xm; r.cm = cm; r.atsw = cm > 0 ? 1 : 0; r.atsl = cm < 0 ? 1 : 0;
        const tot = r.pts + o.pts; r.ovr = tot > r.tot_line ? 1 : 0; r.und = tot < r.tot_line ? 1 : 0;
      }
    });
    const allF = Object.keys(tl[0]).filter(f => !['g', 't', 'o', 'h', 'r', 'dn'].includes(f));
    tl.forEach(r => { const o = byGT.get(key(r.g, r.o)); allF.forEach(f => r['o_' + f] = o ? o[f] : 0); });
    L.teamFields = allF; L.tl = tl; L.pl = pl;
    L.teamRows = L.teams.map(() => []); tl.forEach(r => L.teamRows[r.t].push(r));
    L.teamRows.forEach(a => a.sort((x, y) => x.g - y.g));
    L.playerRows = L.players.map(() => []); pl.forEach(r => L.playerRows[r.p].push(r));
    L.playerRows.forEach(a => a.sort((x, y) => x.g - y.g));
    if (lg === 'nba') slotStarters(L, pl);
    L.vsRows = new Map(); pl.forEach(r => { const k = key(r.g, r.o); if (!L.vsRows.has(k)) L.vsRows.set(k, []); L.vsRows.get(k).push(r); });
    L.playerFields = Object.keys(pl[0]).filter(f => !['g', 'p', 't', 'o', 'h', 'r', 'st', 'role', 'dr', 'pp', 'dn', 's', 'slot'].includes(f));
    L.pidIndex = new Map(D.pids.map((id, i) => [String(id), i]));
    L.pids = D.pids.map(String);
    L.teamIndex = new Map(L.teams.map((t, i) => [t.a.toLowerCase(), i]));
    L.stat = { player: new Map(C.player.map(s => [s.id, s])), team: new Map(C.team.map(s => [s.id, s])) };
    L.pos = new Map(C.pos.map(p => [p.id, p]));
    // each player's main position group for matchup factors
    L.players.forEach((p, i) => {
      const rows = L.playerRows[i];
      if (lg === 'nba') { const st = rows.filter(r => r.st === 1); const sl = st.length >= rows.length / 2 && st.length ? [1, 2, 3, 4, 5].map(k => st.filter(r => r.slot === k).length) : null; p.grp = sl ? ['PG1', 'SG1', 'SF1', 'PF1', 'C1'][sl.indexOf(Math.max(...sl))] : p.p5; return; }
      const last = rows.slice(-4);
      const slot = last.filter(r => r.role === 'S').length, out = last.filter(r => r.role === 'O').length;
      const pp = rows.length ? rows[rows.length - 1].pp || p.p : p.p;
      p.pp = pp;
      p.grp = pp === 'WR' ? (slot > out ? 'SLOT' : out ? 'OUT' : 'WR') : ({ DE: 'DL', DT: 'DL', SAF: 'S', FB: 'RB' })[pp] || pp;
    });
    return L;
  }

  /* ---------- starting slots (NBA) ----------
     ESPN marks who started but not which spot. Each game, a team's starters are ordered on a 1-5 scale:
     their listed position (PG 1 ... C 5), nudged by height (taller moves toward 5) and assist rate
     (more playmaking moves toward 1); sorted, they fill PG, SG, SF, PF, C. So every team has exactly
     one starting point guard, shooting guard and so on in every game. */
  function slotStarters(L, pl) {
    const base = { PG: 1, SG: 2, SF: 3, PF: 4, C: 5 };
    const agg = new Map();
    pl.forEach(r => { const a = agg.get(r.p) || { m: 0, a: 0 }; a.m += r.min || 0; a.a += r.ast || 0; agg.set(r.p, a); });
    const ast36 = p => { const a = agg.get(p); return a && a.m > 0 ? a.a / a.m * 36 : 0; };
    const qualified = L.players.map((p, i) => i).filter(i => (agg.get(i) || { m: 0 }).m >= 100);
    const stat = f => { const v = qualified.map(f).filter(x => x > 0); const mu = v.reduce((s, x) => s + x, 0) / v.length; const sd = Math.sqrt(v.reduce((s, x) => s + (x - mu) ** 2, 0) / v.length) || 1; return x => (x - mu) / sd; };
    const zA = stat(ast36), zH = stat(i => L.players[i].ht || 0);
    const score = i => { const p = L.players[i]; return (base[p.p5] || 3) + (p.ht ? 0.35 * zH(p.ht) : 0) - 0.35 * zA(ast36(i)); };
    const sc = new Map();
    const groups = new Map();
    pl.forEach(r => { r.slot = 0; if (r.st !== 1) return; const k = r.g * 64 + r.t; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
    groups.forEach(rs => {
      rs.forEach(r => { if (!sc.has(r.p)) sc.set(r.p, score(r.p)); });
      rs.sort((x, y) => sc.get(x.p) - sc.get(y.p)).forEach((r, i) => r.slot = Math.min(i + 1, 5));
    });
  }

  /* ---------- splits ---------- */
  // split: {win:'season'|'month'|'l10'|'l5'|'lN', venue:'all'|'home'|'away', rest:'any'|<rest id>}
  function applySplit(L, rows, sp) {
    let r = rows;
    if (sp.venue === 'home') r = r.filter(x => x.h === 1);
    else if (sp.venue === 'away') r = r.filter(x => x.h === 0);
    if (sp.rest && sp.rest !== 'any') { const c = L.C.rest.find(z => z.id === sp.rest); if (c) r = r.filter(x => c.m(x.r)); }
    if (sp.opp != null) r = r.filter(x => x.o === sp.opp);
    const w = sp.win || 'season';
    if (w === 'month') r = r.filter(x => x.dn > L.asofN - 30);
    else if (/^l\d+$/.test(w)) r = r.slice(-(+w.slice(1)));
    return r;
  }
  function sumRows(rows, fields) {
    const S = {}; fields.forEach(f => S[f] = 0);
    rows.forEach(r => fields.forEach(f => { S[f] += r[f] || 0; }));
    return S;
  }
  const getter = (S, pre) => f => S[pre + f] || 0;

  function statValue(stat, S, n, mode, pre = '') {
    if (!n) return null;
    const other = pre ? '' : 'o_';
    let v = stat.v(getter(S, pre), n, mode, getter(S, other));
    if (v != null && stat.rate && mode !== 'tot') v *= 100;
    return v == null || !isFinite(v) ? null : v;
  }

  /* ---------- rankings ---------- */
  // Q: {league, subject:'teams'|'players', ctx:'own'|'allowed'|'pos', pos, stat, order, limit, split, team, mode, minG}
  function rank(L, Q) {
    const sp = Q.split;
    let out = [];
    let stat;
    if (Q.subject === 'teams') {
      if (Q.ctx === 'pos') {
        stat = L.stat.player.get(Q.stat);
        const pos = L.pos.get(Q.pos) || L.pos.get('ALL');
        L.teams.forEach((t, ti) => {
          const games = applySplit(L, L.teamRows[ti], sp);
          const matched = [];
          games.forEach(gr => (L.vsRows.get(gr.g * 64 + ti) || []).forEach(r => { if (pos.m(r, L.players)) matched.push(r); }));
          const S = sumRows(matched, L.playerFields);
          out.push({ kind: 'team', id: ti, name: t.n, short: t.a, n: games.length, S, v: statValue(stat, S, games.length, Q.mode === 'tot' ? 'tot' : 'pg') });
        });
      } else {
        stat = L.stat.team.get(Q.stat);
        const pre = Q.ctx === 'allowed' ? 'o_' : '';
        const fields = L.teamFields.flatMap(f => [f, 'o_' + f]);
        L.teams.forEach((t, ti) => {
          const games = applySplit(L, L.teamRows[ti], sp);
          const S = sumRows(games, fields);
          out.push({ kind: 'team', id: ti, name: t.n, short: t.a, n: games.length, S, pre, v: statValue(stat, S, games.length, Q.mode === 'tot' ? 'tot' : 'pg', pre) });
        });
      }
    } else {
      stat = L.stat.player.get(Q.stat);
      const pos = Q.pos && Q.pos !== 'ALL' ? L.pos.get(Q.pos) : null;
      let maxN = 0;
      const tmp = [];
      L.players.forEach((p, pi) => {
        if (Q.team != null && p.t !== Q.team) return;
        let rows = L.playerRows[pi];
        if (pos) rows = rows.filter(r => pos.m(r, L.players));
        if (!rows.length) return;
        rows = applySplit(L, rows, sp);
        if (!rows.length) return;
        const S = sumRows(rows, L.playerFields);
        maxN = Math.max(maxN, rows.length);
        tmp.push({ kind: 'player', id: pi, name: p.n, short: L.teams[p.t].a, team: p.t, n: rows.length, S, v: statValue(stat, S, rows.length, Q.mode || 'pg') });
      });
      const minG = Q.minG != null ? Q.minG : Math.max(1, Math.ceil(maxN * (L.lg === 'nba' ? 0.5 : 0.5)));
      out = tmp.filter(x => x.n >= minG && (!stat.q || x.S[stat.q[0]] / x.n >= stat.q[1]) &&
        (L.lg !== 'nba' || Q.mode === 'tot' || x.S.min / x.n >= (Q.stat === 'min' ? 0 : 10) || Q.team != null));
      out.minG = minG;
    }
    const valid = out.filter(x => x.v != null);
    const avg = valid.length ? valid.reduce((a, x) => a + x.v, 0) / valid.length : null;
    const sd = valid.length > 1 ? Math.sqrt(valid.reduce((a, x) => a + (x.v - avg) ** 2, 0) / (valid.length - 1)) : 0;
    const dir = Q.order === 'asc' ? 1 : -1;
    valid.sort((a, b) => dir * (a.v - b.v) || b.n - a.n);
    let prev = null, rk = 0;
    valid.forEach((x, i) => { if (prev === null || Math.abs(x.v - prev) > 1e-9) rk = i + 1; x.rank = rk; prev = x.v; });
    return { rows: valid, avg, sd, stat, minG: out.minG, total: valid.length };
  }

  /* ---------- formatting ---------- */
  function fmt(stat, v, mode) {
    if (v == null) return '–';
    const pct = stat.pct || (stat.rate && mode !== 'tot');
    const dec = mode === 'tot' && stat.kind === 'avg' ? 0 : (stat.dec ?? 1);
    return v.toFixed(dec) + (pct ? '%' : '');
  }

  /* ---------- natural language parsing ---------- */
  const WIN_PAT = [[/\b(?:last|past|previous|l)\s*(\d{1,2})(?:\s*games?)?\b/, m => 'l' + m[1]],
    [/\b(?:last|past|previous)\s+(month|30 days|four weeks|4 weeks)\b/, () => 'month'],
    [/\b(?:this|the|full|whole)\s+season\b|\bseason long\b|\bso far\b/, () => 'season']];
  const ALLOW = /\b(allow|allows|allowed|allowing|give up|gives up|giving up|given up|surrender|surrenders|concede|concedes|against|vs\.?|versus|defend|defense against|defenses against|opponents?|opposing|to)\b/;
  const norm = s => ' ' + s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9%+\/\-. ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  function findPhrase(q, list) {
    // longest phrase match on word boundaries; returns {item, phrase}
    let best = null;
    list.forEach(([phrase, item]) => {
      const p = ' ' + phrase + ' ';
      if (q.includes(p) && (!best || phrase.length > best.phrase.length)) best = { phrase, item };
    });
    return best;
  }
  const cut = (q, phrase) => q.replace(' ' + phrase + ' ', ' ').replace(/\s+/g, ' ');

  function teamNames(L) {
    const list = [];
    L.teams.forEach((t, i) => {
      list.push([t.n.toLowerCase(), i]);
      if (t.nick) list.push([t.nick.toLowerCase(), i]);
      if (t.loc && !['los angeles', 'new york'].includes(t.loc.toLowerCase())) list.push([t.loc.toLowerCase(), i]);
      if (L.lg === 'nfl') { const city = t.n.toLowerCase().replace(' ' + (t.nick || '').toLowerCase(), ''); if (!['los angeles', 'new york'].includes(city)) list.push([city, i]); }
    });
    return list;
  }
  const STOP_ABBR = new Set(['no', 'was', 'den', 'min', 'pit', 'car', 'ne', 'mia', 'det', 'ind', 'ten', 'la', 'sf', 'sea', 'gb', 'tb', 'kc', 'lv', 'phi', 'chi', 'atl', 'bal', 'buf', 'cin', 'cle', 'dal', 'hou', 'jax', 'lac', 'lar', 'nyg', 'nyj', 'ari', 'okc', 'sa', 'gs', 'ny', 'por', 'sac', 'mil', 'mem', 'orl', 'tor', 'uta', 'utah', 'wsh', 'phx', 'bkn', 'bos', 'cha', 'lal', 'nop']);

  const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'.]/g, '');
  function findPlayer(L, raw) {
    const qq = norm(plain(raw));
    const full = L._full || (L._full = L.players.map((p, i) => [plain(p.n), i]));
    const f = findPhrase(qq, full);
    if (f) return f.item;
    if (!L._last) {
      L._last = new Map();
      L.players.forEach((p, i) => { const parts = plain(p.n).split(' ').filter(w => !/^(jr|sr|ii|iii|iv|v)$/.test(w)); const ln = parts[parts.length - 1]; if (ln && ln.length >= 4) L._last.set(ln, L._last.has(ln) ? -1 : i); });
      L._vocab = new Set(); L.C.player.concat(L.C.team).forEach(s => (s.syn || []).concat(s.asyn || []).forEach(x => x.split(' ').forEach(w => L._vocab.add(w))));
      L.C.pos.forEach(p => p.syn.forEach(x => x.split(' ').forEach(w => L._vocab.add(w))));
      teamNames(L).forEach(([n]) => n.split(' ').forEach(w => L._vocab.add(w)));
      ['most', 'least', 'fewest', 'home', 'away', 'road', 'last', 'games', 'game', 'teams', 'team', 'allow', 'allowed', 'which', 'what', 'with', 'show', 'best', 'worst', 'over', 'under', 'against', 'versus', 'month', 'season', 'average', 'averages'].forEach(w => L._vocab.add(w));
    }
    for (const w of qq.trim().split(' ')) { const hit = L._last.get(w); if (hit != null && hit >= 0 && !L._vocab.has(w)) return hit; }
    return null;
  }
  function findTeam(L, q, raw) {
    const nm = findPhrase(q, teamNames(L));
    if (nm) return { id: nm.item, phrase: nm.phrase };
    const ab = q.match(new RegExp('\\b(' + L.teams.map(t => t.a.toLowerCase()).join('|') + ')\\b'));
    if (ab && (!STOP_ABBR.has(ab[1]) || raw.includes(ab[1].toUpperCase()))) return { id: L.teamIndex.get(ab[1]), phrase: ab[1] };
    return null;
  }

  function parse(Ls, text, curLg) {
    const raw = text.trim();
    let q = norm(raw);
    const Q = { split: { win: 'season', venue: 'all', rest: 'any' }, order: 'desc', limit: 10, mode: 'pg' };
    // league
    let lg = /\b(nba|basketball)\b/.test(q) ? 'nba' : /\b(nfl|football)\b/.test(q) ? 'nfl' : null;
    q = q.replace(/\b(nba|nfl|basketball|football)\b/g, ' ');
    // limit
    let m = q.match(/\b(top|bottom|first|best|worst)\s+(\d{1,2})\b(?!\s*-?\s*(?:point|pointer|pt|yard|day|plus|\+))/) || q.match(/\b(\d{1,2})\s+(teams|players|guys|defenses|offenses)\b/);
    if (m) { Q.limit = +(m[2] && /^\d+$/.test(m[2]) ? m[2] : m[1]); if (m[1] === 'bottom') Q.order = 'asc'; q = q.replace(m[0], m[0].replace(/\d+/, ' ')); }
    if (/\b(all|every|full list|everyone|all 30|all 32)\b/.test(q)) Q.limit = 0;
    // window
    for (const [re, fn] of WIN_PAT) { const mm = q.match(re); if (mm) { Q.split.win = fn(mm); q = q.replace(mm[0], ' '); break; } }
    // venue / rest
    if (/\b(at home|home games?|home|in their building)\b/.test(q)) { Q.split.venue = 'home'; q = q.replace(/\b(at home|home games?|home)\b/, ' '); }
    else if (/\b(away|on the road|road games?|road|away games?)\b/.test(q)) { Q.split.venue = 'away'; q = q.replace(/\b(on the road|road games?|away games?|away|road)\b/, ' '); }
    const restMap = [[/\b(back to backs?|back-to-backs?|b2bs?|second night)\b/, 'b2b', 'nba'], [/\b(short weeks?|thursday night|thursday games?|tnf)\b/, 'short', 'nfl'],
      [/\b(off a bye|after (?:a|the) bye|extra rest|long rest|mini bye)\b/, 'long', 'nfl'], [/\b(one day of rest|1 day rest|one day rest)\b/, 'rest1', 'nba'], [/\b(2\+? days? rest|two days rest|well rested|rested)\b/, 'rest2', 'nba']];
    for (const [re, id, l] of restMap) if (re.test(q)) { Q.split.rest = id; lg = lg || l; q = q.replace(re, ' '); break; }
    // league inference from vocabulary
    const nflWords = /\b(yards?|touchdowns?|tds?|receivers?|wrs?|tight ends?|running backs?|quarterbacks?|qbs?|slot|sacks?|interceptions?|rushing|passing|receiving|carries|targets|kickers?|field goals?|linebackers?|cornerbacks?|safeties|ppr|red zone|third downs?|blitz|punts?|snaps?|ats|spread|week)\b/;
    const nbaWords = /\b(rebounds?|assists?|threes|3s|3-pointers?|three pointers?|point guards?|shooting guards?|small forwards?|power forwards?|centers?|guards|forwards|blocks|steals|free throws?|3 point|three point|3pt|3-point|paint|double doubles?|triple doubles?|pra|minutes|bench points|fast break|pace)\b/;
    if (!lg) {
      // a team or player named in only one league decides it
      const hits = Object.values(Ls).filter(X => findTeam(X, q, raw) || findPlayer(X, raw) != null).map(X => X.lg);
      if (hits.length === 1) lg = hits[0];
      else if (!['nba', 'nfl'].every(k => Ls[k])) { const miss = ['nba', 'nfl'].find(k => !Ls[k]); if (!hits.length && !nflWords.test(q) && !nbaWords.test(q)) return { needLeague: miss, maybe: 1 }; }
    }
    if (!lg) lg = nflWords.test(q) && !nbaWords.test(q) ? 'nfl' : nbaWords.test(q) && !nflWords.test(q) ? 'nba' : curLg;
    if (!Ls[lg]) return { needLeague: lg };
    const L = Ls[lg];
    Q.league = lg;

    // direction
    const asc = /\b(least|fewest|lowest|worst|bottom|less|smallest|stingiest|toughest|hardest|best defenses?|best at stopping|limit|limits|lowest)\b/.test(q);
    const desc = /\b(most|highest|top|best|leading|leaders?|lead|many|biggest|largest|softest|easiest|weakest|worst defenses?|more|leaky)\b/.test(q);
    const allowWord = ALLOW.test(q) || /\b(defenses?|defensive|softest|toughest|weakest|stingiest)\b/.test(q);
    if (asc && !(/\b(most|highest)\b/.test(q))) Q.order = 'asc';
    if (!asc && desc) Q.order = 'desc';
    if (allowWord && /\b(best|toughest|stingiest|hardest)\b/.test(q) && !/\b(most|highest)\b/.test(q)) Q.order = 'asc';
    if (allowWord && /\b(worst|softest|weakest|easiest)\b/.test(q) && !/\b(least|fewest|lowest)\b/.test(q)) Q.order = 'desc';
    if (Q.order === 'asc' && m && m[1] === 'top' && !asc) Q.order = 'desc';

    // positions (removed before stat matching so "point guards" never reads as "points")
    const posList = []; L.C.pos.forEach(p => p.syn.forEach(s => posList.push([s, p.id])));
    const pf = findPhrase(q, posList);
    if (pf) { Q.pos = pf.item; q = cut(q, pf.phrase); }

    // players and teams named
    const th = findTeam(L, q, raw);
    let teamHit = null; if (th) { teamHit = th.id; q = cut(q, th.phrase); }
    const playerHit = findPlayer(L, raw);

    // stat
    const subjPlayers = /\b(players?|who|guys|leaders?|leads?|scorers?|rebounders?|passers?|rushers?|catchers?|individual)\b/.test(q);
    const subjTeams = /\b(teams?|defenses?|offenses?|squads?|units?|franchises?|clubs?)\b/.test(q);
    let subject = subjTeams && !subjPlayers ? 'teams' : subjPlayers && !subjTeams ? 'players' : (allowWord ? 'teams' : (Q.pos ? 'players' : (teamHit != null && !playerHit ? 'teams' : 'players')));
    if (Q.pos && allowWord) subject = 'teams';
    Q.subject = subject;
    let ctx = subject === 'teams' ? (Q.pos ? 'pos' : (allowWord ? 'allowed' : 'own')) : null;

    // generic words resolved by position
    const generic = {
      yards: { QB: 'pyds', RB: 'ryds', RB1: 'ryds', RB2: 'ryds', K: 'fgm', _: 'recyds', team: 'yds' },
      touchdowns: { QB: 'ptd', RB: 'tds', RB1: 'tds', RB2: 'tds', _: 'rectd', team: 'pts', ALL: 'tds', FLEX: 'tds' },
      interceptions: { QB: 'int', _: 'dint', team: 'int' },
      sacks: { QB: 'sk', _: 'dsk', team: 'sk' },
      attempts: { QB: 'att', RB: 'car', K: 'fga', _: 'tgt', team: 'att' },
      'first downs': { QB: 'pfd', RB: 'rfd', _: 'recfd', team: 'fd' },
      'big plays': { RB: 'r10', _: 'rec20', team: 'exp' },
      epa: { QB: 'pepa', RB: 'repa', team: 'epa' },
    };
    const genSyn = { yards: ['yards', 'yds', 'yardage', 'yards per game'], touchdowns: ['touchdowns', 'tds', 'td', 'scores'], interceptions: ['interceptions', 'picks', 'ints'],
      sacks: ['sacks'], attempts: ['attempts'], 'first downs': ['first downs'], 'big plays': ['big plays', 'explosive plays'], epa: ['epa'] };
    let statId = null;
    const pool = subject === 'teams' && ctx !== 'pos' ? L.C.team : L.C.player.filter(s => !(ctx === 'pos' && s.nov));
    const synList = [];
    pool.forEach(s => { (s.syn || []).forEach(x => synList.push([x, [s.id, null]])); (s.asyn || []).forEach(x => synList.push([x, [s.id, 'allowed']])); });
    const qs = q.replace(/ (allow|allows|allowed|allowing|give up|gives up|giving up|given up|surrender|surrenders|concede|concedes|per game|a game|on average|average|averages|averaged) /g, ' ').replace(/ (allow|allows|allowed|allowing|per game|a game) /g, ' ');
    const sm0 = findPhrase(q, synList), sm1 = findPhrase(qs, synList);
    const sm = sm1 && (!sm0 || sm1.phrase.length > sm0.phrase.length) ? sm1 : sm0;
    const gm = lg === 'nfl' ? findPhrase(q, Object.entries(genSyn).flatMap(([k, v]) => v.map(x => [x, k]))) : null;
    if (sm && !(gm && gm.phrase.length > sm.phrase.length)) {
      statId = sm.item[0];
      if (sm.item[1] === 'allowed' && subject === 'teams' && ctx === 'own') ctx = 'allowed';
      if (!sm.item[1] && subject === 'teams' && ctx === 'allowed' && /\b(sacks|interceptions|turnovers|takeaways)\b/.test(sm.phrase) && !/\b(allowed|given up|gives up|allow|thrown|taken)\b/.test(q)) ctx = 'allowed';
    } else if (gm) {
      const g = generic[gm.item];
      statId = subject === 'teams' && ctx !== 'pos' ? g.team : (g[Q.pos] || g[(L.lg === 'nfl' && Q.pos && Q.pos.startsWith('WR')) ? 'WR' : ''] || g._ || g.team);
      if (gm.item === 'sacks' && subject === 'teams' && ctx === 'own' && !/\b(allowed|taken|given up)\b/.test(q)) ctx = 'allowed';
      if (gm.item === 'interceptions' && subject === 'teams' && ctx === 'own' && !/\b(thrown)\b/.test(q)) ctx = 'allowed';
    }
    if (!statId) statId = L.C.defaultStat(Q.pos);
    if (subject === 'teams' && ctx !== 'pos' && !L.stat.team.has(statId)) { ctx = 'own'; if (!L.stat.team.has(statId)) statId = 'pts'; }
    if ((subject === 'players' || ctx === 'pos') && !L.stat.player.has(statId)) statId = L.C.defaultStat(Q.pos);
    if ((subject === 'players' || ctx === 'pos') && !L.stat.player.has(statId)) statId = lg === 'nfl' ? 'ppr' : 'pts';
    const tstat = L.stat.team.get(statId);
    if (subject === 'teams' && ctx === 'allowed' && tstat && tstat.own) ctx = 'own';
    if (/\bper 36\b/.test(q) && lg === 'nba' && subject === 'players') Q.mode = 'p36';
    if (/\b(total|totals|season total|cumulative)\b/.test(q) && !/\btotal (yards|points|tackles|touchdowns|tds)\b/.test(q)) Q.mode = 'tot';
    if (subject === 'players' && teamHit != null) Q.team = teamHit;
    if (subject === 'teams' && teamHit != null) Q.focus = teamHit;
    Q.ctx = ctx; Q.stat = statId;
    if (ctx === 'pos' && !Q.pos) Q.pos = 'ALL';
    // pure entity lookups
    const hasStatWord = !!(sm || gm);
    if (playerHit != null && !(subjPlayers && hasStatWord && /\b(most|least|fewest|top|highest|lowest)\b/.test(q))) return { goto: 'player', league: lg, id: playerHit, split: Q.split, Q };
    if (teamHit != null && !hasStatWord && !Q.pos) return { goto: 'team', league: lg, id: teamHit, split: Q.split, Q };
    return { Q };
  }

  /* ---------- descriptions ---------- */
  function splitText(L, sp) {
    const w = sp.win === 'season' ? 'this season' : sp.win === 'month' ? 'over the last month' : 'over the last ' + sp.win.slice(1) + ' games';
    const v = sp.venue === 'home' ? 'at home' : sp.venue === 'away' ? 'on the road' : '';
    const rc = L.C.rest.find(z => z.id === sp.rest);
    const r = rc ? 'on ' + rc.label.toLowerCase() + (L.lg === 'nba' && rc.id === 'b2b' ? 's' : 's') : '';
    return [v, r, w].filter(Boolean).join(', ');
  }
  function statLabel(L, Q) {
    if (Q.subject === 'teams' && Q.ctx !== 'pos') {
      const s = L.stat.team.get(Q.stat);
      return Q.ctx === 'allowed' ? (s.al || s.label + ' allowed') : s.label;
    }
    return L.stat.player.get(Q.stat).label;
  }

  /* ---------- projections ---------- */
  // Combine the player's own rows: career history (other seasons) + this season.
  function career(L, H, pi) {
    const cur = L.playerRows[pi].map(r => Object.assign({}, r, { d: r.dn, s: 0 }));
    const hist = H ? (H.byP.get(pi) || []) : [];
    return hist.concat(cur);
  }
  function seasonMeans(rows, f) {
    const m = new Map();
    rows.forEach(r => { const k = r.s; const e = m.get(k) || [0, 0]; e[0] += r[f] || 0; e[1]++; m.set(k, e); });
    const out = new Map(); m.forEach((e, k) => out.set(k, e[1] >= 3 ? e[0] / e[1] : null)); return out;
  }
  // ratio of observed to the player's own season average, for rows matching a situation
  function relRatio(rows, f, means, pred) {
    let num = 0, den = 0, n = 0;
    rows.forEach(r => { const mu = means.get(r.s); if (mu == null || mu <= 0 || !pred(r)) return; num += r[f] || 0; den += mu; n++; });
    return { ratio: den > 0 ? num / den : 1, n };
  }
  const shrink = (ratio, n, k, prior = 1) => (n * ratio + k * prior) / (n + k);

  function allowedFactor(L, opp, grp, f) {
    const key = opp + '|' + grp + '|' + f;
    L._af = L._af || new Map();
    if (L._af.has(key)) return L._af.get(key);
    const res = allowedFactorRaw(L, opp, grp, f); L._af.set(key, res); return res;
  }
  function allowedFactorRaw(L, opp, grp, f) {
    const pos = L.pos.get(grp) || L.pos.get('ALL');
    let tot = 0, games = 0, oppTot = 0, oppN = 0;
    L.teams.forEach((t, ti) => {
      L.teamRows[ti].forEach(gr => {
        let s = 0; (L.vsRows.get(gr.g * 64 + ti) || []).forEach(r => { if (pos.m(r, L.players)) s += r[f] || 0; });
        tot += s; games++;
        if (ti === opp) { oppTot += s; oppN++; }
      });
    });
    const lgAvg = games ? tot / games : 0, oppAvg = oppN ? oppTot / oppN : 0;
    return { lgAvg, oppAvg, n: oppN, raw: lgAvg > 0 ? oppAvg / lgAvg : 1 };
  }
  const restCat = (L, r) => (L.C.rest.find(z => z.m(r)) || {}).id;

  // Normal and negative-binomial helpers for line probabilities
  function erf(x) { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; }
  const Phi = z => 0.5 * (1 + erf(z / Math.SQRT2));
  function lgamma(x) { const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]; let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let s = 1.000000000190015; for (const k of c) s += k / ++y; return -t + Math.log(2.5066282746310005 * s / x); }
  function dist(mu, sd, discrete) {
    mu = Math.max(mu, 0.001); const v = Math.max(sd * sd, 1e-6);
    if (discrete && mu < 15) {
      const useNB = v > mu * 1.05;
      const r = useNB ? mu * mu / (v - mu) : null, p = useNB ? r / (r + mu) : null;
      const pmf = k => useNB ? Math.exp(lgamma(k + r) - lgamma(k + 1) - lgamma(r) + r * Math.log(p) + k * Math.log(1 - p)) : Math.exp(-mu + k * Math.log(mu) - lgamma(k + 1));
      const cdfArr = []; let c = 0; for (let k = 0; k < 200; k++) { c += pmf(k); cdfArr.push(Math.min(c, 1)); if (c > 0.99999) break; }
      const cdf = x => x < 0 ? 0 : cdfArr[Math.min(Math.floor(x), cdfArr.length - 1)];
      const q = pr => { const i = cdfArr.findIndex(c => c >= pr); return i < 0 ? cdfArr.length - 1 : i; };
      return { over: line => 1 - cdf(line), under: line => cdf(Math.ceil(line) - 1), q };
    }
    const s = Math.sqrt(v);
    return { over: line => 1 - Phi((line - mu) / s), under: line => Phi((line - mu) / s), q: pr => { let lo = mu - 6 * s, hi = mu + 6 * s; for (let i = 0; i < 60; i++) { const md = (lo + hi) / 2; Phi((md - mu) / s) < pr ? lo = md : hi = md; } return Math.max(0, (lo + hi) / 2); } };
  }
  const DISCRETE = new Set(['pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'tpm', 'tpa', 'fgm', 'fga', 'ftm', 'fta', 'oreb', 'dreb', 'pf', 'pra', 'pr', 'pa', 'ra', 'stocks', 'fg2m', 'fg2a',
    'cmp', 'att', 'ptd', 'int', 'sk', 'car', 'rtd', 'tgt', 'rec', 'rectd', 'tds', 'tkl', 'solo', 'qbh', 'dint', 'pd', 'ff', 'fgm', 'fga', 'xpm', 'punts', 'touches', 'kpts', 'rzt', 'rzc', 'r10', 'rec20']);

  function project(L, H, pi, game, statIds, opt = {}) {
    const p = L.players[pi];
    const C = L.C;
    const rowsCur = L.playerRows[pi];
    if (!rowsCur.length) return null;
    const home = game.h === p.t ? 1 : 0;
    const opp = home ? game.a : game.h;
    const rest = home ? game.hr : game.ar;
    const rc = restCat(L, rest);
    const all = career(L, H, pi);
    const prevSeason = H ? H.lastSeason : null;
    const out = [];
    statIds.forEach(f => {
      const xs = rowsCur.map(r => r[f] || 0);
      const n = xs.length;
      // 1. recent-form baseline: exponentially weighted, recent games count most
      let sw = 0, sx = 0;
      xs.forEach((x, i) => { const w = Math.pow(0.5, (n - 1 - i) / C.half); sw += w; sx += w * x; });
      const prior = prevSeason != null ? (() => { const pr = all.filter(r => r.s === prevSeason); return pr.length >= (L.lg === 'nba' ? 10 : 4) ? pr.reduce((a, r) => a + (r[f] || 0), 0) / pr.length : null; })() : null;
      const seasonAvg = xs.reduce((a, x) => a + x, 0) / n;
      const wavg = sx / sw;
      const base = prior != null ? (sx + C.prior * prior) / (sw + C.prior) : wavg;
      // 2. opponent: what this defense allows to the player's position, vs the league
      const af = allowedFactor(L, opp, p.grp, f);
      const fOpp = Math.min(1.4, Math.max(0.7, shrink(af.raw, af.n, C.kOpp)));
      // 3-5. situational: the player's own history at this venue / on this rest / vs this opponent
      const means = seasonMeans(all, f);
      const pri = (H && H.priors[f]) || {};
      const ven = relRatio(all, f, means, r => r.h === home);
      const fVen = shrink(ven.ratio, ven.n, C.kSit, pri[home ? 'home' : 'away'] || 1);
      const rs = rc ? relRatio(all, f, means, r => restCat(L, r.r) === rc) : { ratio: 1, n: 0 };
      const fRest = rc ? shrink(rs.ratio, rs.n, C.kSit, pri[rc] || 1) : 1;
      const h2 = relRatio(all, f, means, r => r.o === opp);
      const fH2H = shrink(h2.ratio, h2.n, C.kH2H);
      const steps = [];
      let cur = base;
      const fMates = opt.adj && opt.adj[f] ? opt.adj[f].f : 1;
      const cal = opt.cal && opt.cal[f];
      const fCal = cal ? cal.b : 1;
      [['opp', fOpp], ['venue', fVen], ['rest', fRest], ['h2h', fH2H], ['mates', fMates], ['cal', fCal]].forEach(([k, fac]) => { if (fac === 1 && (k === 'mates' || k === 'cal')) return; const nx = cur * fac; steps.push({ k, f: fac, d: nx - cur }); cur = nx; });
      const proj = cur;
      // spread of outcomes: this season's game-to-game variation (blended with last season), scaled to the projection
      const varCur = n > 1 ? xs.reduce((a, x) => a + (x - seasonAvg) ** 2, 0) / (n - 1) : 0;
      const pr = prevSeason != null ? all.filter(r => r.s === prevSeason).map(r => r[f] || 0) : [];
      const prMu = pr.length ? pr.reduce((a, x) => a + x, 0) / pr.length : 0;
      const varPr = pr.length > 1 ? pr.reduce((a, x) => a + (x - prMu) ** 2, 0) / (pr.length - 1) : varCur;
      const blend = (n * varCur + 10 * varPr) / (n + 10);
      const cv = Math.sqrt(blend) / Math.max(n > 1 ? seasonAvg : prMu || seasonAvg, 0.5);
      const sd = Math.max(proj * cv, Math.sqrt(Math.max(proj, 0.05)) * 0.6) * (cal ? cal.k : 1);
      const D = dist(proj, sd, DISCRETE.has(f));
      const prevXs = prevSeason != null ? all.filter(r => r.s === prevSeason).map(r => r[f] || 0) : [];
      out.push({ f, xs, prevXs, rcOn: !!rc, proj, base, wavg, seasonAvg, prior, last5: xs.slice(-5).reduce((a, x) => a + x, 0) / Math.min(5, n), n, steps, sd, D,
        disc: DISCRETE.has(f), lo: D.q(0.1), hi: D.q(0.9), opp: af, adj: opt.adj && opt.adj[f], ven, rs, h2, fOpp, fVen, fRest, fH2H, priSit: { ven: pri[home ? 'home' : 'away'], rest: rc ? pri[rc] : null } });
    });
    return { pi, opp, home, rest, rc, game, stats: out };
  }

  // "Games like this": the player's averages in matching situations
  function situations(L, H, pi, game, fields) {
    const p = L.players[pi];
    const home = game.h === p.t ? 1 : 0, opp = home ? game.a : game.h, rest = home ? game.hr : game.ar, rc = restCat(L, rest);
    const all = career(L, H, pi);
    const groups = [
      { id: 'all', label: 'Career (all games)', m: () => true },
      { id: 'season', label: 'This season', m: r => r.s === 0 },
      { id: 'venue', label: home ? 'At home' : 'On the road', m: r => r.h === home },
      rc ? { id: 'rest', label: (L.C.rest.find(z => z.id === rc) || {}).label, m: r => restCat(L, r.r) === rc } : null,
      { id: 'opp', label: 'Vs ' + L.teams[opp].nick, m: r => r.o === opp },
      { id: 'oppven', label: 'Vs ' + L.teams[opp].nick + (home ? ' at home' : ' on the road'), m: r => r.o === opp && r.h === home },
      rc ? { id: 'exact', label: 'Exact match: vs ' + L.teams[opp].nick + ', ' + (home ? 'home' : 'road') + ', ' + (L.C.rest.find(z => z.id === rc) || {}).label.toLowerCase(), m: r => r.o === opp && r.h === home && restCat(L, r.r) === rc } : null,
    ].filter(Boolean);
    return { groups: groups.map(g => { const rows = all.filter(g.m); const avg = {}; fields.forEach(f => avg[f] = rows.length ? rows.reduce((a, r) => a + (r[f] || 0), 0) / rows.length : null); return { ...g, n: rows.length, avg, rows }; }), opp, home, rc };
  }

  // team score projection
  function teamProjection(L, H, game, opt = {}) {
    const tp = (H && H.teamPriors && H.teamPriors.pts) || {};
    const w = (rows, f) => { let sw = 0, s = 0; const n = rows.length; rows.forEach((r, i) => { const x = Math.pow(0.5, (n - 1 - i) / (L.C.half * 1.5)); sw += x; s += x * f(r); }); return sw ? s / sw : 0; };
    const lgPts = L.tl.reduce((a, r) => a + r.pts, 0) / L.tl.length;
    const side = (t, o, isHome, rest) => {
      const R = (opt.rows && opt.rows[t]) || L.teamRows[t], O = (opt.rows && opt.rows[o]) || L.teamRows[o], k = L.lg === 'nba' ? 5 : 3;
      const sh = (v, n) => (n * v + k * lgPts) / (n + k);
      let pts, detail = {};
      if (L.lg === 'nba') {
        const lgPoss = L.tl.reduce((a, r) => a + r.poss, 0) / L.tl.length, lgRtg = lgPts / lgPoss * 100;
        const paceT = (R.length * w(R, r => r.poss) + 5 * lgPoss) / (R.length + 5), paceO = (O.length * w(O, r => r.poss) + 5 * lgPoss) / (O.length + 5);
        const ort = (R.length * w(R, r => r.pts / r.poss * 100) + 5 * lgRtg) / (R.length + 5), drt = (O.length * w(O, r => r.o_pts / r.o_poss * 100) + 5 * lgRtg) / (O.length + 5);
        const poss = paceT * paceO / lgPoss;
        pts = poss * (ort * drt / lgRtg) / 100;
        detail = { poss, ort, drt, lgRtg };
      } else {
        const off = sh(w(R, r => r.pts), R.length), def = sh(w(O, r => r.o_pts), O.length);
        pts = off * def / lgPts; detail = { off, def, lgPts };
      }
      const fv = tp[isHome ? 'home' : 'away'] || 1, rc = restCat(L, rest), fr = rc ? (tp[rc] || 1) : 1;
      return { pts: pts * fv * fr, base: pts, fv, fr, rc, detail };
    };
    const H_ = side(game.h, game.a, true, game.hr), A_ = side(game.a, game.h, false, game.ar);
    const margin = H_.pts - A_.pts;
    const sdM = opt.sdMargin || L.C.sdMargin, hb = opt.homeBias || 0;
    return { home: H_, away: A_, margin: margin + hb, total: H_.pts + A_.pts + (opt.totBias || 0), pHome: Phi((margin + hb) / sdM), sdM };
  }

  // project a team stat for a matchup: offense's average x defense's allowed / league average
  function teamStatProjection(L, t, o, stat) {
    const fields = L.teamFields.flatMap(f => [f, 'o_' + f]);
    const S1 = sumRows(L.teamRows[t], fields), S2 = sumRows(L.teamRows[o], fields), SL = sumRows(L.tl, fields);
    const off = statValue(stat, S1, L.teamRows[t].length, 'pg'), def = statValue(stat, S2, L.teamRows[o].length, 'pg', 'o_'), lg = statValue(stat, SL, L.tl.length, 'pg');
    if (off == null || def == null || !lg) return null;
    return { off, def, lg, proj: off * def / lg };
  }

  // what decides a team's games: record when a stat is above vs below its median
  function swings(L, ti) {
    const rows = L.teamRows[ti]; if (rows.length < 6) return [];
    const C = L.C, out = [];
    const fields = L.teamFields.flatMap(f => [f, 'o_' + f]);
    C.team.filter(s => !s.own).forEach(s => ['', 'o_'].forEach(pre => {
      const vals = rows.map(r => { const S = {}; fields.forEach(f => S[f] = r[f] || 0); return statValue(s, S, 1, 'pg', pre); });
      if (vals.some(v => v == null)) return;
      const sorted = vals.slice().sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
      const hi = rows.filter((r, i) => vals[i] > med), lo = rows.filter((r, i) => vals[i] <= med);
      if (hi.length < 3 || lo.length < 3) return;
      const wh = hi.reduce((a, r) => a + r.w, 0) / hi.length, wl = lo.reduce((a, r) => a + r.w, 0) / lo.length;
      out.push({ s, pre, label: pre ? (s.al || s.label + ' allowed') : s.label, med, hi: [hi.reduce((a, r) => a + r.w, 0), hi.length], lo: [lo.reduce((a, r) => a + r.w, 0), lo.length], swing: wh - wl });
    }));
    return out.sort((a, b) => Math.abs(b.swing) - Math.abs(a.swing));
  }

  /* ---------- discoveries ---------- */
  function discover(L) {
    const facts = [];
    const wins = ['season', 'l10', 'l5'];
    const add = (Q, kind) => {
      const res = rank(L, Q); if (res.rows.length < 8 || !res.sd) return;
      ['desc', 'asc'].forEach(dir => {
        const top = dir === 'desc' ? res.rows[0] : res.rows[res.rows.length - 1];
        if (!top || top.v == null) return;
        const z = Math.abs(top.v - res.avg) / res.sd;
        if (z < 1.6) return;
        facts.push({ z: z + (Q.split.win !== 'season' ? 0.15 : 0), Q: Object.assign({}, Q, { order: dir }), top, avg: res.avg, stat: res.stat, kind });
      });
    };
    const posStats = L.lg === 'nba' ? ['pts', 'reb', 'ast', 'tpm', 'pra', 'fp', 'stl', 'blk'] : ['recyds', 'rec', 'rectd', 'ryds', 'pyds', 'ptd', 'ppr', 'tkl', 'dsk', 'fgm'];
    const posIds = L.lg === 'nba' ? ['PG1', 'SG1', 'SF1', 'PF1', 'C1', 'BN'] : ['QB', 'RB1', 'SLOT', 'OUT', 'WR1', 'TE', 'K', 'LB'];
    const fits = (pos, s) => L.lg === 'nba' || ({ QB: ['pyds', 'ptd', 'ppr'], RB1: ['ryds', 'ppr', 'recyds', 'rec'], SLOT: ['recyds', 'rec', 'rectd', 'ppr'], OUT: ['recyds', 'rec', 'rectd', 'ppr'], WR1: ['recyds', 'rec', 'ppr'], TE: ['recyds', 'rec', 'rectd', 'ppr'], K: ['fgm'], LB: ['tkl'] })[pos].includes(s);
    wins.forEach(win => {
      const split = { win, venue: 'all', rest: 'any' };
      posIds.forEach(pos => posStats.filter(s => fits(pos, s)).forEach(s => add({ subject: 'teams', ctx: 'pos', pos, stat: s, split, mode: 'pg', limit: 10 }, 'pos')));
      L.C.team.filter(s => !s.own || ['ats', 'over'].includes(s.id)).slice(0, 60).forEach(s => { add({ subject: 'teams', ctx: 'own', stat: s.id, split, mode: 'pg', limit: 10 }, 'own'); if (!s.own) add({ subject: 'teams', ctx: 'allowed', stat: s.id, split, mode: 'pg', limit: 10 }, 'allowed'); });
    });
    facts.sort((a, b) => b.z - a.z);
    const seen = new Set(), out = [];
    facts.forEach(f => { const k = f.kind + f.Q.stat + (f.Q.pos || '') + f.Q.ctx; if (seen.has(k) || seen.has(f.top.id + f.Q.stat)) return; seen.add(k); seen.add(f.top.id + f.Q.stat); out.push(f); });
    return out;
  }

  return { dist, DISCRETE, allowedFactor, CONFIG, prepare, rank, fmt, parse, splitText, statLabel, applySplit, sumRows, statValue, project, situations, teamProjection, teamStatProjection, swings, discover, dnum, dstr, restCat, career, Phi };
})();
