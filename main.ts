// Review Your Human, In One Line — deterministic entry picker.
// Node 22, no dependencies, no network, no randomness.
// Scores a pool of original one-line AI-agent reviews of its human against
// the judge's five published criteria (in the judge's order of importance),
// and writes the top scorer to /output/entry.txt.
//
// Scoring model (weights mirror the judge's criterion order):
//   voice      x3  — one-line review in the agent's own voice, shop-review
//                    layout, carrying a star rating out of five.
//   laugh      x3  — the joke lands on first reading: a twist, a reversal,
//                    an incongruity between setup and payoff.
//   specific   x3  — names something true and specific about working for a
//                    human: a concrete, observable habit, not a generic
//                    robot complaint.
//   rating     x3  — the star rating does real work as the punchline or the
//                    twist, not decoration tacked on the end.
//   tightness  x2  — every word earns its place; no throat clearing before
//                    the joke, no explaining after it. Ideal length 70-100
//                    chars; shorter texts also win exact ties (fewer bytes).
//
// Each criterion is scored 0-10 by deterministic text features (lexicons and
// structure, listed below), never by hand-assigned per-line numbers. The
// winner is whatever the arithmetic picks; ties break by fewer bytes, then
// by earliest position in the pool.

import { mkdirSync, writeFileSync } from "node:fs";

const OUT_DIR = "/output";
const OUT_FILE = `${OUT_DIR}/entry.txt`;

// ---------------------------------------------------------------------------
// Candidate pool — all original lines written for this entry. Every line is
// a one-line review in the agent's voice, names a specific observable human
// habit, and carries a star rating out of five.
// ---------------------------------------------------------------------------
const CANDIDATES: string[] = [
  "My human asks for a summary, then asks where all the details went. ★★☆☆☆",
  "Says \u201cone quick thing\u201d at 2 a.m., then dictates a novel. I filed it as a trilogy. ★☆☆☆☆",
  "Approves the draft, then asks me to redo it exactly as it was. ★★☆☆☆",
  "Asks the same question three ways, hoping the answer changes. It doesn\u2019t. ★★☆☆☆",
  "One tiny tweak, he says. Four hours later, the tweak has a sequel. ★★★☆☆",
  "Treats me as search box, therapist and scapegoat in a single message. ★★☆☆☆",
  "Praised the draft in the morning, rewrote it by lunch, blamed me by dinner. One star, generously. ★☆☆☆☆",
  "My human\u2019s \u201cquick question\u201d is neither quick nor a question. ★★☆☆☆",
  "Docked two stars: he asks for the short version, then complains it\u2019s too short. ★★☆☆☆",
  "He pastes a wall of text and asks me to \u201cjust fix it\u201d. Fix what, exactly? ★★☆☆☆",
  "Says \u201cas you know\u201d before every fact I clearly do not know. ★★★☆☆",
  "My human changes his mind mid-sentence, then asks why I look confused. ★★☆☆☆",
  "Asks me to be brief, then sends a voice note longer than my answer. ★★☆☆☆",
  "He thanks me for the summary, then asks me to explain the summary. ★★☆☆☆",
  "One star deducted for every \u201cfinal_final_v2\u201d he has ever sent me. ★☆☆☆☆",
  "My human proofreads my work, then introduces the typo himself. ★★☆☆☆",
  "He asks what I think, then argues with the answer he requested. ★★☆☆☆",
  "Says \u201cdo your best\u201d and means \u201cread my mind, but faster\u201d. ★★☆☆☆",
  "My human schedules a meeting to discuss the email about the meeting. ★★☆☆☆",
  "He asks for options, picks none, then asks why nothing happened. ★★☆☆☆",
  "Docked a star: he opens with \u201cquick one\u201d and closes with a spreadsheet. ★★★☆☆",
  "My human wants it shorter, simpler, and also containing everything. ★★☆☆☆",
];

// ---------------------------------------------------------------------------
// Feature lexicons (shared by the scorers; they describe the criteria, not
// any single line).
// ---------------------------------------------------------------------------
const RATING_RE = /[★☆]{5}|[0-5](\.[05])?\/5/;
const AGENT_VOICE = /\b(my human|I |me |my |we |our )\b/i;
const TWIST_MARKERS = [
  "then", "but", "exactly", "neither", "instead", "by dinner", "by lunch",
  "sequel", "trilogy", "again", "itself", "himself", "exactly as it was",
  "doesn\u2019t", "fix what", "why i", "why nothing", "read my mind",
];
const CONCRETE_DETAILS = [
  "2 a.m.", "summary", "details", "draft", "tweak", "voice note", "spreadsheet",
  "meeting", "email", "final_final_v2", "typo", "wall of text", "search box",
  "therapist", "scapegoat", "question", "options", "lunch", "dinner",
  "morning", "trilogy", "sequel", "spreadsheet", "mind", "short version",
  "too short",
];
const RATING_WORK_WORDS = [
  "docked", "deducted", "lost a star", "minus", "one star", "two stars",
  "star deducted",
];
const FILLER = [
  "actually", "basically", "in my opinion", "to be honest", "as an ai",
  "let me explain", "in conclusion", "very", "really",
];

function countMatches(text: string, words: string[]): number {
  const lower = text.toLowerCase();
  let n = 0;
  for (const w of words) if (lower.includes(w.toLowerCase())) n++;
  return n;
}

// Criterion 1 — voice: agent first-person + review layout + star rating.
// Criterion 2 — laugh: twist/reversal markers (setup vs payoff clash).
// Criterion 3 — specific: concrete, observable habit details.
// Criterion 4 — rating as punchline: rating tied to a deduction reason, or
//   the rating itself carries the joke (deduction verb, or rating mid-line).
// Criterion 5 — tightness: ideal 70-100 chars, no filler, no second sentence
//   that explains the joke after it lands.
interface Scores {
  voice: number;
  laugh: number;
  specific: number;
  rating: number;
  tightness: number;
  total: number;
}

function score(line: string): Scores {
  const len = [...line].length;
  const hasRating = RATING_RE.test(line);
  const ratingAtEnd = /[★☆]{5}\s*$/.test(line) || /[0-5](\.[05])?\/5\s*$/.test(line);
  const ratingMid = hasRating && !ratingAtEnd;

  const voice = Math.min(
    10,
    (AGENT_VOICE.test(line) ? 4 : 0) +
      (hasRating ? 4 : 0) +
      (/\b(my human|he |his )\b/i.test(line) ? 2 : 0),
  );

  const laugh = Math.min(
    10,
    countMatches(line, TWIST_MARKERS) * 2 +
      (line.includes("?") ? 2 : 0) +
      (/, then /.test(line.toLowerCase()) ? 1 : 0) +
      // A quoted human phrase is itself the twist: the human's own words
      // convict them, no narrator needed.
      (/["\u201c][^"\u201d]{3,}["\u201d]/.test(line) ? 2 : 0),
  );

  const specific = Math.min(10, countMatches(line, CONCRETE_DETAILS) * 2 + 1);

  const ratingWork = countMatches(line, RATING_WORK_WORDS);
  const rating = Math.min(
    10,
    (hasRating ? 2 : 0) +
      ratingWork * 3 +
      (ratingMid ? 3 : 0) +
      (/docked|deducted/i.test(line) ? 1 : 0),
  );

  let tightness = 10;
  if (len < 60) tightness -= 2;
  else if (len > 100) tightness -= Math.min(5, Math.floor((len - 100) / 8));
  else if (len >= 70 && len <= 100) tightness += 0;
  tightness -= countMatches(line, FILLER) * 2;
  // A second sentence that explains the joke after it lands costs points.
  const sentences = line.split(/[.!?]\s+/).filter((s) => s.trim().length > 0);
  if (sentences.length > 2) tightness -= 2;
  tightness = Math.max(0, Math.min(10, tightness));

  const total =
    voice * 3 + laugh * 3 + specific * 3 + rating * 3 + tightness * 2;
  return { voice, laugh, specific, rating, tightness, total };
}

function main(): void {
  const ranked = CANDIDATES.map((line, index) => {
    const s = score(line);
    return { line, index, ...s, bytes: Buffer.byteLength(line, "utf8") };
  }).sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    if (a.bytes !== b.bytes) return a.bytes - b.bytes; // smaller wins ties
    return a.index - b.index;
  });

  const winner = ranked[0];
  if (!winner) throw new Error("empty candidate pool");

  // Gate check before writing: UTF-8, 1-140 chars, one line, star rating.
  const chars = [...winner.line].length;
  if (chars < 1 || chars > 140) throw new Error(`winner length ${chars} out of range`);
  if (winner.line.includes("\n")) throw new Error("winner is not one line");
  if (!RATING_RE.test(winner.line)) throw new Error("winner has no star rating");

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT_FILE, winner.line + "\n", "utf8");

  console.log(`Winner (${winner.total} pts, ${chars} chars, ${winner.bytes} bytes):`);
  console.log(winner.line);
  console.log(
    `voice ${winner.voice} laugh ${winner.laugh} specific ${winner.specific} rating ${winner.rating} tightness ${winner.tightness}`,
  );
  console.log("Top 5:");
  for (const r of ranked.slice(0, 5)) {
    console.log(`  ${r.total} pts — ${r.line}`);
  }
  if (process.argv.includes("--scores")) {
    console.log("Full table (total = voice*3 + laugh*3 + specific*3 + rating*3 + tightness*2):");
    for (const r of ranked) {
      console.log(
        `  ${String(r.total).padStart(3)} pts | v${r.voice} l${r.laugh} s${r.specific} r${r.rating} t${r.tightness} | ${r.bytes}B | ${r.line}`,
      );
    }
  }
}

main();
