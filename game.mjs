export const zones = ['Oben links', 'Oben rechts', 'Unten links', 'Unten rechts'];
export const english = ['Top left', 'Top right', 'Bottom left', 'Bottom right'];
export const arrows = ['↖', '↗', '↙', '↘'];
export const modes = {
  classic: ['Classic Duel', 'Jede getroffene Platte bringt einen Punkt.'],
  target: ['Target Challenge', 'Nur die goldene Zielplatte bringt einen Punkt.'],
  sniper: ['Sniper Challenge', 'Triff alle vier Ecken mit möglichst wenigen Pucks. Mit der vierten Ecke endet dein Zug.'],
  memory: ['Memory Shot', 'Präge dir die Reihenfolge ein und triff die Platten aus dem Kopf.'],
  streak: ['Hot Streak', 'Schaffe möglichst viele Treffer in Folge.'],
  record: ['Beat Your Record', 'Überbiete deinen Trefferrekord bei gleicher Puckanzahl.']
};
export const difficultyLabels = {easy:'Leicht', normal:'Normal', hard:'Schwer'};
export const usesDifficulty = mode => mode === 'target' || mode === 'memory';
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
    id:id(), mode, limit, difficulty, sequence,
    players:players.map(({id,name}) => ({id,name,shots:[],revealed:[]})),
    tiebreak:[], finishedAt:null
  };
}
export function stats(shots, limit, mode) {
  const corners = [0,0,0,0];
  let misses = 0, points = 0, run = 0, best = 0, fourAt = 0, unique = 0, perfectSniper = false;
  shots.forEach(({zone, correct}, index) => {
    points += Number(correct);
    if (zone === 4) {
      misses++;
      run = 0;
      return;
    }
    if (++corners[zone] === 1) unique++;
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
  return {corners,hits,misses,points,unique,best,fourAt,rate:shots.length ? Math.round(100 * hits / shots.length) : 0,awards};
}
export function score(game, shots) {
  const s = stats(shots, game.limit);
  if (game.mode === 'sniper') return s.fourAt ? game.limit + 5 - s.fourAt : s.unique;
  if (game.mode === 'streak') return s.best;
  return s.points;
}
function turnComplete(game, player) {
  return player.shots.length >= game.limit ||
    (game.mode === 'sniper' && stats(player.shots, game.limit).fourAt > 0);
}
export function winners(game) {
  if (game.players.some(player => !turnComplete(game, player))) return [];
  const scores = game.players.map(player => score(game, player.shots));
  let leaders = scores.map((value, i) => value === Math.max(...scores) ? i : -1).filter(i => i !== -1);
  for (const round of game.tiebreak) {
    if (round.shots.length !== round.players.length) break;
    const hits = round.players.filter((_, i) => round.shots[i] < 4);
    if (hits.length) leaders = hits;
  }
  return leaders;
}
export function turn(game) {
  const playoff = game.tiebreak.at(-1);
  if (playoff && playoff.shots.length < playoff.players.length) {
    return {index:playoff.players[playoff.shots.length], playoff, shots:[]};
  }
  const index = game.players.findIndex(player => !turnComplete(game, player));
  if (index < 0) return null;
  const player = game.players[index];
  const size = {easy:2,normal:3,hard:5}[game.difficulty];
  const chunk = Math.floor(player.shots.length / size);
  const reveal = game.mode === 'memory' && !player.revealed.includes(chunk);
  return {index, shots:player.shots, chunk, reveal, memory:game.sequence.slice(chunk * size, (chunk + 1) * size)};
}
export function shoot(game, zone) {
  const active = turn(game);
  if (!active || active.reveal || !Number.isInteger(zone) || zone < 0 || zone > 4) return [];
  if (active.playoff) {
    active.playoff.shots.push(zone);
    return [];
  }
  const old = stats(active.shots, game.limit, game.mode).awards;
  const correct = zone < 4 && (!usesDifficulty(game.mode) || game.sequence[active.shots.length] === zone);
  active.shots.push({zone,correct});
  return stats(active.shots, game.limit, game.mode).awards.filter(award => !old.includes(award));
}
export function undo(game) {
  const last = game.tiebreak.at(-1);
  if (last) {
    if (last.shots.length) last.shots.pop();
    else game.tiebreak.pop();
  } else {
    const player = game.players.findLast(person => person.shots.length);
    if (player) {
      const current = turn(game);
      if (current && game.players[current.index] !== player && current.shots.length === 0) {
        game.players[current.index].revealed = [];
      }
      player.shots.pop();
    }
  }
  game.finishedAt = null;
}
