export const zones = ['Oben links', 'Oben rechts', 'Unten links', 'Unten rechts'];
export const english = ['Top left', 'Top right', 'Bottom left', 'Bottom right'];
export const arrows = ['↖', '↗', '↙', '↘'];
export const modes = {
  hits: ['Nur Treffer', 'Vier Treffer mit möglichst wenigen Pucks. Sag Treffer oder Daneben.'],
  sides: ['Links/Rechts', 'Tippe auf Links oder Rechts. Oben und unten zählen gleich.'],
  speed: ['Speed Challenge','Vier Ecken in möglichst kurzer Zeit bestätigen.'],
  rapid: ['Rapid Fire','Möglichst viele Treffer innerhalb der Zeit.'],
  reaction: ['Reaction Challenge','Zufällig angesagte Ecke treffen.'],
  classic: ['Classic Duel', 'Triff vier verschiedene Platten mit möglichst wenigen Pucks.'],
  target: ['Target Challenge', 'Nur die goldene Zielplatte bringt einen Punkt.'],
  sniper: ['Sniper Challenge', 'Triff alle vier Ecken mit möglichst wenigen Pucks. Mit der vierten Ecke endet dein Zug.'],
  memory: ['Memory Shot', 'Präge dir die Reihenfolge ein und triff die Platten aus dem Kopf.'],
  streak: ['Hot Streak', 'Schaffe möglichst viele Treffer in Folge.'],
  record: ['Beat Your Record', 'Überbiete deinen Trefferrekord bei gleicher Puckanzahl.']
};
export const difficultyLabels = {easy:'Leicht', normal:'Normal', hard:'Schwer'};
export const usesDifficulty = mode => mode === 'target' || mode === 'memory' || mode === 'reaction';
export const formatDifficulty = game => usesDifficulty(game.mode) ? ' · ' + difficultyLabels[game.difficulty] : '';
export const id = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
export function createGame(settings, players, random = Math.random) {
  const {mode, limit, difficulty} = settings;
  const sequence = [];
  for (let i = 0; i < limit; i++) {
    const pool = (difficulty === 'easy' ? [0,1] : [0,1,2,3]).filter(zone => zone !== sequence[i-1]);
    sequence.push(pool[Math.floor(random() * pool.length)]);
  }
  return {
    id:id(), mode, limit, difficulty, sequence, duration:settings.duration||60, alternating:settings.alternating === true, shotOrder:[],
    players:players.map(({id,name}) => ({id,name,shots:[],revealed:[]})),
    tiebreak:[], finishedAt:null
  };
}
export function stats(shots, limit, mode) {
  const corners = [0,0,0,0];
  const sides = [0,0];
  let misses = 0, points = 0, run = 0, best = 0, fourAt = 0, unique = 0, perfectSniper = false;
  shots.forEach(({zone, correct, side}, index) => {
    points += Number(correct);
    if (zone === 4) {
      misses++;
      run = 0;
      return;
    }
    if (zone === 7) {
      if (side === 0 || side === 1) sides[side]++;
    } else if (zone >= 5) sides[zone - 5]++;
    else if (++corners[zone] === 1) unique++;
    if (unique === 4 && !fourAt) {
      fourAt = index + 1;
      perfectSniper = misses === 0;
    }
    best = Math.max(best, ++run);
  });
  const hits = shots.length - misses;
  const awards = [];
  if (fourAt) awards.push('YOU ARE A SNIPER!');
  if (perfectSniper) awards.push('PERFECT SNIPER!');
  if (best >= 4) awards.push('YOU ARE ON FIRE!');
  if (misses === 0 && (hits === limit || (mode === 'sniper' && fourAt))) awards.push('PERFECT ROUND!');
  return {corners,sides,hits,misses,points,unique,best,fourAt,rate:shots.length ? Math.round(100 * hits / shots.length) : 0,awards};
}
export function score(game, shots) {
  const s = stats(shots, game.limit);
  if (game.mode === 'speed') return s.unique*1000000000-(s.fourAt?(shots[s.fourAt-1].elapsed||0):shots.length);
  if (game.mode === 'rapid') return s.hits;
  if (game.mode === 'classic') return s.unique * (game.limit + 1) - shots.length;
  if (game.mode === 'sniper') return s.fourAt ? game.limit + 5 - s.fourAt : s.unique;
  if (game.mode === 'streak') return s.best;
  if (game.mode === 'hits') return s.hits * (game.limit + 1) - shots.length;
  return s.points;
}
function turnComplete(game, player) {
  return (game.mode==='hits' && stats(player.shots,game.limit).hits>=4) || !!player.timedOut || (game.mode !== 'rapid' && player.shots.length >= game.limit) ||
    (['classic','sniper','speed'].includes(game.mode) && stats(player.shots, game.limit).fourAt > 0);
}
export function winners(game) {
  if (game.players.some(player => !turnComplete(game, player))) return [];
  const scores = game.players.map(player => score(game, player.shots));
  let leaders = scores.map((value, i) => value === Math.max(...scores) ? i : -1).filter(i => i !== -1);
  for (const round of game.tiebreak) {
    if (round.shots.length !== round.players.length) break;
    const hits = round.players.filter((_, i) => round.shots[i] !== 4);
    if (hits.length) leaders = hits;
  }
  return leaders;
}
export function turn(game) {
  const playoff = game.tiebreak.at(-1);
  if (playoff && playoff.shots.length < playoff.players.length) {
    return {index:playoff.players[playoff.shots.length], playoff, shots:[]};
  }
  const available = game.players.map((player,index)=>({player,index})).filter(({player})=>!turnComplete(game,player));
  const last = game.shotOrder?.at(-1) ?? -1;
  const index = game.alternating ? (available.find(p=>p.index>last) ?? available[0])?.index ?? -1 : available[0]?.index ?? -1;
  if (index < 0) return null;
  const player = game.players[index];
  const size = {easy:2,normal:3,hard:5}[game.difficulty];
  const chunk = Math.floor(player.shots.length / size);
  const reveal = game.mode === 'memory' && !player.revealed.includes(chunk);
  return {index, shots:player.shots, chunk, reveal, memory:game.sequence.slice(chunk * size, (chunk + 1) * size)};
}
export function validZone(game, zone) {
  const zones = game.mode === 'hits' ? [4,7] : game.mode === 'sides' ? [4,5,6] : [0,1,2,3,4];
  return zones.includes(zone);
}
export function latestGenericHit(game) {
  if (game.mode !== 'hits' || game.tiebreak.length) return null;
  const offset = game.players.map(player => player.shots.length);
  for (let i = (game.shotOrder?.length ?? 0) - 1; i >= 0; i--) {
    const index = game.shotOrder[i];
    const shot = game.players[index].shots[--offset[index]];
    if (shot?.zone === 7) return {shot,player:game.players[index]};
  }
  return null;
}
export function shoot(game, zone) {
  const active = turn(game);
  if (active && !active.playoff && game.mode==='rapid' && game.players[active.index].startedAt && Date.now()-game.players[active.index].startedAt>=game.duration*1000) return [];
  if (!active || active.reveal || !validZone(game,zone)) return [];
  if (active.playoff) {
    active.playoff.shots.push(zone);
    return [];
  }
  const old = stats(active.shots, game.limit, game.mode).awards;
  const correct = zone !== 4 && (!usesDifficulty(game.mode) || game.sequence[active.shots.length] === zone);
  active.shots.push({zone,correct,elapsed:Math.max(0,Date.now()-(game.players[active.index].startedAt||Date.now()))});
  (game.shotOrder ??= []).push(active.index);
  return stats(active.shots, game.limit, game.mode).awards.filter(award => !old.includes(award));
}
export function undo(game) {
  const last = game.tiebreak.at(-1);
  if (last) {
    if (last.shots.length) last.shots.pop();
    else game.tiebreak.pop();
  } else {
    const player = game.shotOrder?.length ? game.players[game.shotOrder.pop()] : game.players.findLast(person => person.shots.length);
    if (player) {
      const current = turn(game);
      if (current && game.players[current.index] !== player && current.shots.length === 0) {
        game.players[current.index].revealed = [];
      }
      player.shots.pop();
      if(game.mode==='rapid' && player.timedOut){player.timedOut=false;player.startedAt=Date.now()-Math.min(game.duration*1000-1000,player.shots.at(-1)?.elapsed||0);}
    }
  }
  game.finishedAt = null;
}

export function createSeries(settings, players) {
  return {id:id(), settings:{...settings}, players:players.map(p=>({...p})), rounds:[], limit:Math.max(0,Math.trunc(Number(settings.rounds ?? 1)))};
}
export function nextSeriesGame(series) {
  if (series.ended || (series.limit && series.rounds.length >= series.limit)) return null;
  return createGame(series.settings,series.players);
}
export function seriesTotals(series, current) {
  const games=[...series.rounds,...(current && !series.rounds.some(g=>g.id===current.id)?[current]:[])];
  return series.players.map(p=>{
    const total={id:p.id,name:p.name,hits:0,shots:0,misses:0,wins:0,points:0,snipers:0,fields:0,time:0,bestFour:null};
    for(const g of games){
      const index=g.players.findIndex(x=>x.id===p.id);
      if(index<0) continue;
      const shots=g.players[index].shots, st=stats(shots,g.limit,g.mode);
      total.hits+=st.hits;total.shots+=shots.length;total.misses+=st.misses;total.points+=g.mode==='hits'?st.hits:['classic','speed'].includes(g.mode)?st.unique:score(g,shots);total.time+=g.mode==='speed'&&st.fourAt?(shots[st.fourAt-1].elapsed||0):0;total.fields+=st.unique;total.snipers+=Number(g.mode==='hits'?st.hits>=4:!!st.fourAt);
      if(g.mode==='hits'&&st.hits>=4){let hits=0;const four=shots.findIndex(x=>x.zone!==4&&++hits===4)+1;if(four>0)total.bestFour=total.bestFour===null?four:Math.min(total.bestFour,four);}
      const w=winners(g);if(g.finishedAt && w.length===1 && w[0]===index)total.wins++;
      for(const round of g.tiebreak){const j=round.players.indexOf(index);if(j>=0 && round.shots[j]!==undefined){total.shots++;if(round.shots[j]!==4)total.hits++;else total.misses++;}}
    }
    return {...total,rate:total.shots?100*total.hits/total.shots:0};
  }).sort((a,b)=>series.settings.mode==='classic'?(b.wins-a.wins||b.fields-a.fields||a.shots-b.shots):(b.wins-a.wins||b.points-a.points||(series.settings.mode==='speed'?a.time-b.time:0)||b.rate-a.rate));
}

export function seriesAwards(totals){
  const played=totals.filter(p=>p.shots>0);
  const wins=Math.max(0,...played.map(p=>p.wins));
  const best=Math.min(Infinity,...played.filter(p=>p.bestFour!=null).map(p=>p.bestFour));
  return {champions:played.filter(p=>p.wins===wins),shooters:played.filter(p=>p.bestFour!=null&&p.bestFour===best),bestFour:Number.isFinite(best)?best:null};
}
