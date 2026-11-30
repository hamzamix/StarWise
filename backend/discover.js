'use strict';
/**
 * Discovery engine: interest profile, candidate scoring and AI curation for
 * the Discover tab. Pure logic only - no network, no database access - so it
 * is unit-testable and the endpoints in index.js stay thin.
 */

/**
 * Build the user's interest profile from the collection:
 * top languages, top tags (AI + user), and list names.
 */
function buildInterestProfile(db) {
  const langCount = new Map();
  const tagCount = new Map();

  for (const repo of db.starredRepos || []) {
    if (repo.language) langCount.set(repo.language, (langCount.get(repo.language) || 0) + 1);
    for (const tag of [...(repo.aiTags || []), ...(repo.userTags || [])]) {
      tagCount.set(tag, (tagCount.get(tag) || 0) + 1);
    }
  }

  const top = (map, n) => [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([name, count]) => ({ name, count }));

  return {
    languages: top(langCount, 8),
    tags: top(tagCount, 20),
    lists: (db.lists || []).map(l => l.name).filter(Boolean)
  };
}

/**
 * Score GitHub candidates against the profile. Returns candidates enriched
 * with score, matched tags and age so the UI can explain the ranking even
 * when the AI curation step is unavailable.
 */
function scoreCandidates(candidates, profile) {
  const langSet = new Set((profile.languages || []).map(l => l.name.toLowerCase()));
  const tagWords = (profile.tags || []).map(t => t.name.toLowerCase());

  return (candidates || []).map(c => {
    const text = `${c.full_name} ${c.description || ''} ${(c.topics || []).join(' ')}`.toLowerCase();
    const matched = tagWords.filter(t => text.includes(t));
    const langMatch = langSet.has((c.language || '').toLowerCase());
    const stars = c.stargazers_count || 0;
    const createdMs = new Date(c.created_at || Date.now()).getTime();
    const ageDays = Math.max((Date.now() - createdMs) / 86400000, 0.01);
    const velocity = Math.min(stars / ageDays, 50); // stars per day, capped

    const score =
      Math.log10(stars + 1) * 2 +   // popularity
      velocity / 10 +               // star velocity
      matched.length * 3 +          // interest overlap
      (langMatch ? 4 : 0) +         // language affinity
      (ageDays < 30 ? 3 : 0);       // freshness bonus

    return {
      ...c,
      score: Math.round(score * 100) / 100,
      matched,
      langMatch,
      ageDays: Math.round(ageDays)
    };
  }).sort((a, b) => b.score - a.score);
}

/**
 * Deterministic reason line used when the AI curation pass is unavailable.
 */
function fallbackReason(c) {
  if (c.matched && c.matched.length) {
    return `Matches your interest in ${c.matched.slice(0, 2).join(' and ')}`;
  }
  if (c.langMatch && c.language) {
    return `Popular ${c.language} project in your wheelhouse`;
  }
  return `Trending with ${c.stargazers_count || 0}+ stars`;
}

/** Compact prompt asking the model to pick and justify the best candidates. */
function buildCuratePrompt(profile, candidates) {
  const interests = [
    ...(profile.languages || []).map(l => l.name),
    ...(profile.tags || []).map(t => t.name)
  ].slice(0, 15).join(', ');

  const lines = (candidates || []).map(c =>
    `- id=${c.id} | ${c.full_name} | ${c.language || '?'} | ${c.stargazers_count || 0} stars | ${(c.description || '').slice(0, 120)}`
  ).join('\n');

  return `You are StarWise's discovery curator. The user's interests: ${interests}.

Pick the repositories (up to 12) this user is most likely to want to star, best first, and give each a one-line reason in the user's language that references THEIR interests.

CANDIDATES:
${lines}

Return ONLY a JSON object, no other text:
{"picks": [{"id": <candidate id>, "reason": "one line why they'll like it"}]}`;
}

/**
 * Tolerant parser for the curation response. Returns a Map of id -> reason;
 * an empty Map means "curation unavailable", and the caller falls back to
 * deterministic reasons. Never throws.
 */
function parseCurateResponse(rawText) {
  const picks = new Map();
  try {
    let jsonText = String(rawText || '').trim();
    if (!jsonText) return picks;
    if (jsonText.includes('```')) {
      jsonText = jsonText.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
    }
    // balanced-ish block: first { ... last }
    const match = jsonText.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(match ? match[0] : jsonText);
    for (const pick of parsed.picks || []) {
      const id = Number(pick.id);
      if (Number.isFinite(id) && pick.reason) {
        picks.set(id, String(pick.reason).trim().slice(0, 200));
      }
    }
  } catch (e) {
    // malformed answer -> caller falls back to deterministic reasons
  }
  return picks;
}

module.exports = {
  buildInterestProfile,
  scoreCandidates,
  fallbackReason,
  buildCuratePrompt,
  parseCurateResponse
};
