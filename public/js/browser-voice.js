// Men's voices in Edge, Safari, Chrome and Windows, calmest first. When the natural voice can't
// answer, the browser's should still sound like the same person.
const MALE = [/\bandrew/i, /\bbrian/i, /\bchristopher\b/i, /\bguy\b/i, /\bevan\b/i, /\bnathan\b/i, /\baaron\b/i, /\btom\b/i, /\balex\b/i, /\bdaniel\b/i, /\bmale\b/i, /\bmark\b/i, /\bdavid\b/i];
export function pickVoice(voices) {
  const english = voices.filter((v) => /^en\b/i.test(v.lang.replace('_', '-')));
  for (const name of MALE) {
    const hits = english.filter((v) => name.test(v.name));
    if (hits.length) return hits.find((v) => /^en[-_]US/i.test(v.lang)) || hits[0];
  }
  return english.find((v) => /^en[-_]US/i.test(v.lang)) || english[0] || null;
}
