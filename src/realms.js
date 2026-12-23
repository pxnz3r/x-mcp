/**
 * Sorts people into nine buckets from what X shows about them. A person can sit in several, with weights.
 * Words in the bio count most, then who they keep company with. data/people-labels.json overrides both.
 */
export const REALMS = [
  { id: 'design', name: 'designers', note: 'product, brand and interface design' },
  { id: 'craft', name: 'design engineers', note: 'people who design in code' },
  { id: 'image', name: 'image makers', note: 'shaders, 3D, motion and art' },
  { id: 'studio', name: 'studios', note: 'agencies, awards and curators of good work' },
  { id: 'tools', name: 'software', note: 'apps, dev tools and the people building them' },
  { id: 'ai', name: 'ai', note: 'labs, models, agents and researchers' },
  { id: 'trade', name: 'traders', note: 'charts, order flow, options and quants' },
  { id: 'chain', name: 'crypto projects', note: 'protocols, exchanges and their teams' },
  { id: 'degen', name: 'web3 people', note: 'callers, collectors, degens and alpha groups' },
];

const RULES = {
  design: [
    [/\b(product|brand|ui|ux|ui\/ux|graphic|visual|interface|staff|senior|lead|founding|freelance|principal) design/i, 4],
    [/\bdesigner\b|\bdesigning\b|dise[ñn]ador|デザイナー/i, 3],
    [/\bdesign\b|\bfigma\b|\btypograph|\bicons?\b|\bbranding\b|\bux\b/i, 2],
  ],
  craft: [
    [/design engineer|creative develop|creative technolog|design[- ]?engineering|フロントエンド|front-?end/i, 5],
    [/\bcomponents?\b|\bweb animation|\bgsap\b|\bframer\b|\bwebflow\b|\binteractive\b|creative cod|\bcss\b|\binteraction/i, 2.5],
    [/\bcrafting\b|\bcraft\b|\bwebsites?\b|\bprototyp/i, 1.2],
  ],
  image: [
    [/\bshaders?\b|\bwebgl\b|\bwebgpu\b|three\.?js|\bblender\b|\b3d\b|\bvfx\b|\bglsl\b|\bhoudini\b|touchdesigner/i, 4],
    [/\banimat(or|ion)|\bmotion (design|graphic)|\bartist\b|\billustrat|\bgame ?dev|\bgraphics\b|cinema|filmmak|\bvideo\b/i, 3],
    [/\bart\b|\bgenerative\b|\bvisuals?\b|\bgames?\b|\bphotograph/i, 1.5],
  ],
  studio: [
    [/\bstudio\b|\bagency\b|\bcollective\b|\bawwwards?\b|\bawards?\b/i, 3.5],
    [/\bcurat|\binspiration\b|\bgallery\b|\bshowcase\b|\bblog\b|\bmagazine\b/i, 2.5],
  ],
  tools: [
    [/\bdeveloper tool|\bopen ?source\b|\bframework\b|\bide\b|\bsdk\b|\bterminal for\b|\bdatabase\b|\blibrary\b|\bcli\b|\brust\b|\btypescript\b/i, 3],
    [/\bsoftware\b|\bapps?\b|\bplatform\b|\bengineer\b|\bdeveloper\b|\bmac\b|\bios\b|\bcode\b|\bsaas\b|\bfounder\b|\bbuild(ing|er)?\b/i, 1.5],
  ],
  ai: [
    [/\bai lab\b|\bllms?\b|\bagi\b|\bagents?\b|\bagentic\b|machine learning|deep ?learning|\bml\b|\bworld models?\b|\bmodels?\b.*\b(frontier|open)|\bclaude\b|\bopenai\b|\banthropic\b|deepmind|\bgemini\b/i, 3.5],
    [/\bai\b|artificial intelligence|\bresearch(er)?\b|\brobot/i, 2.2],
  ],
  trade: [
    [/\btrad(er|ers|ing|ooor|oor)\b|order ?flow|\bfutures\b|\boptions\b|\bvolatility\b|\bvol\b|\bquant|\bhft\b|market mak|\bstatarb\b|\bmacro\b|\bscalp/i, 4],
    [/\bcharts?\b|\bmarkets?\b|\binvest|\bstocks?\b|\bhedge\b|technical analysis|\bspx\b|\bequit/i, 2],
  ],
  chain: [
    [/\bprotocol\b|\bon-?chain\b|\bperps?\b|\bdex\b|\blayer ?[12]\b|\bl[12]\b|\brollup|\btokeni|\bprediction market|\bhyperliquid\b|\bsolana\b|\bethereum\b|\bpolymarket\b|\bexchange\b/i, 3],
    [/\bdefi\b|\bblockchain\b|\bweb3\b|\bcrypto\b|\bbacked by\b/i, 2],
  ],
  degen: [
    [/\balpha\b|\bdegen|\bairdrop|\bnfts?\b|\bcalls\b|\bmemecoin|\bnfa\b|\bkol\b|\bgems?\b|\bdao\b|\bon-?chain sleuth|\bwhale|\bngmi\b|\bbtc\b|\bbitcoin\b/i, 3.5],
    [/\bcrypto\b|\bweb3\b|\bdefi\b|t\.me\/|\btelegram\b|\bdiscord\b|\$[A-Z]{2,6}\b/i, 2],
  ],
};

const CATEGORY = [
  [/designer/i, 'design', 3],
  [/artist|photograph|film|game/i, 'image', 2.5],
  [/software|technology|science|developer|app/i, 'tools', 1.5],
  [/financ|invest|trad/i, 'trade', 2.5],
  [/blockchain|crypto/i, 'chain', 3],
];

const ORG_LEANING = { tools: 1.6, ai: 1.3, chain: 1.6, studio: 1.4 };
const PERSON_LEANING = { degen: 1.3, design: 1.1 };

function fromWords(person, posts) {
  const score = {};
  const add = (realm, value) => {
    score[realm] = (score[realm] ?? 0) + value;
  };
  const about = `${person.name} ${person.bio} ${person.siteLabel ?? ''}`;
  const recent = posts.map((post) => post.text).join(' ');
  for (const [realm, rules] of Object.entries(RULES)) {
    for (const [pattern, value] of rules) {
      if (pattern.test(about)) add(realm, value);
      if (pattern.test(recent)) add(realm, value * 0.25);
    }
  }
  for (const [pattern, realm, value] of CATEGORY) if (person.category && pattern.test(person.category)) add(realm, value);
  const leaning = person.kind === 'org' ? ORG_LEANING : PERSON_LEANING;
  for (const [realm, factor] of Object.entries(leaning)) if (score[realm]) score[realm] *= factor;
  return score;
}

function normalize(score, { floor = 0.3, keep = 3 } = {}) {
  const rows = Object.entries(score).filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return [];
  const top = rows[0][1];
  return rows.filter(([, value]) => value >= top * floor).slice(0, keep).map(([realm, value]) => [realm, Math.round((value / top) * 100) / 100]);
}

/** Returns { id: [[realm, weight], ...] }, strongest first. `neighbours(id)` gives [[otherId, weight], ...]. */
export function sortPeople(store, labels, neighbours) {
  const known = new Set(REALMS.map((realm) => realm.id));
  const words = {};
  for (const id of store.order) words[id] = fromWords(store.people[id], store.talk[id]?.posts ?? []);

  const out = {};
  for (const [place, id] of store.order.entries()) {
    const label = labels[id]?.realms;
    const given = Object.fromEntries(Object.entries(label ?? {}).filter(([realm, weight]) => known.has(realm) && weight > 0));
    if (Object.keys(given).length) {
      out[id] = normalize(given, { floor: 0.2 });
      continue;
    }
    const score = { ...words[id] };
    const company = {};
    let total = 0;
    for (const [other, weight] of neighbours(id)) {
      const best = normalize(words[other] ?? {}, { keep: 1 })[0];
      if (!best) continue;
      company[best[0]] = (company[best[0]] ?? 0) + weight;
      total += weight;
    }
    if (total) for (const [realm, weight] of Object.entries(company)) score[realm] = (score[realm] ?? 0) + (weight / total) * 2.5;
    let rows = normalize(score);
    // nothing written, nobody in common: the people followed just before and after are the best guess left
    for (let reach = 1; !rows.length && reach < store.order.length; reach += 1) {
      const near = [store.order[place - reach], store.order[place + reach]].filter(Boolean);
      for (const other of near) if (!rows.length) rows = normalize(words[other], { keep: 1 });
    }
    out[id] = rows.length ? rows : [['tools', 1]];
  }
  return out;
}
