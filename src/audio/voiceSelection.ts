/**
 * Scores a browser SpeechSynthesisVoice so French natural / anime-friendly voices
 * (e.g. Eloise, Denise, Natural/Neural, Google) appear first.
 */
function scoreVoice(voice: SpeechSynthesisVoice): number {
  const name = voice.name.toLowerCase();
  const lang = voice.lang.toLowerCase();
  let score = 0;

  if (lang.startsWith('fr-fr')) score += 40;
  else if (lang.startsWith('fr')) score += 25;
  else if (lang.startsWith('ja')) score += 10;

  if (name.includes('natural') || name.includes('neural')) score += 50;
  if (name.includes('eloise')) score += 30;
  else if (name.includes('denise')) score += 22;
  else if (name.includes('nanami')) score += 18;
  else if (name.includes('google')) score += 15;

  if (!voice.localService) score += 5;

  return score;
}

export function listSortedTtsVoices(
  voices: SpeechSynthesisVoice[],
): SpeechSynthesisVoice[] {
  const filtered = voices.filter((v) => {
    const lang = v.lang.toLowerCase();
    return lang.startsWith('fr') || lang.startsWith('ja') || lang.startsWith('en');
  });
  const base = filtered.length > 0 ? filtered : voices;
  return [...base].sort((a, b) => scoreVoice(b) - scoreVoice(a));
}

export function pickTtsVoice(
  voices: SpeechSynthesisVoice[],
  preferredName: string,
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  const trimmed = preferredName.trim();
  if (trimmed) {
    const exact = voices.find((v) => v.name === trimmed);
    if (exact) return exact;
  }

  const frVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('fr'));
  if (frVoices.length > 0) {
    return [...frVoices].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0];
  }

  return [...voices].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0];
}
