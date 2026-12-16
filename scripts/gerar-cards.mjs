#!/usr/bin/env node
/**
 * Gera os cards de estatísticas do perfil como SVG, sem serviço de terceiros.
 * Roda na GitHub Action (.github/workflows/cards.yml) uma vez por dia.
 *
 * Uso: GITHUB_TOKEN=... node scripts/gerar-cards.mjs <usuario> [nome de exibição]
 */
import { mkdirSync, writeFileSync } from 'node:fs';

const LANGUAGE_COLORS = {
  TypeScript: '#3178c6', JavaScript: '#f1e05a', Python: '#3572A5', HTML: '#e34c26', CSS: '#663399',
  Shell: '#89e051', Dockerfile: '#384d54', PLpgSQL: '#336790', SQL: '#e38c00', Java: '#b07219',
  'C#': '#178600', Go: '#00ADD8', PHP: '#4F5D95', Ruby: '#701516', Kotlin: '#A97BFF', Dart: '#00B4AB',
  Vue: '#41b883', GDScript: '#355570', 'Jupyter Notebook': '#DA5B0B', Batchfile: '#C1F12E',
};
const IGNORED_LANGUAGES = new Set(['Jupyter Notebook', 'Batchfile', 'Procfile', 'Makefile']);

const THEME = {
  bg: '#0d1117', border: '#30363d', title: '#58a6ff', text: '#c9d1d9', muted: '#8b949e', icon: '#79c0ff', ring: '#58a6ff',
};

const escapeXml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

// ---------- Nota (mesmo método do github-readme-stats) ----------
const exponentialCdf = (x) => 1 - 2 ** -x;
const logNormalCdf = (x) => x / (1 + x);

export function calculateRank({ commits, prs, issues, reviews = 0, stars, followers }) {
  const w = { commits: 2, prs: 3, issues: 1, reviews: 1, stars: 4, followers: 1 };
  const median = { commits: 250, prs: 50, issues: 25, reviews: 2, stars: 50, followers: 10 };
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  const score =
    w.commits * exponentialCdf(commits / median.commits) +
    w.prs * exponentialCdf(prs / median.prs) +
    w.issues * exponentialCdf(issues / median.issues) +
    w.reviews * exponentialCdf(reviews / median.reviews) +
    w.stars * logNormalCdf(stars / median.stars) +
    w.followers * logNormalCdf(followers / median.followers);
  const percentile = (1 - score / total) * 100;
  const thresholds = [1, 12.5, 25, 37.5, 50, 62.5, 75, 87.5, 100];
  const levels = ['S', 'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C'];
  return { level: levels[thresholds.findIndex((t) => percentile <= t)], percentile };
}

// ---------- Coleta ----------
async function gh(path, token) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'gerar-cards', ...(token && { Authorization: `Bearer ${token}` }) },
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status} em ${path}: ${await res.text()}`);
  return res.json();
}

export async function collect(user, token) {
  const profile = await gh(`/users/${user}`, token);
  const repos = (await gh(`/users/${user}/repos?per_page=100&type=owner`, token)).filter((r) => !r.fork && !r.private);

  const languages = {};
  for (const repo of repos) {
    const langs = await gh(`/repos/${user}/${repo.name}/languages`, token);
    for (const [lang, bytes] of Object.entries(langs)) {
      if (!IGNORED_LANGUAGES.has(lang)) languages[lang] = (languages[lang] ?? 0) + bytes;
    }
  }

  const count = async (q) => (await gh(`/search/issues?q=${encodeURIComponent(q)}&per_page=100`, token)).total_count;
  const commits = (await gh(`/search/commits?q=${encodeURIComponent(`author:${user}`)}&per_page=1`, token)).total_count;
  const prSearch = await gh(`/search/issues?q=${encodeURIComponent(`author:${user} type:pr`)}&per_page=100`, token);
  const contributedTo = new Set(
    prSearch.items.map((i) => i.repository_url).filter((u) => !u.toLowerCase().includes(`/repos/${user.toLowerCase()}/`)),
  ).size;

  return {
    name: profile.name || user,
    stars: repos.reduce((sum, r) => sum + r.stargazers_count, 0),
    commits,
    prs: prSearch.total_count,
    issues: await count(`author:${user} type:issue`),
    contributedTo,
    followers: profile.followers,
    languages,
  };
}

// ---------- Desenho ----------
const ICONS = {
  star: 'M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.75.75 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z',
  commit: 'M11.93 8.5a4.002 4.002 0 0 1-7.86 0H.75a.75.75 0 0 1 0-1.5h3.32a4.002 4.002 0 0 1 7.86 0h3.32a.75.75 0 0 1 0 1.5Zm-1.43-.75a2.5 2.5 0 1 0-5 0 2.5 2.5 0 0 0 5 0Z',
  pr: 'M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25Zm5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354Z',
  issue: 'M8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Z',
  repo: 'M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 1 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5Zm10.5-1h-8a1 1 0 0 0-1 1v6.708A2.486 2.486 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.087a.249.249 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z',
};

const FONT = "font-family=\"'Segoe UI', Ubuntu, 'Helvetica Neue', Sans-Serif\"";

function frame(width, height, title, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="t">
  <title id="t">${escapeXml(title)}</title>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="6" fill="${THEME.bg}" stroke="${THEME.border}"/>
  <text x="25" y="35" ${FONT} font-size="18" font-weight="600" fill="${THEME.title}">${escapeXml(title)}</text>
${body}
</svg>
`;
}

export function renderStats(data) {
  const rank = calculateRank(data);
  const rows = [
    ['star', 'Total de estrelas', data.stars],
    ['commit', 'Total de commits', data.commits],
    ['pr', 'Total de PRs', data.prs],
    ['issue', 'Total de issues', data.issues],
    ['repo', 'Contribuiu para (outros repos)', data.contributedTo],
  ];
  const body = rows
    .map(([icon, label, value], i) => {
      const y = 70 + i * 26;
      return `  <g transform="translate(25 ${y - 12})"><path fill="${THEME.icon}" d="${ICONS[icon]}"/></g>
  <text x="50" y="${y}" ${FONT} font-size="14" font-weight="600" fill="${THEME.text}">${label}:</text>
  <text x="280" y="${y}" ${FONT} font-size="14" font-weight="700" fill="${THEME.text}">${value}</text>`;
    })
    .join('\n');

  const r = 40;
  const circumference = 2 * Math.PI * r;
  const progress = Math.max(0, Math.min(100, 100 - rank.percentile));
  const ring = `  <g transform="translate(400 98)">
    <circle r="${r}" fill="none" stroke="${THEME.ring}" stroke-opacity="0.2" stroke-width="6"/>
    <circle r="${r}" fill="none" stroke="${THEME.ring}" stroke-width="6" stroke-linecap="round"
      stroke-dasharray="${circumference.toFixed(2)}" stroke-dashoffset="${(circumference * (1 - progress / 100)).toFixed(2)}" transform="rotate(-90)"/>
    <text y="9" text-anchor="middle" ${FONT} font-size="26" font-weight="800" fill="${THEME.text}">${rank.level}</text>
  </g>`;

  return frame(467, 195, `Estatísticas do GitHub de ${data.name}`, `${body}\n${ring}`);
}

export function renderLanguages(languages) {
  const total = Object.values(languages).reduce((a, b) => a + b, 0) || 1;
  const top = Object.entries(languages)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 8)
    .map(([lang, bytes]) => ({ lang, pct: (bytes / total) * 100, color: LANGUAGE_COLORS[lang] ?? '#8b949e' }));

  // Barra empilhada no topo, como no card do GitHub
  let x = 25;
  const barWidth = 300;
  const bar = top
    .map(({ pct, color }) => {
      const w = Math.max(2, (pct / 100) * barWidth);
      const seg = `  <rect x="${x.toFixed(1)}" y="52" width="${w.toFixed(1)}" height="8" fill="${color}"/>`;
      x += w;
      return seg;
    })
    .join('\n');

  const items = top
    .map(({ lang, pct, color }, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const ix = 25 + col * 160;
      const iy = 88 + row * 25;
      return `  <circle cx="${ix + 5}" cy="${iy - 4}" r="5" fill="${color}"/>
  <text x="${ix + 16}" y="${iy}" ${FONT} font-size="12" fill="${THEME.text}">${escapeXml(lang)} <tspan fill="${THEME.muted}">${pct.toFixed(1)}%</tspan></text>`;
    })
    .join('\n');

  const clip = `  <clipPath id="barra"><rect x="25" y="52" width="${barWidth}" height="8" rx="4"/></clipPath>\n  <g clip-path="url(#barra)">\n${bar}\n  </g>`;
  return frame(350, 195, 'Linguagens mais usadas', `${clip}\n${items}`);
}

// ---------- Execução ----------
if (import.meta.url === `file://${process.argv[1]}`) {
  const [user, displayName] = process.argv.slice(2);
  if (!user) {
    console.error('Uso: node scripts/gerar-cards.mjs <usuario> [nome]');
    process.exit(1);
  }
  const data = await collect(user, process.env.GITHUB_TOKEN);
  if (displayName) data.name = displayName;
  mkdirSync('assets', { recursive: true });
  writeFileSync('assets/estatisticas.svg', renderStats(data));
  writeFileSync('assets/linguagens.svg', renderLanguages(data.languages));
  writeFileSync('assets/dados.json', `${JSON.stringify(data, null, 2)}\n`);
  console.log(`Cards gerados: nota ${calculateRank(data).level}`, data);
}
