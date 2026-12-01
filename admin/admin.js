/* Shared by the owners' pages (admin/leads.html, admin/stats.html), 1 December 2026. The access token is the
   ADMIN_API_TOKEN set in Vercel; it is kept in this tab only (sessionStorage) and shared between the owners' pages,
   so unlocking one unlocks the others in the same tab. */
(() => {
  const STORE = "mi_admin_token";
  const $ = id => document.getElementById(id);
  let token = "";
  try { token = sessionStorage.getItem(STORE) || ""; } catch (e) {}

  function show(text, isError) { const m = $("message"); m.textContent = text; m.classList.toggle("error", !!isError); m.classList.add("show"); }
  function hideMessage() { $("message").classList.remove("show"); }
  function when(value) { if (!value) return ""; const d = new Date(value); return isNaN(d) ? "" : d.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }); }
  function cell(label, ...children) { const td = document.createElement("td"); td.dataset.label = label; children.forEach(c => td.append(c)); return td; }
  function sub(text) { const s = document.createElement("span"); s.className = "sub"; s.textContent = text; return s; }

  async function api(path) {
    const response = await fetch(path, { headers: { Authorization: "Bearer " + token } });
    let data = {};
    try { data = await response.json(); } catch (e) {}
    if (response.status === 401) throw Object.assign(new Error("That token was not accepted."), { unauthorised: true });
    if (!response.ok) throw new Error(data.error || ("The server replied with HTTP " + response.status + "."));
    return data;
  }

  function lock() { token = ""; try { sessionStorage.removeItem(STORE); } catch (e) {} $("list").hidden = true; $("unlock").hidden = false; }

  // Wires the unlock box, Refresh and Forget token; load() fetches and draws the page's data.
  function unlock(load) {
    const run = async () => {
      try { await load(); $("list").hidden = false; $("unlock").hidden = true; }
      catch (error) { show(error.message, true); if (error.unauthorised) lock(); }
    };
    $("unlock-button").addEventListener("click", () => {
      token = $("token").value.trim();
      if (!token) { show("Paste the access token first.", true); return; }
      try { sessionStorage.setItem(STORE, token); } catch (e) {}
      $("token").value = ""; hideMessage(); run();
    });
    $("token").addEventListener("keydown", e => { if (e.key === "Enter") $("unlock-button").click(); });
    $("refresh").addEventListener("click", () => { hideMessage(); run(); });
    $("forget").addEventListener("click", () => { lock(); show("Token forgotten on this device."); });
    if (token) run();
  }

  window.miOwners = { api, when, cell, sub, show, hideMessage, unlock };
})();
