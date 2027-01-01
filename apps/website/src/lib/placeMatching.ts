export type PlaceCandidate = { type: "city" | "point"; name: string; city: string; slug: string };

// Aliases are only applied when the canonical spelling exists among the live
// route candidates. Keep additions here so operators can review them easily.
const PLACE_ALIASES: Record<string, string[]> = {
  muzaffarpur: ["muzzarpur", "muzarfarpur"],
  "anand vihar isbt": ["anand vihar bus terminal"],
};

export function normalizePlace(value: string) {
  return value.toLocaleLowerCase().trim().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function editDistance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]; let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, current[j]);
    }
    if (rowMin > max) return max + 1;
    previous = current;
  }
  return previous[b.length];
}

function aliasesFor(name: string) {
  const canonical = normalizePlace(name);
  const aliases = PLACE_ALIASES[canonical] ?? [];
  return [canonical, ...aliases.map(normalizePlace)];
}

export function placeMatchRank(query: string, candidate: string): number | null {
  const q = normalizePlace(query); const c = normalizePlace(candidate);
  if (!q || !c) return null;
  const spellings = aliasesFor(candidate);
  if (spellings.includes(q)) return 0;
  if (spellings.some((spelling) => spelling.startsWith(q))) return 1;
  if (spellings.some((spelling) => spelling.includes(q))) return 2;
  const tolerance = q.replace(/\s/g, "").length > 7 ? 2 : 1;
  if (editDistance(q, c, tolerance) <= tolerance) return 3;
  const qWords = q.split(" "); const cWords = c.split(" ");
  const similarSingleWord = qWords.length === 1 && cWords.some((target) => editDistance(q, target, tolerance) <= tolerance);
  return similarSingleWord ? 3 : null;
}

export function normalizeAndMatchPlace(query: string, candidates: PlaceCandidate[]): Array<PlaceCandidate & { rank: number }> {
  return candidates.flatMap((candidate) => {
    const nameRank = placeMatchRank(query, candidate.name);
    const cityRank = candidate.type === "point" ? placeMatchRank(query, candidate.city) : null;
    const rank = Math.min(nameRank ?? Infinity, cityRank === null ? Infinity : cityRank + 1);
    return Number.isFinite(rank) ? [{ ...candidate, rank }] : [];
  }).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
}

export function placeSlug(value: string) {
  return normalizePlace(value).replace(/\s+/g, "-");
}

/** Canonical URL for every public journey link. */
export function routeSlug(from: string, to: string) {
  return `${placeSlug(from)}-to-${placeSlug(to)}`;
}

export function isKnownPlaceAlias(value: string) {
  const normalized = normalizePlace(value);
  return Object.values(PLACE_ALIASES).some((aliases) => aliases.some((alias) => normalizePlace(alias) === normalized));
}
