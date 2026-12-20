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
