// Shared source of truth for gameplay and the read-only MCP catalog.
const rawDomainTypes = [
    { name: "domapump.com", type: "rare", color: "#b026ff", points: 25000, chance: 0.05 },
    { name: "brag.com", type: "rare", color: "#b026ff", points: 15000, chance: 0.05 },
    { name: "software.ai", type: "legendary", color: "#facc15", points: 280000, chance: 0.02 },
    { name: "boner.com", type: "rare", color: "#b026ff", points: 12000, chance: 0.05 },
    { name: "domahub.xyz", type: "common", color: "#00f3ff", points: 500, chance: 0.1 },
    { name: "wines.xyz", type: "common", color: "#00f3ff", points: 300, chance: 0.1 },
    { name: "swimsuits.ai", type: "common", color: "#00f3ff", points: 450, chance: 0.1 },
    { name: "depin.ai", type: "rare", color: "#b026ff", points: 35000, chance: 0.05 },
    { name: "investors.xyz", type: "rare", color: "#b026ff", points: 20000, chance: 0.05 },
    { name: "unicorns.ai", type: "legendary", color: "#facc15", points: 150000, chance: 0.02 },
    { name: "terabytes.ai", type: "common", color: "#00f3ff", points: 800, chance: 0.08 },
    { name: "preprogrammed.com", type: "common", color: "#00f3ff", points: 600, chance: 0.08 },
    { name: "whiskey.xyz", type: "common", color: "#00f3ff", points: 400, chance: 0.1 },
    { name: "foundations.xyz", type: "common", color: "#00f3ff", points: 350, chance: 0.1 },
    { name: "straincode.com", type: "common", color: "#00f3ff", points: 250, chance: 0.1 },
    { name: "continents.ai", type: "common", color: "#00f3ff", points: 900, chance: 0.08 },
    { name: "saving.xyz", type: "common", color: "#00f3ff", points: 150, chance: 0.1 },
    { name: "rights.xyz", type: "common", color: "#00f3ff", points: 550, chance: 0.1 },
    { name: "hightech.xyz", type: "rare", color: "#b026ff", points: 45000, chance: 0.04 },
    { name: "retaildrugs.com", type: "common", color: "#00f3ff", points: 700, chance: 0.08 },
    { name: "mishka.ai", type: "common", color: "#00f3ff", points: 300, chance: 0.1 },
    { name: "cryptobancs.com", type: "legendary", color: "#facc15", points: 500000, chance: 0.01 },
    { name: "taxattorneys.xyz", type: "common", color: "#00f3ff", points: 1200, chance: 0.05 },
    { name: "moneyups.com", type: "rare", color: "#b026ff", points: 18000, chance: 0.05 },
    { name: "coingems.xyz", type: "rare", color: "#b026ff", points: 22000, chance: 0.05 },
    { name: "inshallah.co", type: "rare", color: "#b026ff", points: 77777, chance: 0.03 },
    { name: "fixwallets.com", type: "common", color: "#00f3ff", points: 400, chance: 0.1 },
    { name: "tokenbay.xyz", type: "common", color: "#00f3ff", points: 650, chance: 0.1 },
    { name: "discordwallets.com", type: "rare", color: "#b026ff", points: 30000, chance: 0.04 },
    { name: "consumertoken.com", type: "common", color: "#00f3ff", points: 500, chance: 0.1 },
    { name: "optionalize.com", type: "common", color: "#00f3ff", points: 450, chance: 0.1 },
    { name: "carleasing.xyz", type: "common", color: "#00f3ff", points: 850, chance: 0.08 },
    { name: "joykings.com", type: "rare", color: "#b026ff", points: 15000, chance: 0.05 },
    { name: "multichains.xyz", type: "common", color: "#00f3ff", points: 950, chance: 0.08 },
    { name: "tokenfactory.xyz", type: "rare", color: "#b026ff", points: 28000, chance: 0.04 },
    { name: "hyperchains.xyz", type: "rare", color: "#b026ff", points: 33000, chance: 0.04 },
    { name: "bigideaai.com", type: "common", color: "#00f3ff", points: 1100, chance: 0.05 },
    { name: "rugpull.xyz", type: "danger", color: "#ff0055", points: -50000, chance: 0.15 }
];

export const DOMAIN_TYPES = Object.freeze(rawDomainTypes.map((domain) => Object.freeze(domain)));

export function getPublicDomainCatalog() {
  return DOMAIN_TYPES.map(({ name, type, points, chance, color }) => ({
    name,
    category: type,
    points,
    spawnWeight: chance,
    color,
    isHazard: type === 'danger'
  }));
}


// Query helpers shared by the public JSON endpoint and the read-only MCP server.
// Every value here is a game rule/score, never a real-world domain valuation.
const PUBLIC_CATEGORIES = Object.freeze(["common", "rare", "legendary", "danger"]);
const PUBLIC_SORTS = Object.freeze(["points_desc", "points_asc", "name_asc"]);

export function searchPublicDomainCatalog({ query = "", category = "all", sort = "points_desc", limit = 10 } = {}) {
  const catalog = getPublicDomainCatalog();
  const normalizedQuery = String(query).trim().slice(0, 80).toLowerCase();
  const selectedCategory = PUBLIC_CATEGORIES.includes(category) ? category : "all";
  const selectedSort = PUBLIC_SORTS.includes(sort) ? sort : "points_desc";
  const safeLimit = Math.max(1, Math.min(37, Number.isInteger(limit) ? limit : 10));

  const matches = catalog.filter((domain) => {
    const categoryMatch = selectedCategory === "all" || domain.category === selectedCategory;
    const queryMatch = !normalizedQuery || domain.name.toLowerCase().includes(normalizedQuery);
    return categoryMatch && queryMatch;
  });

  matches.sort((a, b) => {
    if (selectedSort === "name_asc") return a.name.localeCompare(b.name);
    if (selectedSort === "points_asc") return a.points - b.points;
    return b.points - a.points;
  });

  const categories = Object.fromEntries(PUBLIC_CATEGORIES.map((name) => [
    name,
    catalog.filter((domain) => domain.category === name).length
  ]));

  return {
    schemaVersion: 1,
    source: "DOMA CATCHER shared game catalog",
    scoreType: "virtual_game_points",
    disclaimer: "These entries and point values are game content only. They are not real domain listings, market prices, valuations, ownership records, or investment data.",
    filters: {
      query: normalizedQuery || null,
      category: selectedCategory,
      sort: selectedSort,
      limit: safeLimit
    },
    totalCatalogEntries: catalog.length,
    resultCount: matches.length,
    categoryCounts: categories,
    domains: matches.slice(0, safeLimit)
  };
}

export function getPublicDomainCatalogSummary() {
  const catalog = getPublicDomainCatalog();
  const categories = Object.fromEntries(PUBLIC_CATEGORIES.map((name) => {
    const entries = catalog.filter((domain) => domain.category === name);
    const totalPoints = entries.reduce((sum, domain) => sum + domain.points, 0);
    return [name, {
      count: entries.length,
      minPoints: entries.length ? Math.min(...entries.map((domain) => domain.points)) : null,
      maxPoints: entries.length ? Math.max(...entries.map((domain) => domain.points)) : null,
      averagePoints: entries.length ? Math.round(totalPoints / entries.length) : null
    }];
  }));
  const topRewards = catalog
    .filter((domain) => !domain.isHazard)
    .sort((a, b) => b.points - a.points)
    .slice(0, 5);

  return {
    schemaVersion: 1,
    source: "DOMA CATCHER shared game catalog",
    totalDomains: catalog.length,
    categoryCounts: Object.fromEntries(PUBLIC_CATEGORIES.map((name) => [name, categories[name].count])),
    categories,
    topVirtualRewards: topRewards,
    hazards: catalog.filter((domain) => domain.isHazard),
    scoreType: "virtual_game_points",
    disclaimer: "All names, categories, spawn weights, and point values are game content only. They do not describe real domain availability, market prices, ownership, or investment value."
  };
}
