/**
 * Discovery engine unit tests (backend/discover.js) - pure logic, no network.
 *
 * Run with:  node test-discover.js
 */
const {
  buildInterestProfile,
  scoreCandidates,
  fallbackReason,
  buildCuratePrompt,
  parseCurateResponse
} = require('./discover');

let failures = 0;
function check(label, condition, detail = '') {
  if (condition) console.log(`  ✅ ${label}`);
  else { failures++; console.error(`  ❌ ${label}${detail ? ` — ${detail}` : ''}`); }
}

const fixtureDb = {
  starredRepos: [
    { id: 1, language: 'TypeScript', aiTags: ['react', 'ui'], userTags: ['favorite'] },
    { id: 2, language: 'TypeScript', aiTags: ['react', 'state-management'], userTags: [] },
    { id: 3, language: 'Python', aiTags: ['ai', 'llm'], userTags: [] },
    { id: 4, language: 'Python', aiTags: ['ai'], userTags: [] },
    { id: 5, language: 'Python', aiTags: ['ai'], userTags: [] }
  ],
  lists: [{ id: 'l1', name: 'AI Tools' }, { id: 'l2', name: 'Frontend' }]
};

console.log('🧪 Discovery engine tests\n');

console.log('Test 1: interest profile');
const profile = buildInterestProfile(fixtureDb);
check('top language first (Python, 3 repos)', profile.languages[0].name === 'Python' && profile.languages[0].count === 3,
  JSON.stringify(profile.languages));
check('top tag first (ai, 3 repos)', profile.tags[0].name === 'ai' && profile.tags[0].count === 3,
  JSON.stringify(profile.tags.slice(0, 3)));
check('user tags counted', profile.tags.some(t => t.name === 'favorite'));
check('list names included', profile.lists.includes('AI Tools') && profile.lists.includes('Frontend'));

console.log('\nTest 2: candidate scoring');
const candidates = scoreCandidates([
  { id: 10, full_name: 'a/ai-tool', description: 'an ai llm tool', language: 'Python', stargazers_count: 1000, topics: [], created_at: new Date().toISOString() },
  { id: 11, full_name: 'b/random', description: 'something else', language: 'Rust', stargazers_count: 5000, topics: [], created_at: new Date(Date.now() - 400 * 86400000).toISOString() },
  { id: 12, full_name: 'c/react-lib', description: 'react ui library', language: 'TypeScript', stargazers_count: 200, topics: ['react'], created_at: new Date().toISOString() }
], profile);
check('interest match ranks first', candidates[0].id === 10,
  JSON.stringify(candidates.map(c => `${c.id}:${c.score}`)));
check('matched tags recorded', candidates.find(c => c.id === 10).matched.includes('ai'));
check('language affinity recorded', candidates.find(c => c.id === 12).langMatch === true);
check('older repo ranks below fresh interest matches despite stars', candidates[candidates.length - 1].id === 11);

console.log('\nTest 3: fallback reasons');
const matched = candidates.find(c => c.id === 10);
check('fallback mentions matched interest', fallbackReason(matched).includes('ai'), fallbackReason(matched));
check('fallback never empty', candidates.every(c => fallbackReason(c).length > 0));

console.log('\nTest 4: curation prompt');
const prompt = buildCuratePrompt(profile, candidates);
check('prompt lists every candidate', candidates.every(c => prompt.includes(c.full_name)));
check('prompt states interests', prompt.includes('Python') && prompt.includes('react'));
check('prompt demands JSON', prompt.includes('{"picks"'));

console.log('\nTest 5: tolerant curation parse');
const p1 = parseCurateResponse('{"picks": [{"id": 10, "reason": "matches your AI interests"}]}');
check('plain JSON parsed', p1.get(10) === 'matches your AI interests');
const p2 = parseCurateResponse('Here are my picks:\n```json\n{"picks": [{"id": 11, "reason": "great tooling"}]}\n```\nEnjoy!');
check('fenced JSON with prose parsed', p2.get(11) === 'great tooling');
const p3 = parseCurateResponse('total garbage, not json at all');
check('garbage returns empty map (fallback kicks in)', p3.size === 0);
const p4 = parseCurateResponse('{"picks": [{"id": "12", "reason": "string id coerced"}]}');
check('string ids coerced to numbers', p4.get(12) === 'string id coerced');
const p5 = parseCurateResponse('');
check('empty input safe', p5.size === 0);

console.log(`\n${failures === 0 ? '🎉 All tests passed!' : `💥 ${failures} test(s) failed.`}\n`);
process.exit(failures === 0 ? 0 : 1);
