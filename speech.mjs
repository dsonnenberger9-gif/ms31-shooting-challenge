const normalize = raw => raw.toLowerCase().replace(/[^a-zäöüß0-9 ]/g,' ').replace(/\s+/g,' ').trim();
const numbers = Object.freeze({eins:0,'1':0,zwei:1,'2':1,drei:2,'3':2,vier:3,'4':3,null:4,'0':4});
function numericCommand(text) {
  const match = /^(?:nummer )?(eins|zwei|drei|vier|null|[0-4])$/.exec(text);
  return match ? numbers[match[1]] : null;
}

export function voiceCommand(raw) {
 const t = normalize(raw);
 const number = numericCommand(t);
 if (number !== null) return number;
 const shortcuts={'start':6,'pause':7,'weiter':8,'spielstand':9,'wie viele noch':10,'nächste runde':11,'training beenden':12,'bereit':13,'auswertung':14};
 if(Object.prototype.hasOwnProperty.call(shortcuts,t))return shortcuts[t];
 if(/^(daneben|nein|fehlschuss|kein treffer|vorbei)$/.test(t))return 4;
 if(/^(zurück|korrektur|rückgängig)$/.test(t))return 5;
 const normalized=t.replace(/^(?:treffer|getroffen|schuss) /,'').replace(/\b(?:link|links|linx|linkes|lings)\b/g,'links').replace(/\b(?:obn|oben|obenrum)\b/g,'oben');
 if(/^(?:links oben|oben links|links oben getroffen|oben links getroffen|top left)$/.test(normalized))return 0;
 const m=normalized.match(/^(?:treffer )?(oben links|links oben|oben rechts|rechts oben|unten links|links unten|unten rechts|rechts unten)$/);
 if(!m)return null;
 return (m[1].includes('unten')?2:0)+(m[1].includes('rechts')?1:0);
}


const language = 'de-DE';
const localOptions = {langs:[language],processLocally:true};

export function createSpeechInput({onStatus,onToggle,onCommand,onLocalDownload = () => {}}, env = globalThis) {
  const Input = env.SpeechRecognition || env.webkitSpeechRecognition;
  let active = false;
  let recognition, restart, wake;
  let local = false, failures = 0;
  let mode = '';
  if (typeof Input?.available === 'function') {
    Promise.resolve().then(() => Input.available(localOptions))
      .then(result => {
        local = result === 'available';
        onLocalDownload(result === 'downloadable' && typeof Input.install === 'function');
      }).catch(() => {});
  }
  onToggle(false);
  onStatus(Input ? 'Mikrofon aus – zum Aktivieren antippen.' : 'Spracherkennung in diesem Browser nicht verfügbar.');

  function stop(message = '') {
    active = false;
    clearTimeout(restart);
    wake?.release().catch(() => {});
    wake = null;
    const previous = recognition;
    recognition = null;
    onToggle(false);
    onStatus(message);
    try { previous?.abort(); } catch {}
  }

  function start() {
    if (!active) return;
    const rec = new Input();
    recognition = rec;
    rec.lang = language;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 2;
    const useLocal = local && 'processLocally' in rec;
    if (useLocal) rec.processLocally = true;
    mode = useLocal ? 'lokal' : 'Browser';
    let acceptedThrough = -1;
    let pending = null, pendingTimer, endedAt = null;
    const current = () => active && rec === recognition;
    function clearPending() {
      clearTimeout(pendingTimer);
      pending = null;
    }
    function accept(index, command, raw, source) {
      if (!current() || index <= acceptedThrough) return;
      const before = performance.now();
      if (!onCommand(command)) return;
      acceptedThrough = index;
      const now = performance.now();
      const elapsed = endedAt === null ? '' : ' · ' + Math.round(now - endedAt) + ' ms nach Sprachende';
      onStatus('Erfasst: ' + raw + ' · ' + source + elapsed + ' · App ' + Math.round(now - before) + ' ms');
    }
    function commitPending() {
      const candidate = pending;
      clearPending();
      if (candidate) accept(candidate.index,candidate.command,candidate.raw,'Zwischenergebnis');
    }
    function schedulePending() {
      clearTimeout(pendingTimer);
      if (pending && endedAt !== null) pendingTimer = setTimeout(commitPending,60);
    }
    rec.onaudiostart = () => { if (current()) onStatus('Mikrofon aktiv · ' + mode + '-Erkennung'); };
    rec.onspeechstart = () => { clearPending(); endedAt = null; };
    rec.onspeechend = () => { endedAt = performance.now(); schedulePending(); };
    rec.onresult = ({resultIndex,results}) => {
      if (!current()) return;
      for (let index = resultIndex; index < results.length; index++) {
        if (index <= acceptedThrough) continue;
        const result = results[index];
        const raw = result[0].transcript;
        const number = numericCommand(normalize(raw));
        if (number !== null) {
          clearPending();
          failures = 0;
          accept(index,number,raw,result.isFinal ? 'Endergebnis' : 'Sofort');
          continue;
        }
        let command = voiceCommand(raw);
        if (result.isFinal) {
          clearPending();
          failures = 0;
          if (command === null) {
            const alternatives = Array.from(result).slice(1).map(item => voiceCommand(item.transcript)).filter(value => value !== null);
            if (alternatives.length && alternatives.every(value => value === alternatives[0])) command = alternatives[0];
          }
          if (command !== null) accept(index,command,raw,'Endergebnis');
          else onStatus('Nicht erkannt: ' + raw);
        } else if (command !== null && command <= 4) {
          pending = {index,command,raw};
          schedulePending();
        } else clearPending();
      }
    };
    rec.onerror = ({error}) => {
      if (!current()) return;
      clearPending();
      if (useLocal && ['language-not-supported','network','service-not-allowed'].includes(error)) {
        local = false;
        return;
      }
      if (error === 'network' && ++failures < 3) {
        onStatus('Verbindung wird erneut versucht');
        return;
      }
      if (!['no-speech','aborted'].includes(error)) stop('Mikrofon: ' + error);
    };
    rec.onend = () => {
      if (current() && endedAt !== null) commitPending();
      else clearPending();
      if (current()) restart = setTimeout(start,failures ? 1000 : 40);
    };
    try { rec.start(); }
    catch { stop('Spracherkennung konnte nicht starten'); }
  }

  env.document?.addEventListener('visibilitychange',() => {
    if (env.document.hidden && active) stop('Spracherkennung pausiert');
  });
  return {
    get active() { return active; },
    async downloadLocal() {
      if (typeof Input?.install !== 'function') return;
      onLocalDownload(false);
      if (active) stop();
      onStatus('Deutsches Sprachpaket wird geladen …');
      try {
        local = await Input.install(localOptions);
        onLocalDownload(!local);
        onStatus(local ? 'Deutsches Sprachpaket bereit · Sprache erneut starten.' : 'Sprachpaket konnte nicht geladen werden.');
      } catch {
        onLocalDownload(true);
        onStatus('Sprachpaket konnte nicht geladen werden.');
      }
    },
    toggle() {
      if (active) return stop('Mikrofon aus');
      if (!Input) return onStatus('Spracherkennung in diesem Browser nicht verfügbar.');
      active = true;
      failures = 0;
      onToggle(true);
      onStatus('Bereit: eins, zwei, drei, vier, null oder Trefferposition');
      env.navigator?.wakeLock?.request('screen').then(lock => {
        if (active) wake = lock;
        else lock.release().catch(() => {});
      }).catch(() => {});
      start();
    }
  };
}
