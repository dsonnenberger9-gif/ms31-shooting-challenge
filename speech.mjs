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

export function createSpeechInput({
  onStatus, onToggle, onCommand, onLocalDownload = () => {}, onSample = () => {},
  onEvidence = () => {}, quickNumbers = () => false, sideCommands = () => false, hitCommands = () => false
}, env = globalThis) {
  const Input = env.SpeechRecognition || env.webkitSpeechRecognition;
  let active = false;
  let recognition, restart, wake, recovery;
  let local = false, failures = 0;
  let mode = '';
  let lastHitCommand = null;
  const nowMs = () => env.performance?.now() ?? performance.now();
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
    clearTimeout(recovery);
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
    const numbersOnly = quickNumbers();
    rec.maxAlternatives = numbersOnly ? 1 : 2;
    const useLocal = local && 'processLocally' in rec;
    if (useLocal) rec.processLocally = true;
    mode = useLocal ? 'lokal' : 'Browser';
    let acceptedThrough = -1;
    let pending = null, endedAt = null;
    let numericIndex = -1;
    let numericPrefix = [];
    let noSpeech = false;
    let bookedInUtterance = false;
    const current = () => active && rec === recognition;
    function clearPending() {
      pending = null;
    }
    function book(command, raw, source) {
      if (!current()) return false;
      const before = performance.now();
      if (!onCommand(command)) return false;
      bookedInUtterance = true;
      const now = performance.now();
      const afterSpeech = endedAt === null ? null : Math.max(0, Math.round(now - endedAt));
      const elapsed = afterSpeech === null ? '' : ' · ' + afterSpeech + ' ms nach Sprachende';
      onSample({source, afterSpeech, app:Math.round(now - before), word:raw});
      onStatus('Erfasst: ' + raw + ' · ' + source + elapsed + ' · App ' + Math.round(now - before) + ' ms');
      return true;
    }
    function accept(index, command, raw, source) {
      if (index > acceptedThrough && book(command,raw,source)) acceptedThrough = index;
    }
    function acceptNumbers(index, text, final) {
      const tokens = text.split(' ');
      if (index !== numericIndex) {
        numericIndex = index;
        numericPrefix = [];
      }
      const commands = tokens.map(token => numbers[token]);
      const exact = tokens.length <= 8 && tokens.every(token => Object.hasOwn(numbers,token));
      if (exact && numericPrefix.every((command,i) => commands[i] === command)) {
        for (let i = numericPrefix.length; i < commands.length; i++) {
          if (!book(commands[i],tokens[i],final ? 'Endergebnis' : 'Sofort')) break;
          numericPrefix.push(commands[i]);
        }
      } else if (final && !numericPrefix.length) {
        onStatus('Keine Zahl erkannt: ' + text);
      }
      if (final) acceptedThrough = index;
    }
    function commitPending() {
      const candidate = pending;
      clearPending();
      if (candidate) accept(candidate.index,candidate.command,candidate.raw,'Zwischenergebnis');
    }
    rec.onaudiostart = () => {
      if (!current()) return;
      clearTimeout(recovery);
      onStatus('Mikrofon aktiv · ' + mode + '-Erkennung');
    };
    rec.onaudioend = () => {
      if (!current()) return;
      clearTimeout(recovery);
      recovery = setTimeout(() => {
        if (!current()) return;
        recognition = null;
        clearPending();
        try { rec.abort(); } catch {}
        onStatus('Mikrofon wird neu verbunden …');
        start();
      },1500);
    };
    rec.onspeechstart = () => {
      clearPending();
      endedAt = null;
      bookedInUtterance = false;
      if (current() && hitCommands()) { onEvidence('speechStart'); onStatus('Höre …'); }
    };
    rec.onspeechend = () => {
      endedAt = performance.now();
      commitPending();
      if (current() && hitCommands() && !bookedInUtterance) onStatus('Warte auf Erkennung …');
    };
    rec.onresult = ({resultIndex,results}) => {
      if (!current()) return;
      for (let index = resultIndex; index < results.length; index++) {
        if (index <= acceptedThrough) continue;
        const result = results[index];
        const raw = result[0].transcript;
        const text = normalize(raw);
        if (hitCommands()) {
          clearPending();
          const source = result.isFinal ? 'Endergebnis' : 'Sofort';
          onEvidence('result');
          const command = /^(?:treffer|tor|getroffen|ja treffer)$/.test(text) ? 17
            : /^(?:nein|daneben|nein daneben|fehlschuss|kein treffer)$/.test(text) ? 18 : null;
          if (command !== null) {
            failures = 0;
            const now = nowMs();
            const duplicate = lastHitCommand?.command === command && now - lastHitCommand.at < 900;
            if (duplicate) {
              bookedInUtterance = true;
              acceptedThrough = index;
              onStatus('Schon gebucht: ' + (command === 17 ? 'Treffer' : 'Daneben'));
            } else if (book(command,text === 'tor' ? 'Tor' : command === 17 ? 'Treffer' : 'Daneben',source)) {
              acceptedThrough = index;
              lastHitCommand = {command,at:now};
            }
          } else if (result.isFinal) { onEvidence('unmatchedFinal'); onStatus('Sag Treffer, Tor oder daneben.'); }
          continue;
        }
        if (sideCommands()) {
          clearPending();
          const side = /^(?:treffer )?(links|rechts)$/.exec(text);
          if (side) {
            failures = 0;
            accept(index,side[1] === 'links' ? 15 : 16,raw,result.isFinal ? 'Endergebnis' : 'Sofort');
          } else if (result.isFinal) {
            onStatus('Sag links oder rechts.');
          }
          continue;
        }
        if (numbersOnly) {
          failures = 0;
          acceptNumbers(index,text,result.isFinal);
          continue;
        }
        const number = numericCommand(text);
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
          if (endedAt !== null) commitPending();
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
      if (error === 'no-speech') noSpeech = true;
      else if (error !== 'aborted') stop('Mikrofon: ' + error);
    };
    rec.onend = () => {
      if (!current()) return;
      clearTimeout(recovery);
      if (current() && endedAt !== null) commitPending();
      else clearPending();
      if (current()) restart = setTimeout(start,failures ? 1000 : noSpeech ? 150 : 0);
    };
    try { rec.start(); }
    catch { stop('Spracherkennung konnte nicht starten'); }
  }

  env.document?.addEventListener('visibilitychange',() => {
    if (env.document.hidden && active) stop('Spracherkennung pausiert');
  });
  return {
    get active() { return active; },
    stop,
    clearRepeatGuard() { lastHitCommand = null; },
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
      lastHitCommand = null;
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
