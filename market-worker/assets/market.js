(() => {
  const API = "/api/market";
  const PAGE_SIZE = 50;
  const state = { tab: "domains", page: 1, query: "", tld: "", sortBy: "VOLUME_24H", controller: null, timer: null };
  const el = (id) => document.getElementById(id);
  const number = (value) => value === null || value === undefined || value === "" ? null : (Number.isFinite(Number(value)) ? Number(value) : null);
  const fmtCount = (value) => { const n = number(value); return n === null ? "—" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n); };
  const fmtUsd = (value) => { const n = number(value); return n === null ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 1 ? 6 : 2 }).format(n); };
  const fmtPercent = (current, previous) => { const a = number(current), b = number(previous); if (a === null || b === null || b === 0) return "—"; const value = (a / b - 1) * 100; return (value > 0 ? "+" : "") + value.toFixed(2) + "%"; };
  const fmtDate = (value) => { if (!value) return "Not reported"; const date = new Date(value); return Number.isNaN(date.getTime()) ? "Not reported" : date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }); };
  const shortAddress = (value) => { const text = String(value || ""); return text.length > 14 ? text.slice(0, 6) + "…" + text.slice(-4) : text; };
  const getName = (item) => item.name || item.domainName || item.domain || [item.sld, item.tld].filter(Boolean).join(".") || item.symbol || "Unnamed Doma asset";
  const normalizeTld = (value) => String(value || "").split(",").map((part) => part.trim().replace(/^\./, "")).filter(Boolean).join(",");
  const safeImageUrl = (value) => { try { const url = new URL(value); return url.protocol === "https:" ? url.href : ""; } catch { return ""; } };
  const node = (tag, className, text) => { const item = document.createElement(tag); if (className) item.className = className; if (text !== undefined && text !== null) item.textContent = String(text); return item; };
  const metric = (parent, label, value) => { const wrap = node("div", "metric"); wrap.append(node("span", "", label), node("strong", "", value === undefined || value === null || value === "" ? "—" : value)); parent.append(wrap); };
  const linkToDoma = () => { const link = node("a", "", "Explore on Doma ↗"); link.href = "https://app.doma.xyz/explore/domains"; link.target = "_blank"; link.rel = "noopener noreferrer"; return link; };
  const statusPill = (text, tone) => node("span", "status-pill" + (tone ? " " + tone : ""), text);

  function cardHeader(item, status, tone) {
    const top = node("div", "card-top"), titleWrap = node("div", "card-title-wrap");
    const imageUrl = safeImageUrl(item.imageUrl || item.image || item.imageURI);
    if (imageUrl) {
      const image = node("img", "card-image"); image.src = imageUrl; image.alt = ""; image.loading = "lazy"; image.referrerPolicy = "no-referrer";
      image.onerror = () => image.replaceWith(node("div", "card-image-fallback", "D"));
      titleWrap.append(image);
    } else titleWrap.append(node("div", "card-image-fallback", "D"));
    const titleBlock = node("div", "");
    titleBlock.append(node("h4", "card-title", getName(item)), node("p", "card-subtitle", item.symbol || item.networkId || "Doma mainnet"));
    titleWrap.append(titleBlock); top.append(titleWrap, statusPill(status, tone)); return top;
  }
  function cardFooter(item) {
    const footer = node("div", "card-footer");
    const address = item.address || item.tokenAddress || item.contractAddress || item.tokenId || "";
    footer.append(node("span", "", address ? shortAddress(address) : "Doma indexed record"), linkToDoma()); return footer;
  }
  function renderDomain(item) {
    const card = node("article", "market-card"), fractional = item.isFractionalized === true;
    card.append(cardHeader(item, fractional ? "FRACTIONALIZED" : "TOKENIZED", fractional ? "green" : ""));
    const registrarValue = typeof item.registrar === "string" ? item.registrar : (item.registrar?.name || item.registrar?.registrarName || "Not reported");
    const grid = node("div", "metric-grid");
    metric(grid, "Registrar", registrarValue); metric(grid, "Expiry", fmtDate(item.expiresAt || item.expiry || item.expirationDate));
    metric(grid, "Active offers", item.activeOffersCount === undefined ? "—" : fmtCount(item.activeOffersCount));
    metric(grid, "Token ID", item.tokenId || item.id || "—");
    card.append(grid, cardFooter(item)); return card;
  }
  function renderToken(item) {
    const card = node("article", "market-card"), graduated = item.status === "GRADUATION_SUCCESSFUL";
    const label = graduated ? "GRADUATED" : item.status === "FRACTIONALIZED" ? "BONDING" : (item.status || "TOKEN");
    card.append(cardHeader(item, label, graduated ? "violet" : "green"));
    const primary = node("div", "card-primary-value", fmtUsd(item.priceUsd));
    primary.append(node("small", "", fmtPercent(item.priceUsd, item.price24hAgoUsd) + " · 24H")); card.append(primary);
    const grid = node("div", "metric-grid");
    metric(grid, "24H volume", fmtUsd(item.volume24hUsd)); metric(grid, "TVL", fmtUsd(item.tvlUsd));
    metric(grid, "FDV", fmtUsd(item.fdvUsd)); metric(grid, "Holders", fmtCount(item.holderCount));
    metric(grid, "Potential upside", number(item.potentialUpside) === null ? "—" : Number(item.potentialUpside).toFixed(2) + "%");
    metric(grid, "Graduated", item.graduatedAt ? fmtDate(item.graduatedAt) : "Not yet");
    card.append(grid, cardFooter(item)); return card;
  }
  function formatUnits(raw, decimals, symbol) {
    if (raw === undefined || raw === null) return "Price not reported";
    try {
      const digits = Math.max(0, Math.min(18, Number(decimals) || 0)), amount = BigInt(String(raw)), scale = 10n ** BigInt(digits);
      const whole = amount / scale, fraction = digits ? (amount % scale).toString().padStart(digits, "0").replace(/0+$/, "").slice(0, 6) : "";
      return whole.toString() + (fraction ? "." + fraction : "") + " " + (symbol || "token");
    } catch { return String(raw) + " " + (symbol || ""); }
  }
  function renderListing(item) {
    const card = node("article", "market-card"); card.append(cardHeader(item, "ACTIVE LISTING", "green"));
    const currency = item.currency || item.paymentToken || item.quoteToken || {};
    const symbol = typeof currency === "string" ? currency : (currency.symbol || currency.ticker || currency.name || "token");
    const decimals = typeof currency === "object" ? currency.decimals : item.currencyDecimals;
    const price = item.priceUsd !== undefined ? fmtUsd(item.priceUsd) : formatUnits(item.price || item.priceAmount || item.amount, decimals, symbol);
    card.append(node("div", "card-primary-value", price));
    const seller = item.seller || item.offerer || item.maker || item.owner || item.sellerAddress || "Not reported";
    const grid = node("div", "metric-grid");
    metric(grid, "Seller", shortAddress(seller)); metric(grid, "Network", item.networkId || "Doma mainnet");
    metric(grid, "Expires", fmtDate(item.expiresAt || item.endTime || item.expiration)); metric(grid, "Order", item.orderId || item.id || "Active");
    card.append(grid, cardFooter(item)); return card;
  }
  function renderEmpty(title, description) {
    const empty = node("div", "empty-state"); empty.append(node("strong", "", title), node("span", "", description)); el("resultsGrid").replaceChildren(empty);
  }
  function updatePagination(data) {
    const total = number(data.totalCount) || 0, current = number(data.currentPage) || state.page;
    const pages = number(data.totalPages), totalPages = pages === null ? Math.ceil(total / PAGE_SIZE) : pages;
    const hasPrevious = data.hasPreviousPage === undefined ? current > 1 : !!data.hasPreviousPage;
    const hasNext = data.hasNextPage === undefined ? current < totalPages : !!data.hasNextPage;
    el("pageLabel").textContent = totalPages > 0 ? "Page " + current + " of " + totalPages : "No pages";
    el("previousButton").disabled = !hasPrevious; el("nextButton").disabled = !hasNext;
    el("resultCount").textContent = fmtCount(total); state.page = current;
  }
  function setStatus(message, isError) { const status = el("statusMessage"); status.textContent = message || ""; status.classList.toggle("error", !!isError); }
  function updateTabUI() {
    document.querySelectorAll("[data-tab]").forEach((button) => {
      const active = button.dataset.tab === state.tab; button.classList.toggle("active", active); button.setAttribute("aria-selected", active ? "true" : "false");
    });
    el("sortField").hidden = !["trending", "upcoming", "bonding", "graduated"].includes(state.tab);
    const titles = {
      domains: ["All tokenized domains", "Search the live Doma registry. Filter by name or TLD."],
      trending: ["Trending fractional tokens", "Ranked by current 24-hour trading volume."],
      upcoming: ["Upcoming fractional launches", "Launches with a future start time, as indexed by Doma."],
      bonding: ["Bonding-curve tokens", "Fractional tokens whose bonding launch is live."],
      graduated: ["Graduated tokens", "Fractional tokens that have graduated to market pools."],
      listings: ["Active marketplace listings", "Current tokenized-domain listings from Doma."]
    };
    el("resultsTitle").textContent = titles[state.tab][0]; el("resultsDescription").textContent = titles[state.tab][1];
  }
  async function getJson(url, signal) {
    const response = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store", signal });
    const data = await response.json(); if (!response.ok || data.ok === false) throw new Error(data.error || ("HTTP " + response.status)); return data;
  }
  async function loadOverview() {
    try {
      const data = await getJson(API + "/overview"), counts = data.counts || {};
      el("statDomains").textContent = fmtCount(counts.tokenizedDomains); el("statTokens").textContent = fmtCount(counts.fractionalTokens);
      el("statListings").textContent = fmtCount(counts.activeListings); el("statUpcoming").textContent = fmtCount(counts.upcomingLaunches);
      el("statBonding").textContent = fmtCount(counts.bondingTokens); el("statGraduated").textContent = fmtCount(counts.graduatedTokens);
    } catch (error) { setStatus("Market overview could not be refreshed: " + error.message, true); }
  }
  async function loadResults() {
    if (state.controller) state.controller.abort();
    state.controller = new AbortController(); const signal = state.controller.signal;
    el("resultsGrid").setAttribute("aria-busy", "true"); setStatus("Loading live Doma records…", false);
    const params = new URLSearchParams(); params.set("page", String(state.page)); params.set("limit", String(PAGE_SIZE));
    if (state.query) params.set("q", state.query); const tld = normalizeTld(state.tld); if (tld) params.set("tld", tld);
    let endpoint = API + "/domains", renderer = renderDomain;
    if (["trending", "upcoming", "bonding", "graduated"].includes(state.tab)) {
      endpoint = API + "/tokens"; params.set("view", state.tab); params.set("sortBy", state.sortBy); renderer = renderToken;
    } else if (state.tab === "listings") { endpoint = API + "/listings"; renderer = renderListing; }
    try {
      const data = await getJson(endpoint + "?" + params.toString(), signal), items = Array.isArray(data.items) ? data.items : [];
      if (items.length) { const grid = el("resultsGrid"); grid.replaceChildren(); items.forEach((item) => grid.append(renderer(item))); }
      else if (state.tab === "upcoming") renderEmpty("No upcoming launches right now", "Doma currently reports no fractional tokens whose launch start time is still in the future.");
      else renderEmpty("No matching records", "Try another name, TLD or market category.");
      updatePagination(data); setStatus("Source: Doma official MCP · " + (data.networkScope || data.networkId || "eip155:97477") + " · Live read-only index", false);
    } catch (error) {
      if (error.name !== "AbortError") { renderEmpty("Doma data is temporarily unavailable", error.message); setStatus("Could not load market data. Use Refresh to try again.", true); }
    } finally { if (!signal.aborted) el("resultsGrid").setAttribute("aria-busy", "false"); }
  }
  function reload() { state.page = 1; loadResults(); }
  document.querySelectorAll("[data-tab]").forEach((button) => button.addEventListener("click", () => { state.tab = button.dataset.tab; state.page = 1; updateTabUI(); loadResults(); }));
  el("searchInput").addEventListener("input", (event) => { state.query = event.target.value.trim(); clearTimeout(state.timer); state.timer = setTimeout(reload, 320); });
  el("tldInput").addEventListener("input", (event) => { state.tld = event.target.value.trim(); clearTimeout(state.timer); state.timer = setTimeout(reload, 320); });
  el("sortSelect").addEventListener("change", (event) => { state.sortBy = event.target.value; reload(); });
  el("refreshButton").addEventListener("click", () => { loadOverview(); loadResults(); });
  el("previousButton").addEventListener("click", () => { if (state.page > 1) { state.page -= 1; loadResults(); } });
  el("nextButton").addEventListener("click", () => { state.page += 1; loadResults(); });
  updateTabUI(); loadOverview(); loadResults();
})();