// Reader responses: a quiet reaction row and a private note to Teddy.
// The block is built here so readers without JS see nothing at all.

function pageKey(pathname) {
  // The same story is served at /teddywrites/... (GitHub Pages) and /... (pages.dev).
  if (pathname === "/teddywrites") return "/";
  if (pathname.startsWith("/teddywrites/")) return pathname.slice("/teddywrites".length);
  return pathname;
}

function countLabel(total) {
  return total >= 3 ? `${total} readers` : "";
}

if (typeof module !== "undefined") module.exports = { pageKey, countLabel };

(function () {
  if (typeof document === "undefined") return;
  const root = document.querySelector(".reader-responses[data-endpoint]");
  if (!root) return;

  const endpoint = root.dataset.endpoint.replace(/\/$/, "");
  const page = pageKey(location.pathname);
  const storeKey = `tw-reacted:${page}`;
  const REACTIONS = [["stayed", "Stayed with me"], ["felt", "Felt this"], ["think", "Made me think"]];
  const FAIL = "Couldn't send, try again.";

  const el = (tag, attrs = {}, text) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text) node.textContent = text;
    return node;
  };

  const send = (path, body) =>
    fetch(endpoint + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then((res) => {
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    });

  const remembered = (() => { try { return localStorage.getItem(storeKey); } catch { return null; } })();

  // Reactions
  const heading = el("p", { class: "reader-responses-heading" }, "Did this stay with you?");
  const row = el("div", { class: "pill-row reader-reactions", role: "group", "aria-label": "Reactions" });
  const status = el("p", { class: "reader-responses-status", "aria-live": "polite" });
  const buttons = REACTIONS.map(([value, label]) => {
    const b = el("button", { type: "button", class: "pill", "aria-pressed": "false", "data-reaction": value }, label);
    row.append(b);
    return b;
  });

  const settle = (value, message) => {
    for (const b of buttons) {
      b.disabled = true;
      b.setAttribute("aria-pressed", String(b.dataset.reaction === value));
    }
    if (message) status.textContent = message;
  };

  if (remembered) settle(remembered, "");

  row.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-reaction]");
    if (!button || button.disabled) return;
    const value = button.dataset.reaction;
    settle(value, "");
    send("/reactions", { page, reaction: value })
      .then(() => {
        try { localStorage.setItem(storeKey, value); } catch { /* private mode */ }
        status.textContent = "Thank you.";
      })
      .catch(() => {
        for (const b of buttons) { b.disabled = false; b.setAttribute("aria-pressed", "false"); }
        status.textContent = FAIL;
      });
  });

  // Count (hidden under 3 by the server)
  const count = el("p", { class: "reader-responses-count" });
  fetch(`${endpoint}/reactions?page=${encodeURIComponent(page)}`)
    .then((res) => (res.ok ? res.json() : { total: 0 }))
    .then(({ total }) => { count.textContent = countLabel(total); })
    .catch(() => {});

  // Private note
  const details = el("details", { class: "reader-note" });
  details.append(el("summary", {}, "Write to Teddy (only Teddy reads this)"));
  const form = el("form", { class: "reader-note-form" });
  const bodyId = "reader-note-body";
  const contactId = "reader-note-contact";
  form.append(
    el("label", { for: bodyId, class: "sr-only" }, "Your note"),
    el("textarea", { id: bodyId, name: "body", maxlength: "1000", rows: "5", required: "" }),
    el("label", { for: contactId }, "Name or how to reach you (optional)"),
    el("input", { id: contactId, name: "contact", maxlength: "120", autocomplete: "name" }),
    el("input", { name: "website", tabindex: "-1", autocomplete: "off", class: "reader-note-trap", "aria-hidden": "true" }),
    el("button", { type: "submit", class: "pill" }, "Send"),
  );
  const noteStatus = el("p", { class: "reader-responses-status", "aria-live": "polite" });
  details.append(form, noteStatus);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    noteStatus.textContent = "";
    send("/notes", {
      page,
      body: String(data.get("body") || ""),
      contact: String(data.get("contact") || ""),
      website: String(data.get("website") || ""),
    })
      .then(() => {
        form.remove();
        noteStatus.textContent = "Sent. Thank you for reading.";
      })
      .catch(() => {
        submit.disabled = false;
        noteStatus.textContent = FAIL;
      });
  });

  root.append(heading, row, status, count, details);
  root.hidden = false;
})();
