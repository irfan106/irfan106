// Draws the contribution snake and the trophies from live GitHub numbers.
// Run by .github/workflows/activity.yml, or locally with GITHUB_TOKEN set.
import { readFileSync, writeFileSync } from "node:fs";

const LOGIN = "irfan106";
const icons = JSON.parse(readFileSync(new URL("icons.json", import.meta.url)));
const save = (path, svg) => writeFileSync(new URL(`../assets/${path}.svg`, import.meta.url), `${svg}\n`);

const query = async (text) => {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: text }),
  });
  const { data, errors } = await response.json();
  if (!data || errors) throw new Error(`GitHub API ${response.status}: ${JSON.stringify(errors)}`);
  return data.user;
};

// ─── Data ───────────────────────────────────────────────────
const user = await query(`{ user(login: "${LOGIN}") {
  createdAt
  repositories(privacy: PUBLIC, isFork: false, ownerAffiliations: OWNER) { totalCount }
  contributionsCollection {
    contributionCalendar { totalContributions weeks { contributionDays { weekday contributionLevel } } }
  }
} }`);
const lastYear = user.contributionsCollection.contributionCalendar;
const firstYear = new Date(user.createdAt).getUTCFullYear();
const yearNumbers = Array.from({ length: new Date().getUTCFullYear() - firstYear + 1 }, (_, index) => firstYear + index);
const history = await query(`{ user(login: "${LOGIN}") { ${yearNumbers
  .map(
    (year) => `y${year}: contributionsCollection(from: "${year}-01-01T00:00:00Z", to: "${year}-12-31T23:59:59Z") {
      contributionCalendar { totalContributions weeks { contributionDays { contributionCount } } }
    }`,
  )
  .join(" ")} } }`);
const years = yearNumbers.map((year) => history[`y${year}`].contributionCalendar);
const total = years.reduce((sum, { totalContributions }) => sum + totalContributions, 0);

let longestStreak = 0;
let streak = 0;
for (const day of years.flatMap(({ weeks }) => weeks.flatMap((week) => week.contributionDays))) {
  streak = day.contributionCount ? streak + 1 : 0;
  longestStreak = Math.max(longestStreak, streak);
}

// ─── Snake ──────────────────────────────────────────────────
const LEVELS = ["NONE", "FIRST_QUARTILE", "SECOND_QUARTILE", "THIRD_QUARTILE", "FOURTH_QUARTILE"];
const PITCH = 15;
const CELL = 12;
const PADDING = 18;
const LENGTH = 5;
const STEP_SECONDS = 0.09;
const columns = lastYear.weeks.length;
const key = (x, y) => `${x},${y}`;
const cells = lastYear.weeks.flatMap((week, x) =>
  week.contributionDays.map((day) => ({ x, y: day.weekday, level: LEVELS.indexOf(day.contributionLevel) })),
);
const active = cells.filter((cell) => cell.level);

const open = new Set(cells.map((cell) => key(cell.x, cell.y)));

// Shortest way to the closest target. It avoids the body, unless the snake has boxed itself in.
const findRoute = (path, targets, avoid = LENGTH) => {
  const seen = new Set(path.slice(-avoid).map(([x, y]) => key(x, y)));
  const queue = [{ at: path.at(-1) }];
  for (const node of queue) {
    const [x, y] = node.at;
    if (targets.has(key(x, y))) {
      const route = [];
      for (let step = node; step.from; step = step.from) route.unshift(step.at);
      return route;
    }
    for (const [nextX, nextY] of [[x, y + 1], [x, y - 1], [x - 1, y], [x + 1, y]]) {
      if (!open.has(key(nextX, nextY)) || seen.has(key(nextX, nextY))) continue;
      seen.add(key(nextX, nextY));
      queue.push({ at: [nextX, nextY], from: node });
    }
  }
  return avoid > 1 ? findRoute(path, targets, avoid - 1) : null;
};

const outside = LENGTH + 2;
const startRow = 3;
const path = Array.from({ length: outside + 2 }, (_, index) => [index - outside, startRow]);
const food = new Set(active.map((cell) => key(cell.x, cell.y)));
const eatenAt = new Map();
path.forEach(([x, y], step) => food.delete(key(x, y)) && eatenAt.set(key(x, y), step));
const visit = ([x, y]) => {
  path.push([x, y]);
  if (food.delete(key(x, y))) eatenAt.set(key(x, y), path.length - 1);
};
for (let route = findRoute(path, food); route; route = findRoute(path, food)) route.forEach(visit);
const [exitX, exitY] = path.at(-1);
for (let x = exitX + 1; x <= columns + outside; x += 1) visit([x, exitY]);

const steps = path.length - 1;
const seconds = steps * STEP_SECONDS;
const percent = (step) => `${+((step / steps) * 100).toFixed(3)}%`;
const isCorner = (index) => {
  const [before, here, after] = [path[index - 1], path[index], path[index + 1]];
  return !before || !after || after[0] - here[0] !== here[0] - before[0] || after[1] - here[1] !== here[1] - before[1];
};
const moves = path
  .map(([x, y], index) => isCorner(index) && `${percent(index)}{transform:translate(${x * PITCH}px,${y * PITCH}px)}`)
  .filter(Boolean)
  .join("");

const width = columns * PITCH - (PITCH - CELL) + PADDING * 2;
const height = 7 * PITCH - (PITCH - CELL) + PADDING * 2;
save(
  "snake",
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${lastYear.totalContributions.toLocaleString("en-US")} GitHub contributions in the last year">
<style>
svg{--p:#0d1117;--b:#30363d;--c0:#1a212a;--c1:#0e4a22;--c2:#1f7a35;--c3:#2ea043;--c4:#56d364;--s:#f0f6fc}
@media(prefers-color-scheme:light){svg{--p:#fff;--b:#d1d9e0;--c0:#eff2f5;--c1:#aceebb;--c2:#4ac26b;--c3:#2da44e;--c4:#116329;--s:#1f2328}}
.p{fill:var(--p);stroke:var(--b)}${[0, 1, 2, 3, 4].map((level) => `.c${level}{fill:var(--c${level})}`).join("")}
.s{fill:var(--s);animation:m ${seconds.toFixed(2)}s linear infinite}
g rect{animation-duration:${seconds.toFixed(2)}s;animation-iteration-count:infinite}
@keyframes m{${moves}}
${active
  .map(({ x, y, level }, index) => {
    const at = eatenAt.get(key(x, y));
    return at === undefined ? "" : `@keyframes e${index}{0%,${percent(at - 0.5)}{fill:var(--c${level})}${percent(at)},98%{fill:var(--c0)}}#e${index}{animation-name:e${index}}`;
  })
  .join("\n")}
@media(prefers-reduced-motion:reduce){g rect{animation:none!important}.s{display:none}}
</style>
<rect class="p" x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="10"/>
<g transform="translate(${PADDING} ${PADDING})">
${cells
  .filter((cell) => !cell.level)
  .map((cell) => `<rect class="c0" x="${cell.x * PITCH}" y="${cell.y * PITCH}" width="${CELL}" height="${CELL}" rx="2.5"/>`)
  .join("")}
${active
  .map((cell, index) => `<rect id="e${index}" class="c${cell.level}" x="${cell.x * PITCH}" y="${cell.y * PITCH}" width="${CELL}" height="${CELL}" rx="2.5"/>`)
  .join("")}
${Array.from({ length: LENGTH }, (_, index) => {
  const size = +(13 - index * 1.4).toFixed(1);
  const offset = +((CELL - size) / 2).toFixed(2);
  return `<rect class="s" x="${offset}" y="${offset}" width="${size}" height="${size}" rx="${+(size / 3).toFixed(1)}" style="animation-delay:${(index * STEP_SECONDS - seconds).toFixed(3)}s"/>`;
}).join("")}
</g></svg>`,
);

// ─── Trophies ───────────────────────────────────────────────
const TONES = { gold: ["#e3b341", "#9a6700"], silver: ["#b7c0ca", "#6e7781"], green: ["#3fb950", "#1a7f37"] };
const trophies = [
  { icon: "trophy", tone: "gold", value: "Winner", label: "Hackathon 2024" },
  { icon: "medal", tone: "silver", value: "Runner-up", label: "AI Hackathon 2025" },
  { icon: "code", tone: "green", value: "1,000+", label: "coding problems" },
  { icon: "graph", tone: "green", value: total.toLocaleString("en-US"), label: "total contributions" },
  { icon: "flame", tone: "green", value: `${longestStreak} days`, label: "longest streak" },
  { icon: "repo", tone: "green", value: user.repositories.totalCount, label: "public repos" },
];
const TILE_HEIGHT = 124;
const drawTrophies = (path, columnCount, sheetWidth, gap) => {
  const tileWidth = (sheetWidth - gap * (columnCount - 1)) / columnCount;
  const rowCount = Math.ceil(trophies.length / columnCount);
  const sheetHeight = rowCount * TILE_HEIGHT + (rowCount - 1) * gap;
  const middle = tileWidth / 2;
  save(
    path,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetWidth}" height="${sheetHeight}" viewBox="0 0 ${sheetWidth} ${sheetHeight}" role="img" aria-label="${trophies.map(({ value, label }) => `${value} ${label}`).join(", ")}">
<style>.t{fill:#161b22;stroke:#30363d}text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;text-anchor:middle}.v{fill:#f0f6fc;font-size:20px;font-weight:700}.l{fill:#9198a1;font-size:11.5px}${Object.entries(TONES).map(([tone, [dark]]) => `.${tone}{color:${dark};fill:${dark}}`).join("")}
@media(prefers-color-scheme:light){.t{fill:#f6f8fa;stroke:#d1d9e0}.v{fill:#1f2328}.l{fill:#59636e}${Object.entries(TONES).map(([tone, [, light]]) => `.${tone}{color:${light};fill:${light}}`).join("")}}</style>
${trophies
  .map(({ icon, tone, value, label }, index) => {
    const x = (index % columnCount) * (tileWidth + gap);
    const y = Math.floor(index / columnCount) * (TILE_HEIGHT + gap);
    return `<g transform="translate(${x} ${y})"><rect class="t" x=".5" y=".5" width="${tileWidth - 1}" height="${TILE_HEIGHT - 1}" rx="10"/><svg class="${tone}" x="${middle - 18}" y="14" width="36" height="36" viewBox="${icons[icon].box}">${icons[icon].body}</svg><text class="v" x="${middle}" y="80">${value}</text><text class="l" x="${middle}" y="102">${label}</text></g>`;
  })
  .join("\n")}
</svg>`,
  );
};
drawTrophies("trophies", 6, 831, 9);
drawTrophies("trophies-mobile", 2, 308, 8);
