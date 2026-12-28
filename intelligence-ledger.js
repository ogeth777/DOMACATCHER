(function () {
  const LEDGER_BASE = '/api/domain-ledger';

  function el(id) {
    return document.getElementById(id);
  }

  function renderJson(targetId, payload, state = 'ok') {
    const node = el(targetId);
    if (!node) return;
    node.dataset.state = state;
    node.textContent = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
  }

  function setStatus(targetId, message, state = 'info') {
    const node = el(targetId);
    if (!node) return;
    node.dataset.state = state;
    node.textContent = message;
  }

  async function requestJson(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        accept: 'application/json',
        ...(options.headers || {})
      }
    });
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); }
    catch { body = { status: 'error', error: { message: 'Non-JSON response (HTTP ' + res.status + ')' } }; }
    return { ok: res.ok, status: res.status, body };
  }

  function bindResearch() {
    const form = el('ledgerResearchForm');
    if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const domain = (el('researchDomain')?.value || '').trim();
      const store = Boolean(el('researchStore')?.checked);
      if (!domain) return;
      setStatus('researchStatus', 'Querying public domain intelligence...', 'loading');
      renderJson('researchOutput', '', 'loading');
      try {
        const res = await requestJson(LEDGER_BASE + '/research', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ domain, store, track: false })
        });
        if (!res.ok || res.body?.status === 'unavailable' || res.body?.status === 'error') {
          setStatus('researchStatus', res.body?.error?.message || ('Unavailable (HTTP ' + res.status + ')'), 'error');
          renderJson('researchOutput', res.body, 'error');
          return;
        }
        setStatus('researchStatus', 'Status: ' + res.body.status, 'ok');
        renderJson('researchOutput', res.body, 'ok');
      } catch (err) {
        setStatus('researchStatus', String(err?.message || err), 'error');
      }
    });
  }

  function bindHistory() {
    const form = el('ledgerHistoryForm');
    if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const domain = (el('historyDomain')?.value || '').trim();
      const limit = Number.parseInt(el('historyLimit')?.value || '20', 10) || 20;
      if (!domain) return;
      setStatus('historyStatus', 'Loading historical snapshots...', 'loading');
      try {
        const params = new URLSearchParams({ domain, limit: String(limit) });
        const res = await requestJson(LEDGER_BASE + '/history?' + params.toString());
        if (!res.ok || res.body?.status === 'unavailable' || res.body?.status === 'error') {
          setStatus('historyStatus', res.body?.error?.message || ('Unavailable (HTTP ' + res.status + ')'), 'error');
          renderJson('historyOutput', res.body, 'error');
          return;
        }
        const count = Array.isArray(res.body.snapshots) ? res.body.snapshots.length : 0;
        setStatus('historyStatus', res.body.status === 'no_baseline' ? 'No stored baseline for this domain yet.' : ('Loaded ' + count + ' snapshot(s).'), count ? 'ok' : 'empty');
        renderJson('historyOutput', res.body, count ? 'ok' : 'empty');
      } catch (err) {
        setStatus('historyStatus', String(err?.message || err), 'error');
      }
    });
  }

  function bindChanges() {
    const form = el('ledgerChangesForm');
    if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const domain = (el('changesDomain')?.value || '').trim();
      const since = (el('changesSince')?.value || '').trim();
      if (!domain || !since) return;
      setStatus('changesStatus', 'Loading change events...', 'loading');
      try {
        const params = new URLSearchParams({ domain, since, limit: '20' });
        const res = await requestJson(LEDGER_BASE + '/changes?' + params.toString());
        if (!res.ok || res.body?.status === 'unavailable' || res.body?.status === 'error') {
          setStatus('changesStatus', res.body?.error?.message || ('Unavailable (HTTP ' + res.status + ')'), 'error');
          renderJson('changesOutput', res.body, 'error');
          return;
        }
        const count = Array.isArray(res.body.events) ? res.body.events.length : 0;
        setStatus('changesStatus', res.body.status === 'no_baseline' ? 'No stored baseline for this domain yet.' : ('Loaded ' + count + ' change event(s).'), count ? 'ok' : 'empty');
        renderJson('changesOutput', res.body, count ? 'ok' : 'empty');
      } catch (err) {
        setStatus('changesStatus', String(err?.message || err), 'error');
      }
    });
  }

  function bindEvidence() {
    const form = el('ledgerEvidenceForm');
    if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const id = (el('evidenceId')?.value || '').trim();
      if (!/^obs_[a-f0-9]{40}$/.test(id)) {
        setStatus('evidenceStatus', 'Enter a valid Evidence ID matching obs_<40 lowercase hex chars>.', 'error');
        return;
      }
      setStatus('evidenceStatus', 'Loading observation receipt...', 'loading');
      try {
        const res = await requestJson(LEDGER_BASE + '/evidence?id=' + encodeURIComponent(id));
        if (!res.ok || res.body?.status === 'unavailable' || res.body?.status === 'error') {
          setStatus('evidenceStatus', res.body?.error?.message || ('Unavailable (HTTP ' + res.status + ')'), 'error');
          renderJson('evidenceOutput', res.body, 'error');
          return;
        }
        setStatus('evidenceStatus', 'Evidence receipt loaded.', 'ok');
        renderJson('evidenceOutput', res.body, 'ok');
      } catch (err) {
        setStatus('evidenceStatus', String(err?.message || err), 'error');
      }
    });
  }

  async function loadCoverage() {
    const btn = el('refreshCoverage');
    const run = async () => {
      setStatus('coverageStatus', 'Checking Intelligence Ledger coverage...', 'loading');
      try {
        const res = await requestJson(LEDGER_BASE + '/coverage');
        if (!res.ok || res.body?.status === 'unavailable' || res.body?.status === 'error') {
          setStatus('coverageStatus', res.body?.error?.message || ('Ledger unavailable (HTTP ' + res.status + ')'), 'error');
          renderJson('coverageOutput', res.body, 'error');
          return;
        }
        setStatus('coverageStatus', 'Coverage loaded from Intelligence Ledger.', 'ok');
        renderJson('coverageOutput', res.body, 'ok');
      } catch (err) {
        setStatus('coverageStatus', String(err?.message || err), 'error');
      }
    };
    if (btn) btn.addEventListener('click', run);
    await run();
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindResearch();
    bindHistory();
    bindChanges();
    bindEvidence();
    loadCoverage();
  });
})();
