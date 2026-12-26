// Draws the contribution graph and the trophies from live GitHub numbers.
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

// ─── False Floor ────────────────────────────────────────────
// The contribution graph as a floor from the game False Floor. The golem only steps on days with
// contributions and teleports across gaps. Empty days break away behind it, so only worked days stay.
const LEVELS = ["NONE", "FIRST_QUARTILE", "SECOND_QUARTILE", "THIRD_QUARTILE", "FOURTH_QUARTILE"];
const PITCH = 15;
const CELL = 12;
const SIDE = 18;
const TOP = 29;
const BOTTOM = 16;
const GOLEM = { width: 26.5, height: 34.5, image: readFileSync(new URL("golem.webp", import.meta.url)).toString("base64") };
const TIMES = { appear: 0.9, step: 0.3, hop: 0.2, teleport: 0.75, rest: 2, leave: 0.5, rebuild: 1.6, pause: 0.5, fall: 0.6 };
const COSTS = { detour: 1.1, diagonal: 0.2, teleport: 1 };

// Best walk over days with contributions, one or more in every week that has any.
// It never goes back, and ends on the latest of them.
const findWalk = (weeks) => {
  let options = [{ last: null, score: 0, walk: [] }];
  for (const week of weeks) {
    const worked = week.filter(({ level }) => level);
    if (!worked.length) continue;
    const best = new Map();
    for (const { last, score, walk } of options) {
      for (const from of worked) {
        const near = last && from.x - last.x === 1 && Math.abs(from.y - last.y) <= 1;
        const cost = !last ? 0 : near ? COSTS.diagonal * Math.abs(from.y - last.y) : COSTS.teleport + Math.abs(from.y - last.y) * 0.05;
        for (const direction of [1, -1]) {
          const days = [];
          for (let day = from; day; day = worked.find(({ y }) => y === days.at(-1).y + direction)) {
            days.push(day);
            const next = score - cost + (days.length - 1) * (1 - COSTS.detour);
            if (next > (best.get(day.y)?.score ?? -Infinity)) {
              const steps = days.map((step, index) => ({ ...step, teleport: Boolean(last) && index === 0 && !near }));
              best.set(day.y, { last: day, score: next, walk: [...walk, ...steps] });
            }
          }
        }
      }
    }
    options = [...best.values()];
  }
  const latest = weeks.flat().findLast(({ level }) => level);
  return options.find(({ last }) => last?.y === latest?.y).walk;
};

const drawFloor = (path, weekCount) => {
  const weeks = lastYear.weeks
    .slice(-weekCount)
    .map((week, x) => week.contributionDays.map((day) => ({ x, y: day.weekday, level: LEVELS.indexOf(day.contributionLevel) })));
  const walk = findWalk(weeks);
  const landings = [];
  walk.forEach(({ teleport }, index) => landings.push(index ? landings[index - 1] + (teleport ? TIMES.teleport : TIMES.step) : TIMES.appear));
  const gone = (landings.at(-1) ?? 0) + TIMES.rest + TIMES.leave;
  const seconds = gone + TIMES.rebuild + TIMES.pause;
  const at = (time) => `${+((time / seconds) * 100).toFixed(2)}%`;

  const width = weeks.length * PITCH - (PITCH - CELL) + SIDE * 2;
  const height = 7 * PITCH - (PITCH - CELL) + TOP + BOTTOM;
  const place = ({ x, y }, lift = 0) => `transform:translate(${x * PITCH}px,${+(y * PITCH - lift).toFixed(1)}px)`;

  const moves = [];
  const flashes = [];
  walk.slice(1).forEach((day, index) => {
    const before = walk[index];
    const land = landings[index + 1];
    if (!day.teleport) {
      const middle = { x: (before.x + day.x) / 2, y: (before.y + day.y) / 2 };
      moves.push(`${at(land - TIMES.hop)}{${place(before)}}${at(land - TIMES.hop / 2)}{${place(middle, 5)}}${at(land)}{${place(day)}}`);
      return;
    }
    const start = landings[index] + 0.12;
    const shrunk = (spot) => `{${place(spot)} scale(.1);opacity:0}`;
    moves.push(`${at(start)}{${place(before)} scale(1);opacity:1}${at(start + 0.2)}${shrunk(before)}${at(start + 0.24)}${shrunk(day)}${at(start + 0.46)}{${place(day)} scale(1);opacity:1}`);
    flashes.push(
      `${at(start - 0.08)}{${place(before)} scale(.4);opacity:0}${at(start + 0.06)}{${place(before)} scale(1);opacity:1}${at(start + 0.24)}{${place(before)} scale(1.25);opacity:0}${at(start + 0.25)}{${place(day)} scale(.4);opacity:0}${at(start + 0.36)}{${place(day)} scale(1);opacity:1}${at(start + 0.62)}{${place(day)} scale(1.25);opacity:0}`,
    );
  });
  const [first, last] = [walk[0], walk.at(-1)];
  const golemMoves = walk.length
    ? `0%{${place(first, 16)};opacity:0}${at(0.55)}{${place(first)};opacity:1}${moves.join("")}${at(gone - TIMES.leave)}{${place(last)};opacity:1}${at(gone)},100%{${place(last, 14)};opacity:0}`
    : "";

  // A week breaks once the golem has left it, also when it teleports past. The last ones break when it leaves the board.
  const leaves = weeks.map((_, x) => {
    const next = walk.findIndex((day) => day.x > x);
    if (next < 0) return { row: last?.y ?? 3, time: gone - TIMES.leave };
    const from = walk[next - 1] ?? { x: -1, y: walk[next].y };
    const start = next ? landings[next] - (walk[next].teleport ? TIMES.teleport - 0.2 : TIMES.hop / 2) : TIMES.appear;
    return { row: from.y, time: start + ((x - from.x) / (walk[next].x - from.x)) * 0.3 };
  });
  const falls = leaves
    .map(({ time }, x) => {
      const back = gone + (x / weeks.length) * (TIMES.rebuild - 0.75);
      return `@keyframes f${x}{0%,${at(time)}{transform:none;opacity:1}${at(time + TIMES.fall * 0.35)}{transform:translateY(1.5px) rotate(${x % 2 ? 5 : -5}deg);opacity:1}${at(time + TIMES.fall)}{transform:translateY(15px) rotate(${x % 2 ? 16 : -16}deg) scale(.5);opacity:0}${at(back)}{transform:translateY(7px) scale(.7);opacity:0}${at(back + 0.4)},100%{transform:none;opacity:1}}.f${x}{animation-name:f${x}}@keyframes k${x}{0%,${at(time - 0.25)}{opacity:0}${at(time - 0.15)},${at(gone)}{opacity:1}${at(gone + 0.01)},100%{opacity:0}}.k${x}{animation-name:k${x}}`;
    })
    .join("\n");

  const tiles = weeks.flat().map(({ x, y, level }) => {
    const [left, top] = [x * PITCH, y * PITCH];
    const tile = `<rect class="c${level}" x="${left}" y="${top}" width="${CELL}" height="${CELL}" rx="2.5"/>`;
    if (level) return tile;
    const wait = Math.abs(y - leaves[x].row) * 0.05;
    const delay = wait ? ` style="animation-delay:${+wait.toFixed(2)}s"` : "";
    const cracked = (x * 3 + y * 5) % 4 === 0;
    const crack = cracked ? `<path class="k k${x}"${delay} d="M${left + 1} ${top + 4}l3.5 2 1-3.5m-1 3.5 2 2.5 4-1.5m-4 1.5-1.5 3"/>` : "";
    return `<g class="f f${x}"${delay}>${tile}${crack}</g>`;
  });

  save(
    path,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="The golem from False Floor crossing my GitHub contributions">
<style>
svg{--p:#0d1117;--b:#30363d;--c0:#1c232c;--c1:#0e4a22;--c2:#1f7a35;--c3:#2ea043;--c4:#56d364;--s:#010409;--t:#2ee6c5}
@media(prefers-color-scheme:light){svg{--p:#fff;--b:#d1d9e0;--c0:#e6eaef;--c1:#aceebb;--c2:#4ac26b;--c3:#2da44e;--c4:#116329;--s:#59636e;--t:#0fa58c}}
.p{fill:var(--p);stroke:var(--b)}${[0, 1, 2, 3, 4].map((level) => `.c${level}{fill:var(--c${level})}`).join("")}
.k{fill:none;stroke:var(--p);stroke-width:1.1;stroke-linecap:round;stroke-linejoin:round;opacity:0}
.s{fill:var(--s);opacity:.45}
.f,.k,.g,.t{animation:${seconds.toFixed(2)}s linear infinite}
.f{transform-box:fill-box;transform-origin:center;animation-timing-function:ease-in}
.g{animation-name:g;transform-origin:${CELL / 2}px -5px;${last ? place(last) : "display:none"}}
.t{animation-name:t;transform-origin:${CELL / 2}px ${CELL - 2}px;opacity:0;fill:var(--t)}
@keyframes g{${golemMoves}}
@keyframes t{${flashes.join("")}}
${falls}
@media(prefers-reduced-motion:reduce){.f,.k,.g,.t{animation:none}}
</style>
<rect class="p" x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="10"/>
<g transform="translate(${SIDE} ${TOP})">
${tiles.join("")}
<g class="t"><path d="M-1 10L1.5-20h9L13 10z" opacity=".28"/><ellipse cx="6" cy="10" rx="9" ry="3" opacity=".9"/></g>
<g class="g"><ellipse class="s" cx="${CELL / 2}" cy="${CELL - 2}" rx="8.5" ry="2.6"/><image x="${CELL / 2 - GOLEM.width / 2}" y="${CELL - 1 - GOLEM.height}" width="${GOLEM.width}" height="${GOLEM.height}" href="data:image/webp;base64,${GOLEM.image}"/></g>
</g></svg>`,
  );
  console.log(path, `${width}x${height}`, `${walk.length} steps, ${flashes.length} teleports`, `${seconds.toFixed(1)}s`);
};
drawFloor("false-floor", 53);
drawFloor("false-floor-mobile", 18);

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
