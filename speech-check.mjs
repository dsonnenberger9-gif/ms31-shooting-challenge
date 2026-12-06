const prompts = Array.from({length:20},(_,index) => index % 2 ? 18 : 17);
export const speechPromptCount = prompts.length;
export const nextSpeechPrompt = entries => prompts[entries.length];

export function summarizeSpeechCheck(entries) {
  const correct = entries.filter(entry => entry.correct);
  const timed = correct.map(entry => entry.afterSpeech).filter(value => value !== null).sort((a,b) => a-b);
  const percentile = fraction => timed.length ? timed[Math.ceil(timed.length * fraction) - 1] : null;
  return {
    correct:correct.length,
    wrong:entries.filter(entry => entry.correct === false).length,
    missing:entries.filter(entry => entry.correct === null).length,
    instant:correct.filter(entry => entry.source === 'Sofort').length,
    under500:timed.filter(value => value < 500).length,
    timed:timed.length,
    median:percentile(.5),
    p90:percentile(.9)
  };
}


export function speechCheckReport(entries) {
  return {
    format:1,
    prompts:speechPromptCount,
    summary:summarizeSpeechCheck(entries),
    trials:entries.map(({expected, heard, correct, source, afterSpeech, app, evidence}) => ({
      expected, heard, correct, source, afterSpeechMs:afterSpeech, appMs:app ?? null, evidence:evidence ?? null
    }))
  };
}
