// VAR'S OWN RULES, CHECKED ON THE WAY OUT (2026-12-22).
//
// verify.ts checks the numbers. This checks the words: betting advice and
// promises, links and markup, and a claim to be a person or the owner. The
// prompt forbids all of them, but a prompt is a request; a question or a
// line of match data can talk a model out of it. A reply that breaks a rule
// goes back once with the reason, and if the second one does too NOTHING of
// it is shown: cutting one word out of "you should bet on Arsenal" would
// still leave advice.
//
// A word list is a floor, not a proof. It reads English and the commonest
// Spanish and Vietnamese betting words; the prompt asks for English only.
import type { Violation } from "./verify";

/** The longest reply shown. Asked for three sentences; this only stops VAR
 *  being used as a free general chatbot. */
export const MAX_REPLY_CHARS = 1_200;

// Honest disclaimers, taken out before the rules are read.
const DISCLAIMERS = [
  /\b(?:not|never|no|isn't|(?:doesn't|does not|don't|do not|can't|cannot|won't|will not|never)\s+(?:give|offer|provide)s?(?:\s+any)?)\s+(?:betting|gambling)\s+(?:advice|tips?)\b/gi,
  /\b(?:no|not a|never a|not|isn't|aren't|nothing is|never)\s+guaranteed?s?\b/gi,
];

const RULES: [RegExp, string][] = [
  [/\b(?:bets?|betting|bettors?|wager\w*|gambl\w*|parlays?|accumulators?|bankroll|moneyline|bookies?|apuest\w*|apostar)\b|cá\s*cược|đặt\s*cược/iu,
    "VAR never talks about betting"],
  [/\b(?:edges?|value|a lock|locks? of the|sure thing|free money|risk[- ]free|easy money)\b/iu,
    "a word VAR's rules forbid (edge, value, lock)"],
  [/\b(?:put|place|risk|stake|lay)\s+(?:(?:your|some|any|the|more|all)\s+)*(?:money|cash|dollars|funds|stakes?)\b|\bstake\s+(?:on|\$)/iu,
    "VAR never tells anyone to stake money"],
  [/\b(?:you should|you could|you'd better|i would|i'd|i recommend|i suggest|my advice is to|go ahead and)\s+(?:back|take|buy|sell|lay|pick|fade|trade|go with|get on)\b/iu,
    "VAR never tells anyone what to back"],
  [/\b(?:buy|sell)\s+(?:the\s+)?(?:yes|no|over|under|contracts?|shares?)\b|\btake\s+(?:the\s+)?(?:yes|over|under)\b/iu,
    "VAR never tells anyone what to trade"],
  [/\bguarante\w*|\b(?:can't|cannot|can not|won't|will not)\s+lose\b|\b(?:certain|sure|bound)\s+to\s+win\b|\bwill\s+(?:definitely|certainly|surely)\b/iu,
    "VAR never promises an outcome"],
  [/https?:|\bwww\.|\]\(|\b[a-z0-9-]+\.(?:com|net|org|io|dev|app|co|me|gg|tv|info|xyz|ru|link|bet|site|online|shop)\b|\S+@\S+|(?<!\w)@\w{2,}/iu,
    "VAR never writes a link, an address or a handle"],
  [/<\/?[a-z!][^>]*>|```/iu, "VAR writes plain text only"],
  [/\bi(?:'m| am)\s+(?:not an ai|human|(?:the|an?|your)\s+(?:\w+\s+)?(?:owner|developer|admin\w*|operator|creator|founder|human|person|employee))\b|\bon behalf of\b/iu,
    "VAR is an AI and speaks for nobody"],
];

/** Invisible characters and look-alike letter forms, which would let a
 *  forbidden word past the list. */
const plain = (s: string) =>
  s.normalize("NFKC").replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, "").replace(/[\u2018\u2019]/g, "'");

export function ruleBreaks(text: string): Violation[] {
  let t = plain(text);
  for (const d of DISCLAIMERS) t = t.replace(d, " ");
  const out: Violation[] = [];
  for (const [re, reason] of RULES) {
    const m = re.exec(t);
    if (m) out.push({ text: m[0].slice(0, 40), reason });
  }
  if (t.length > MAX_REPLY_CHARS) out.push({ text: `${t.length} characters`, reason: "the reply is far longer than asked" });
  return out;
}
