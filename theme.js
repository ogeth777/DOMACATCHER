(() => {
  const nav = document.createElement('header');
  nav.className = 'ce-global-nav';
  nav.setAttribute('aria-label','CrytoEdge main navigation');
  nav.innerHTML = `
    <div class="ce-nav-shell">
      <a class="ce-global-brand" href="/" aria-label="CrytoEdge home"><img src="/logo.jpg" alt=""><span>CRYPTOEDGE</span></a>
      <nav class="ce-global-links" aria-label="Explore CrytoEdge">
        <details class="ce-nav-group"><summary>Research</summary><div class="ce-nav-menu"><a href="/domain-intelligence.html">Domain Intelligence<span>DNS and RDAP research</span></a><a href="/domain-explorer.html">Domain Explorer<span>Browse the game catalog</span></a><a href="/market-charts.html">Market Charts<span>Domain market overview</span></a></div></details>
        <details class="ce-nav-group"><summary>Monitor</summary><div class="ce-nav-menu"><a href="/domain-watchlist.html">Domain Watchlist<span>Save baselines and compare changes</span></a><a href="/domain-security.html">DNS Security Audit<span>SPF, DMARC, CAA and DNSSEC</span></a></div></details>
        <details class="ce-nav-group"><summary>AI Agents</summary><div class="ce-nav-menu"><a href="/agents.html">AI Agent Hub<span>Tools, missions and quickstart</span></a><a href="/agents.html#mcp">MCP Setup<span>Connect an AI agent</span></a><a href="/knowledge.html">Knowledge Vault<span>Technical reference library</span></a><a href="/agent-challenge.json">Agent Challenge<span>Machine-readable challenge</span></a></div></details>
        <details class="ce-nav-group"><summary>Company</summary><div class="ce-nav-menu"><a href="/about.html">About<span>About DOMA CATCHER</span></a><a href="/faq.html">FAQ<span>Answers and game rules</span></a></div></details>
        <a class="ce-nav-play" href="/">Play DOMA CATCHER <span aria-hidden="true">↗</span></a>
      </nav>
    </div>`;
  const place = () => {
    if (!document.querySelector('.ce-global-nav')) document.body.insertBefore(nav, document.body.firstChild);
    document.querySelectorAll('body header:not(.ce-global-nav)').forEach(header => {
      if (!header.querySelector('nav')) return;
      if (header.querySelector('h1,h2')) header.querySelector('nav').hidden = true;
      else header.hidden = true;
    });
    const path = window.location.pathname || '/';
    document.querySelectorAll('.ce-nav-group').forEach(group => {
      const active = [...group.querySelectorAll('a')].some(link => new URL(link.href, window.location.href).pathname === path);
      if (active) group.classList.add('is-active');
    });
    if (path === '/') document.querySelector('.ce-nav-play')?.classList.add('is-active');
  };
  if (document.body) place();
  else document.addEventListener('DOMContentLoaded', place, {once:true});
  document.addEventListener('click', event => {
    const group = event.target.closest('.ce-nav-group');
    document.querySelectorAll('.ce-nav-group[open]').forEach(item => { if (item !== group) item.removeAttribute('open'); });
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') document.querySelectorAll('.ce-nav-group[open]').forEach(item => item.removeAttribute('open'));
  });
})();