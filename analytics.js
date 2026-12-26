(() => {
  const ENDPOINT = "/api/analytics";
  const CONSENT_KEY = "doma_analytics_consent";
  const ALLOWED = new Set(["$pageview","$pageleave","agent_hub_viewed","agent_mission_opened","agent_quickstart_opened","agent_mcp_console_used","game_round_started","game_round_completed","game_menu_opened","leaderboard_opened","browser_api_used"]);
  let pageStartedAt = Date.now();
  let pageLeaveSent = false;
  function getId(storage,key) {
    let value = storage.getItem(key);
    if (!value) {
      value = crypto.randomUUID();
      storage.setItem(key,value);
    }
    return value;
  }
  function baseProperties() {
    const params = new URLSearchParams(location.search);
    const referrer = document.referrer ? (() => { try { return new URL(document.referrer).origin; } catch { return ""; } })() : "";
    return {
      page: location.pathname,
      current_url: location.origin + location.pathname,
      referrer,
      session_id: getId(sessionStorage,"doma_analytics_session"),
      utm_source: params.get("utm_source") || undefined,
      utm_medium: params.get("utm_medium") || undefined,
      utm_campaign: params.get("utm_campaign") || undefined
    };
  }
  function send(event,source="web",extra={},keepalive=false) {
    if (!ALLOWED.has(event) || localStorage.getItem(CONSENT_KEY) !== "accepted") return Promise.resolve(false);
    const body = {
      event,
      source,
      distinct_id:getId(localStorage,"doma_analytics_id"),
      properties:{...baseProperties(),...extra}
    };
    return fetch(ENDPOINT,{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(body),
      keepalive
    }).then(response=>response.ok).catch(()=>false);
  }
  window.trackDomaEvent = (event,properties={}) => send(event,"web",properties);
  window.trackDomaBrowserApiEvent = (method) => send("browser_api_used","browser_api",{method:String(method).slice(0,32)});
  function startTracking() {
    send("$pageview");
    if (location.pathname === "/agents.html") send("agent_hub_viewed");
  }
  function showConsentBanner() {
    if (localStorage.getItem(CONSENT_KEY)) return;
    const style=document.createElement("style");
    style.id="doma-consent-style";
    style.textContent=".doma-consent{position:fixed;z-index:2000;left:16px;right:16px;bottom:16px;max-width:760px;margin:auto;padding:14px 16px;border:1px solid #31546b;border-radius:13px;background:#080e1c;box-shadow:0 12px 40px #000b;color:#e8f4ff;font:13px/1.45 system-ui,sans-serif;display:flex;align-items:center;gap:14px;justify-content:space-between}.doma-consent p{margin:0;color:#aab8ca}.doma-consent-actions{display:flex;gap:8px;flex:none}.doma-consent button{border:1px solid #31546b;border-radius:8px;background:#101b2c;color:#e8faff;padding:8px 11px;font-weight:700;cursor:pointer}.doma-consent button.primary{background:#00cfe8;color:#06111b;border-color:#00cfe8}@media(max-width:620px){.doma-consent{align-items:stretch;flex-direction:column}.doma-consent-actions{justify-content:flex-end}}";
    if(!document.getElementById(style.id)) document.head.appendChild(style);
    const banner=document.createElement("section");
    banner.className="doma-consent";
    banner.setAttribute("role","dialog");
    banner.setAttribute("aria-label","Anonymous analytics preference");
    const text=document.createElement("p");
    text.textContent="Optional pseudonymous usage analytics: a random browser ID, page path, referrer origin and feature events. No wallet, passwords or message text."
    const actions=document.createElement("div");
    actions.className="doma-consent-actions";
    const reject=document.createElement("button");
    reject.type="button";reject.textContent="No thanks";
    const accept=document.createElement("button");
    accept.type="button";accept.className="primary";accept.textContent="Allow analytics";
    reject.addEventListener("click",()=>{localStorage.setItem(CONSENT_KEY,"rejected");banner.remove();});
    accept.addEventListener("click",()=>{localStorage.setItem(CONSENT_KEY,"accepted");banner.remove();startTracking();});
    actions.append(reject,accept);banner.append(text,actions);document.body.appendChild(banner);
  }
  if (navigator.doNotTrack !== "1") {
    if (localStorage.getItem(CONSENT_KEY) === "accepted") startTracking();
    else showConsentBanner();
  }
  window.manageDomaAnalyticsConsent = () => {
    localStorage.removeItem(CONSENT_KEY);
    document.querySelector(".doma-consent")?.remove();
    if (navigator.doNotTrack === "1") {
      const status = document.getElementById("analyticsChoiceStatus");
      if (status) status.textContent = "Do Not Track is enabled; browser analytics remain disabled.";
      return;
    }
    showConsentBanner();
  };
  document.addEventListener("click",event=>{
    const link=event.target.closest && event.target.closest("a[href]");
    if(!link)return;
    const href=link.getAttribute("href")||"";
    if(href.includes("agent-missions.json")||href.endsWith("#missions"))send("agent_mission_opened");
    else if(href.includes("agent-quickstart.json"))send("agent_quickstart_opened");
    else if(link.dataset.tool)send("agent_mcp_console_used");
  },true);
  function leave() {
    if(pageLeaveSent)return;
    pageLeaveSent=true;
    send("$pageleave","web",{duration_ms:Math.max(0,Date.now()-pageStartedAt)},true);
  }
  window.addEventListener("pagehide",leave,{once:true});
})();