"use strict";

const THEME_KEY = "wyrd-theme";
const DEFAULT_THEME = "light";
const STATUS_LABELS = {
  todo: "To do",
  in_progress: "In progress",
  client_review: "Client review",
  blocked: "Blocked",
  done: "Done",
};
const PRIORITY_LABELS = {
  urgent: "Urgent",
  high: "High",
  normal: "Normal",
  low: "Low",
};
const MODE_COPY = {
  normal: "Start with late work, then handle today's deadlines and blockers.",
  empty: "Empty state preview.",
  overloaded: "5× load preview.",
};
const QUICK_VIEWS = ["all", "overdue", "today", "blocked", "waitingClient", "waitingUs", "done"];

const state = {
  theme: DEFAULT_THEME,
  mode: "normal",
  quickView: "all",
  loaded: false,
  today: getLocalDateKey(),
  items: [],
  peopleByInitial: {},
  clientList: [],
  clientBrandMap: {},
  filters: {
    search: "",
    status: "all",
    priority: "all",
    client: "all",
    owner: "all",
    type: "all",
  },
};

let els = {};

function $(selector, root = document) {
  return root.querySelector(selector);
}

function $all(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}

function escapeHTML(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalizeText(value) {
  return String(value ?? "").toLowerCase().trim();
}

function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getDateOrdinal(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
  if (!match) return null;

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return timestamp / 86400000;
}

function formatDueShort(iso) {
  if (!iso) return "No due date";
  const ordinal = getDateOrdinal(iso);
  if (ordinal === null) return String(iso);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(ordinal * 86400000));
}

function formatDueLong(iso) {
  if (!iso) return "No due date";
  const ordinal = getDateOrdinal(iso);
  if (ordinal === null) return String(iso);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(ordinal * 86400000));
}

function buildPeopleMap(peopleData) {
  const people = Array.isArray(peopleData?.people) ? peopleData.people : [];
  const map = {};
  for (const person of people) {
    if (person?.initials && person?.name) {
      map[person.initials] = person.name;
    }
  }
  return map;
}

function buildClientData(clientsData) {
  const clients = Array.isArray(clientsData?.clients) ? clientsData.clients : [];
  const clientList = clients.map((client) => client?.name).filter(Boolean);
  const brandMap = {};
  for (const client of clients) {
    if (client?.name) {
      brandMap[client.name] = Array.isArray(client.brands) ? client.brands : [];
    }
  }
  return { clientList, brandMap };
}

function getOwnerLabel(initial) {
  return state.peopleByInitial[initial] || initial || "Unassigned";
}

function getClientBrands(clientName) {
  return state.clientBrandMap[clientName] || [];
}

function getClientLabel(clientName) {
  return clientName || "Unknown client";
}

function isDone(item) {
  return normalizeText(item.status) === "done";
}

function isBlocked(item) {
  const s = normalizeText(item.status);
  return s.includes("blocked") || s.includes("stuck") || s.includes("hold");
}

function isWaitingOnClient(item) {
  const s = normalizeText(item.status);
  return s.includes("client") || s.includes("review") || s.includes("feedback") || s.includes("approval");
}

function isWaitingOnUs(item) {
  return !isDone(item) && !isBlocked(item) && !isWaitingOnClient(item);
}

function getDueMeta(item) {
  if (!item.due) {
    return { bucket: "no-date", label: "No due date", days: null };
  }

  const dueOrdinal = getDateOrdinal(item.due);
  const todayOrdinal = getDateOrdinal(state.today);
  if (dueOrdinal === null || todayOrdinal === null) {
    return { bucket: "invalid", label: String(item.due), days: null };
  }

  const diffDays = dueOrdinal - todayOrdinal;

  if (diffDays < 0) return { bucket: "overdue", label: `${Math.abs(diffDays)}d overdue`, days: diffDays };
  if (diffDays === 0) return { bucket: "today", label: "Due today", days: diffDays };
  if (diffDays === 1) return { bucket: "tomorrow", label: "Due tomorrow", days: diffDays };
  if (diffDays <= 7) return { bucket: "soon", label: `Due in ${diffDays}d`, days: diffDays };
  return { bucket: "later", label: `Due in ${diffDays}d`, days: diffDays };
}

function getPriorityTone(priority) {
  const p = normalizeText(priority);
  if (p === "urgent") return "urgent";
  if (p === "high") return "urgent";
  if (p === "normal") return "warning";
  if (p === "low") return "success";
  return "warning";
}

function ensureShell() {
  const existingBoard = document.getElementById("board");
  if (existingBoard) return;

  document.body.innerHTML = `
    <div class="app-shell" data-shell-root>
      <aside class="sidebar" id="sidebar" aria-label="Workspace navigation" aria-hidden="true" inert>
        <div class="brand-block">
          <p class="brand-kicker">Wyrd / Ops</p>
          <div class="brand">Workspace</div>
          <p class="brand-copy">Production triage for teams shipping creative work.</p>
        </div>

        <section class="nav-section">
          <p class="nav-label">Views</p>
          <div class="nav-stack" id="view-nav">
            <button class="nav-btn is-active" type="button" data-view="all">
              <span class="nav-btn-main">
                <span class="nav-btn-label">All work</span>
                <span class="nav-btn-count">0</span>
              </span>
              <span class="nav-btn-sub">Everything in one place.</span>
            </button>
            <button class="nav-btn" type="button" data-view="overdue">
              <span class="nav-btn-main">
                <span class="nav-btn-label">Overdue</span>
                <span class="nav-btn-count">0</span>
              </span>
              <span class="nav-btn-sub">Items that are already late.</span>
            </button>
            <button class="nav-btn" type="button" data-view="today">
              <span class="nav-btn-main">
                <span class="nav-btn-label">Due today</span>
                <span class="nav-btn-count">0</span>
              </span>
              <span class="nav-btn-sub">Items that need attention today.</span>
            </button>
          </div>
        </section>

        <section class="nav-section">
          <p class="nav-label">Clients</p>
          <div class="nav-stack nav-stack-tight" id="client-nav"></div>
        </section>
      </aside>

      <main class="main">
        <header class="hero">
          <button class="sidebar-toggle" id="sidebar-toggle" type="button" aria-label="Open navigation" aria-controls="sidebar" aria-expanded="false">
            <span class="hamburger-icon" aria-hidden="true"><span></span><span></span><span></span></span>
          </button>
          <div class="hero-copy">
            <p class="eyebrow">Daily production review</p>
            <h1>Morning triage</h1>
            <p class="subtitle" id="subtitle">Workspace shell ready.</p>
          </div>

          <div class="hero-actions">
            <div class="mode-switch" role="tablist" aria-label="Dataset state">
              <button class="mode-btn is-active" type="button" data-mode="normal">Normal</button>
              <button class="mode-btn" type="button" data-mode="empty">Empty</button>
              <button class="mode-btn" type="button" data-mode="overloaded">5× load</button>
            </div>

            <button class="theme-btn" id="theme-toggle" type="button" aria-pressed="false">
              Dark mode
            </button>
          </div>
        </header>

        <section class="summary-grid" id="summary-grid" aria-label="Work summary">
          <div class="summary-focus">
            <p class="summary-group-label">Needs attention first</p>
            <button class="summary-card is-actionable is-active" type="button" data-view="overdue">
              <p class="summary-label">Overdue</p>
              <span class="summary-value">0</span>
              <p class="summary-meta">Past the deadline</p>
            </button>
            <button class="summary-card is-actionable" type="button" data-view="today">
              <p class="summary-label">Due today</p>
              <span class="summary-value">0</span>
              <p class="summary-meta">Decisions or delivery due today</p>
            </button>
          </div>
          <div class="summary-secondary">
            <p class="summary-group-label">Queue health</p>
            <button class="summary-card is-actionable" type="button" data-view="blocked">
              <p class="summary-label">Blocked</p>
              <span class="summary-value">0</span>
              <p class="summary-meta">Cannot progress</p>
            </button>
            <button class="summary-card is-actionable" type="button" data-view="waitingClient">
              <p class="summary-label">Waiting on client</p>
              <span class="summary-value">0</span>
              <p class="summary-meta">Needs external input</p>
            </button>
            <button class="summary-card is-actionable" type="button" data-view="waitingUs">
              <p class="summary-label">Waiting on us</p>
              <span class="summary-value">0</span>
              <p class="summary-meta">Owned by the team</p>
            </button>
            <button class="summary-card is-actionable" type="button" data-view="done">
              <p class="summary-label">Done</p>
              <span class="summary-value">0</span>
              <p class="summary-meta">Completed</p>
            </button>
          </div>
        </section>

        <section class="filters" aria-label="Filters">
          <div class="filter-toolbar">
            <label class="field field-search">
              <span>Search the queue</span>
              <input id="search" type="search" placeholder="Title, client, brand, owner…" autocomplete="off">
            </label>
            <button class="filters-toggle" id="filters-toggle" type="button" aria-expanded="false" aria-controls="filter-options">
              <span>Filters</span>
              <span class="filter-count" id="active-filter-count">0</span>
            </button>
            <button class="reset-btn" id="reset-filters" type="button">Clear</button>
          </div>
          <div class="filter-options" id="filter-options" hidden>
            <label class="field">
              <span>Status</span>
              <select id="status-filter">
                <option value="all">All statuses</option>
              </select>
            </label>
            <label class="field">
              <span>Priority</span>
              <select id="priority-filter">
                <option value="all">All priorities</option>
              </select>
            </label>
            <label class="field">
              <span>Client</span>
              <select id="client-filter">
                <option value="all">All clients</option>
              </select>
            </label>
            <label class="field">
              <span>Owner</span>
              <select id="owner-filter">
                <option value="all">All owners</option>
              </select>
            </label>
            <label class="field">
              <span>Type</span>
              <select id="type-filter">
                <option value="all">All types</option>
              </select>
            </label>
          </div>
        </section>

        <section class="board" id="board" aria-live="polite"></section>
      </main>
    </div>
    <button class="sidebar-backdrop" id="sidebar-backdrop" type="button" aria-label="Close navigation" aria-hidden="true" tabindex="-1"></button>
  `;
}

function cacheDom() {
  els = {
    sidebar: $("#sidebar"),
    sidebarToggle: $("#sidebar-toggle"),
    sidebarBackdrop: $("#sidebar-backdrop"),
    main: $("main"),
    themeToggle: $("#theme-toggle"),
    modeButtons: $all("[data-mode]"),
    subtitle: $("#subtitle"),
    board: $("#board"),
    summaryCards: $all(".summary-card"),
    viewButtons: $all("#view-nav .nav-btn"),
    viewNavCounts: $all("#view-nav .nav-btn-count"),
    clientNav: $("#client-nav"),
    searchInput: $("#search"),
    filtersToggle: $("#filters-toggle"),
    filterOptions: $("#filter-options"),
    activeFilterCount: $("#active-filter-count"),
    statusFilter: $("#status-filter"),
    priorityFilter: $("#priority-filter"),
    clientFilter: $("#client-filter"),
    ownerFilter: $("#owner-filter"),
    typeFilter: $("#type-filter"),
    resetFiltersBtn: $("#reset-filters"),
  };
}

function createOption(value, label) {
  const opt = document.createElement("option");
  opt.value = value;
  opt.textContent = label;
  return opt;
}

function populateFilters(items) {
  const statusValues = [...new Set(items.map((item) => item.status).filter(Boolean))].sort();
  const priorityValues = [...new Set(items.map((item) => item.priority).filter(Boolean))].sort();
  const clientValues = [...new Set(items.map((item) => item.client).filter(Boolean))].sort((a, b) =>
    getClientLabel(a).localeCompare(getClientLabel(b)),
  );
  const ownerValues = [...new Set(items.flatMap((item) => item.owners || []).filter(Boolean))].sort((a, b) =>
    getOwnerLabel(a).localeCompare(getOwnerLabel(b)),
  );
  const typeValues = [...new Set(items.map((item) => item.type).filter(Boolean))].sort();

  const selects = [
    [els.statusFilter, statusValues],
    [els.priorityFilter, priorityValues],
    [els.clientFilter, clientValues],
    [els.ownerFilter, ownerValues],
    [els.typeFilter, typeValues],
  ];

  for (const [select, values] of selects) {
    if (!select) continue;
    const current = select.value || "all";
    select.querySelectorAll("option:not([value='all'])").forEach((o) => o.remove());
    values.forEach((v) => {
      const label = select === els.statusFilter
        ? (STATUS_LABELS[v] || v.replaceAll("_", " "))
        : select === els.priorityFilter
          ? (PRIORITY_LABELS[normalizeText(v)] || v)
          : v;
      select.appendChild(createOption(v, label));
    });
    select.value = values.includes(current) ? current : "all";
  }
}

function getVisibleItems() {
  if (!state.loaded) return [];

  if (state.mode === "empty") return [];

  if (state.mode === "overloaded") {
    const doubled = [];
    for (let i = 0; i < 5; i += 1) {
      doubled.push(
        ...state.items.map((item, index) => ({
          ...item,
          _id: `${item._id}__${i}__${index}`,
        })),
      );
    }
    return doubled;
  }

  return state.items;
}

function matchesQuickView(item, quickView) {
  switch (quickView) {
    case "overdue":
      return item._dueMeta.bucket === "overdue" && !isDone(item);
    case "today":
      return item._dueMeta.bucket === "today" && !isDone(item);
    case "blocked":
      return isBlocked(item);
    case "waitingClient":
      return isWaitingOnClient(item);
    case "waitingUs":
      return isWaitingOnUs(item);
    case "done":
      return isDone(item);
    default:
      return true;
  }
}

function applyFilters(items, includeQuickView = true) {
  const search = normalizeText(state.filters.search);

  return items.filter((item) => {
    if (includeQuickView && state.quickView !== "all" && !matchesQuickView(item, state.quickView)) return false;

    if (search && !item._searchBlob.includes(search)) return false;

    if (state.filters.status !== "all" && normalizeText(item.status) !== normalizeText(state.filters.status)) return false;
    if (state.filters.priority !== "all" && normalizeText(item.priority) !== normalizeText(state.filters.priority)) return false;
    if (state.filters.client !== "all" && item.client !== state.filters.client) return false;
    if (state.filters.owner !== "all" && !(item.owners || []).includes(state.filters.owner)) return false;
    if (state.filters.type !== "all" && normalizeText(item.type) !== normalizeText(state.filters.type)) return false;

    return true;
  });
}

function getOrderedItems(items) {
  const rank = { urgent: 0, high: 1, normal: 2, low: 3 };

  return items.slice().sort((a, b) => {
    const aDays = a._dueMeta.days ?? 9999;
    const bDays = b._dueMeta.days ?? 9999;
    if (aDays !== bDays) return aDays - bDays;

    const aRank = rank[normalizeText(a.priority)] ?? 9;
    const bRank = rank[normalizeText(b.priority)] ?? 9;
    if (aRank !== bRank) return aRank - bRank;

    return String(a.title ?? "").localeCompare(String(b.title ?? ""));
  });
}

function getTriageGroups(items) {
  const groups = [
    { key: "overdue", title: "Overdue", copy: "Late work that should stay at the top.", items: [] },
    { key: "today", title: "Due today", copy: "Needs a decision or delivery today.", items: [] },
    { key: "blocked", title: "Blocked", copy: "Work that cannot move yet.", items: [] },
    { key: "waitingClient", title: "Waiting on client", copy: "We are waiting on input, approval, or assets.", items: [] },
    { key: "waitingUs", title: "Waiting on us", copy: "Active work that is still moving inside the team.", items: [] },
    { key: "later", title: "Later", copy: "Still active, but not the thing to stare at first.", items: [] },
    { key: "done", title: "Done", copy: "Completed items kept for context.", items: [] },
  ];

  for (const item of items) {
    if (isDone(item)) {
      groups[6].items.push(item);
      continue;
    }
    if (item._dueMeta.bucket === "overdue") {
      groups[0].items.push(item);
      continue;
    }
    if (item._dueMeta.bucket === "today") {
      groups[1].items.push(item);
      continue;
    }
    if (isBlocked(item)) {
      groups[2].items.push(item);
      continue;
    }
    if (isWaitingOnClient(item)) {
      groups[3].items.push(item);
      continue;
    }
    if (isWaitingOnUs(item)) {
      groups[4].items.push(item);
      continue;
    }
    groups[5].items.push(item);
  }

  return groups.map((group) => ({
    ...group,
    items: getOrderedItems(group.items),
  })).filter((group) => group.items.length > 0);
}

function itemPillClass(item) {
  if (isDone(item)) return "pill-done";
  if (isBlocked(item)) return "pill-blocked";
  if (isWaitingOnClient(item)) return "pill-client";
  return "pill-active";
}

function renderItemCard(item) {
  const ownerMarkup = (item.owners || []).length
    ? (item.owners || []).map((o) => `<span class="owner-chip">${escapeHTML(getOwnerLabel(o))}</span>`).join("")
    : `<span class="owner-chip is-empty">Unassigned</span>`;

  const brandText = item.brand || "";
  const statusLabel = STATUS_LABELS[item.status] || String(item.status || "Unknown").replaceAll("_", " ");
  const priorityLabel = PRIORITY_LABELS[normalizeText(item.priority)] || item.priority || "No priority";

  return `
    <article class="work-card">
      <div class="work-card-top">
        <div class="work-card-main">
          <p class="work-brand">${escapeHTML(getClientLabel(item.client))}</p>
          <h3 class="work-title">${escapeHTML(item.title || "Untitled item")}</h3>
          <p class="work-subtitle">${escapeHTML(brandText)}</p>
        </div>

        <div class="work-meta">
          <span class="pill ${itemPillClass(item)}">${escapeHTML(statusLabel)}</span>
          <span class="pill pill-${getPriorityTone(item.priority)}">${escapeHTML(priorityLabel)}</span>
        </div>
      </div>

      <div class="work-grid">
        <div class="work-field">
          <span>Type</span>
          <strong>${escapeHTML(item.type || "—")}</strong>
        </div>
        <div class="work-field">
          <span>Due</span>
          <strong title="${escapeHTML(formatDueLong(item.due))}">${escapeHTML(formatDueShort(item.due))}</strong>
        </div>
        <div class="work-field">
          <span>Due status</span>
          <strong>${escapeHTML(item._dueMeta.label)}</strong>
        </div>
        <div class="work-field work-field-wide">
          <span>Owners</span>
          <div class="owner-row">${ownerMarkup}</div>
        </div>
      </div>
    </article>
  `;
}

function renderSummary(items) {
  const summary = {
    overdue: 0,
    today: 0,
    blocked: 0,
    waitingClient: 0,
    waitingUs: 0,
    done: 0,
  };
  for (const item of items) {
    if (item._dueMeta.bucket === "overdue" && !isDone(item)) summary.overdue += 1;
    if (item._dueMeta.bucket === "today" && !isDone(item)) summary.today += 1;
    if (isBlocked(item)) summary.blocked += 1;
    if (isWaitingOnClient(item)) summary.waitingClient += 1;
    if (isWaitingOnUs(item)) summary.waitingUs += 1;
    if (isDone(item)) summary.done += 1;
  }

  const values = [
    summary.overdue,
    summary.today,
    summary.blocked,
    summary.waitingClient,
    summary.waitingUs,
    summary.done,
  ];

  els.summaryCards.forEach((card) => {
    const value = card.querySelector(".summary-value");
    const index = QUICK_VIEWS.indexOf(card.dataset.view);
    if (value) value.textContent = String(values[index - 1] ?? 0);
  });

  if (els.viewNavCounts[0]) els.viewNavCounts[0].textContent = String(items.length);
  if (els.viewNavCounts[1]) els.viewNavCounts[1].textContent = String(summary.overdue);
  if (els.viewNavCounts[2]) els.viewNavCounts[2].textContent = String(summary.today);
}

function renderClientNav(items) {
  if (!els.clientNav) return;

  const counts = new Map();
  for (const item of items) {
    counts.set(item.client, (counts.get(item.client) || 0) + 1);
  }

  els.clientNav.innerHTML = state.clientList.map((client) => `
    <button class="nav-btn${state.filters.client === client ? " is-active" : ""}" type="button" data-client="${escapeHTML(client)}">
      <span class="nav-btn-main">
        <span class="nav-btn-label">${escapeHTML(client)}</span>
        <span class="nav-btn-count">${counts.get(client) || 0}</span>
      </span>
      <span class="nav-btn-sub">Work for this client.</span>
    </button>
  `).join("");
}

function renderEmpty(messageTitle, messageBody, icon = "○") {
  els.board.innerHTML = `
    <section class="group">
      <div class="group-head">
        <div>
          <h2 class="group-title">${escapeHTML(messageTitle)}</h2>
          <p class="group-copy">${escapeHTML(messageBody)}</p>
        </div>
      </div>
      <div class="empty-state">
        <div class="empty-emoji">${escapeHTML(icon)}</div>
        <h3>No items match this view.</h3>
        <p>Try clearing search or filters, or switch the dataset mode back to normal.</p>
      </div>
    </section>
  `;
}

function renderBoard(items) {
  if (!state.loaded) {
    els.board.innerHTML = `
      <section class="group">
        <div class="group-head">
          <div>
            <h2 class="group-title">Loading workspace…</h2>
            <p class="group-copy">Fetching the starter data and preparing the board.</p>
          </div>
        </div>
        <div class="loading-skeleton-grid">
          <div class="loading-skeleton"></div>
          <div class="loading-skeleton"></div>
          <div class="loading-skeleton"></div>
          <div class="loading-skeleton"></div>
        </div>
      </section>
    `;
    return;
  }

  if (state.mode === "empty") {
    els.board.innerHTML = `
      <section class="group">
        <div class="group-head">
          <div>
            <h2 class="group-title">Nothing to show</h2>
            <p class="group-copy">This is the empty-state preview. Switch back to normal to see live items.</p>
          </div>
        </div>
        <div class="empty-state">
          <div class="empty-emoji">○</div>
          <h3>No active work matches this view.</h3>
          <p>Try changing the dataset mode or the filters.</p>
        </div>
      </section>
    `;
    return;
  }

  if (items.length === 0) {
    renderEmpty(
      "No matching work",
      "Your search or filters removed everything from the current dataset.",
      "!",
    );
    return;
  }

  if (state.mode === "overloaded") {
    els.board.innerHTML = `
      <section class="group">
        <div class="group-head">
          <div>
            <h2 class="group-title">Overloaded queue</h2>
            <p class="group-copy">The data below is repeated 5× to stress the layout.</p>
          </div>
          <span class="group-count">${items.length} ${items.length === 1 ? "item" : "items"}</span>
        </div>
        <div class="work-list work-list-overloaded">
          ${items.map(renderItemCard).join("")}
        </div>
      </section>
    `;
    return;
  }

  const groups = getTriageGroups(items);

  els.board.innerHTML = `
    <div class="triage-grid">
      ${groups
        .map(
          (group) => `
            <section class="group triage-section" data-group="${escapeHTML(group.key)}">
              <div class="triage-section-head">
                <div>
                  <h2 class="group-title">${escapeHTML(group.title)}</h2>
                  <p class="group-copy">${escapeHTML(group.copy)}</p>
                </div>
                <span class="group-count">${group.items.length} ${group.items.length === 1 ? "item" : "items"}</span>
              </div>
              <div class="triage-card-list">
                ${group.items.map(renderItemCard).join("")}
              </div>
            </section>
          `,
        )
        .join("")}
    </div>
  `;
}

function syncQuickViewUI() {
  els.viewButtons.forEach((button) => {
    const view = button.dataset.view || "all";
    button.classList.toggle("is-active", state.quickView === view);
  });

  els.summaryCards.forEach((card) => {
    const view = card.dataset.view || "";
    card.classList.toggle("is-active", state.quickView === view);
  });
}

function syncFilterUI() {
  const activeCount = Object.values(state.filters)
    .filter((value) => value !== "all" && String(value).trim()).length;

  if (els.activeFilterCount) {
    els.activeFilterCount.textContent = String(activeCount);
  }
  els.filtersToggle?.classList.toggle("has-filters", activeCount > 0);
}

function renderAll() {
  const visible = getVisibleItems();
  const matchingFilters = applyFilters(visible, false);
  const filtered = state.quickView === "all"
    ? matchingFilters
    : matchingFilters.filter((item) => matchesQuickView(item, state.quickView));
  renderClientNav(visible);
  renderSummary(matchingFilters);
  renderBoard(filtered);
  syncQuickViewUI();
  syncFilterUI();
}

function setTheme(theme) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  if (els.themeToggle) {
    els.themeToggle.textContent = theme === "dark" ? "Light mode" : "Dark mode";
    els.themeToggle.setAttribute("aria-pressed", String(theme === "dark"));
  }
}

function setSidebarOpen(isOpen) {
  if (!els.sidebar || !els.sidebarToggle) return;

  document.body.classList.toggle("sidebar-open", isOpen);
  els.sidebarToggle.setAttribute("aria-expanded", String(isOpen));
  els.sidebarToggle.setAttribute("aria-label", isOpen ? "Close navigation" : "Open navigation");
  els.sidebar.setAttribute("aria-hidden", String(!isOpen));
  els.sidebar.toggleAttribute("inert", !isOpen);
  els.main?.toggleAttribute("inert", isOpen);
  els.sidebarBackdrop?.setAttribute("aria-hidden", String(!isOpen));

  if (isOpen) {
    $("#view-nav .nav-btn", els.sidebar)?.focus();
  } else {
    els.sidebarToggle.focus();
  }
}

function setMode(mode) {
  state.mode = mode;
  els.modeButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.mode === mode);
  });
  document.body.dataset.mode = mode;
  if (els.subtitle) {
    els.subtitle.textContent = mode === "normal" && state.loaded
      ? `${state.items.length} jobs across ${state.clientList.length} clients. Start with overdue, then today's deadlines.`
      : MODE_COPY[mode] || MODE_COPY.normal;
  }
  renderAll();
}

function setQuickView(view) {
  state.quickView = view;
  renderAll();
}

function setFilter(name, value) {
  state.filters[name] = value;
  const control = {
    search: els.searchInput,
    status: els.statusFilter,
    priority: els.priorityFilter,
    client: els.clientFilter,
    owner: els.ownerFilter,
    type: els.typeFilter,
  }[name];
  if (control && control.value !== value) control.value = value;
  renderAll();
}

function resetFilters() {
  state.quickView = "all";
  state.filters = {
    search: "",
    status: "all",
    priority: "all",
    client: "all",
    owner: "all",
    type: "all",
  };

  if (els.searchInput) els.searchInput.value = "";
  if (els.statusFilter) els.statusFilter.value = "all";
  if (els.priorityFilter) els.priorityFilter.value = "all";
  if (els.clientFilter) els.clientFilter.value = "all";
  if (els.ownerFilter) els.ownerFilter.value = "all";
  if (els.typeFilter) els.typeFilter.value = "all";

  renderAll();
}

function bindEvents() {
  els.themeToggle?.addEventListener("click", () => {
    setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });

  els.sidebarToggle?.addEventListener("click", () => {
    setSidebarOpen(els.sidebarToggle.getAttribute("aria-expanded") !== "true");
  });
  els.sidebarBackdrop?.addEventListener("click", () => setSidebarOpen(false));
  els.filtersToggle?.addEventListener("click", () => {
    const isOpen = els.filtersToggle.getAttribute("aria-expanded") !== "true";
    els.filtersToggle.setAttribute("aria-expanded", String(isOpen));
    if (els.filterOptions) els.filterOptions.hidden = !isOpen;
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && els.sidebarToggle?.getAttribute("aria-expanded") === "true") {
      setSidebarOpen(false);
    }
  });

  els.modeButtons.forEach((button) => {
    button.addEventListener("click", () => setMode(button.dataset.mode || "normal"));
  });

  els.viewButtons.forEach((button) => {
    button.addEventListener("click", () => {
      setQuickView(button.dataset.view || "all");
      setSidebarOpen(false);
    });
  });

  els.summaryCards.forEach((card) => {
    card.addEventListener("click", () => {
      if (card.dataset.view) setQuickView(card.dataset.view);
    });
  });

  els.clientNav?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-client]");
    if (button && els.clientNav.contains(button)) {
      setFilter("client", button.dataset.client);
      setSidebarOpen(false);
    }
  });

  els.searchInput?.addEventListener("input", (e) => setFilter("search", e.target.value));
  els.statusFilter?.addEventListener("change", (e) => setFilter("status", e.target.value));
  els.priorityFilter?.addEventListener("change", (e) => setFilter("priority", e.target.value));
  els.clientFilter?.addEventListener("change", (e) => setFilter("client", e.target.value));
  els.ownerFilter?.addEventListener("change", (e) => setFilter("owner", e.target.value));
  els.typeFilter?.addEventListener("change", (e) => setFilter("type", e.target.value));
  els.resetFiltersBtn?.addEventListener("click", resetFilters);
}

async function loadData() {
  const [workRes, peopleRes] = await Promise.all([
    fetch("data/work-items.json"),
    fetch("data/people-and-clients.json"),
  ]);

  if (!workRes.ok) throw new Error(`Could not load data/work-items.json (${workRes.status})`);
  if (!peopleRes.ok) throw new Error(`Could not load data/people-and-clients.json (${peopleRes.status})`);

  const workData = await workRes.json();
  const peopleData = await peopleRes.json();

  const rawItems = Array.isArray(workData?.items)
    ? workData.items
    : Array.isArray(workData)
      ? workData
      : null;
  if (!rawItems) throw new Error("data/work-items.json must contain an items array.");
  if (workData?.today && getDateOrdinal(workData.today) === null) {
    throw new Error("data/work-items.json contains an invalid today date.");
  }
  if (!Array.isArray(peopleData?.people) || !Array.isArray(peopleData?.clients)) {
    throw new Error("data/people-and-clients.json must contain people and clients arrays.");
  }
  if (rawItems.some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
    throw new Error("data/work-items.json contains an invalid work item.");
  }
  state.today = (typeof workData?.today === "string" && workData.today) ? workData.today : getLocalDateKey();
  state.peopleByInitial = buildPeopleMap(peopleData);
  const { clientList, brandMap } = buildClientData(peopleData);
  state.clientBrandMap = brandMap;

  state.items = rawItems.map((item, index) => {
    const normalized = {
      ...item,
      _id: item.id || `item-${index}`,
      owners: (Array.isArray(item.owners) ? item.owners : item.owners ? [item.owners] : [])
        .filter((owner) => typeof owner === "string" && owner.trim())
        .map((owner) => owner.trim()),
      status: typeof item.status === "string" ? item.status.trim().toLowerCase() : "",
      priority: typeof item.priority === "string" ? item.priority.trim().toLowerCase() : "",
      client: typeof item.client === "string" ? item.client.trim() : "",
      brand: typeof item.brand === "string" ? item.brand.trim() : "",
      type: typeof item.type === "string" ? item.type.trim() : "",
      title: typeof item.title === "string" ? item.title.trim() : "",
      _dueMeta: getDueMeta(item),
    };

    normalized._searchBlob = [
      normalized.id,
      normalized.title,
      normalized.client,
      normalized.brand,
      normalized.type,
      normalized.status,
      normalized.priority,
      normalized.due,
      ...(normalized.owners || []).map(getOwnerLabel),
      ...(normalized.owners || []),
      ...(normalized.brand ? [normalized.brand] : []),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return normalized;
  });
  state.clientList = [...new Set([
    ...clientList,
    ...state.items.map((item) => item.client).filter(Boolean),
  ])];

  state.loaded = true;
}

async function init() {
  ensureShell();
  cacheDom();

  const savedTheme = localStorage.getItem(THEME_KEY);
  const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  setTheme(savedTheme || (prefersDark ? "dark" : "light"));

  bindEvents();

  try {
    await loadData();
  } catch (error) {
    console.error(error);
    els.board.innerHTML = `
      <section class="group">
        <div class="group-head">
          <div>
            <h2 class="group-title">Could not load data</h2>
            <p class="group-copy">Run the project from a local server so fetch can read the JSON files.</p>
          </div>
        </div>
        <div class="empty-state">
          <div class="empty-emoji">!</div>
          <h3>Data load failed</h3>
          <p>${escapeHTML(error.message)}</p>
        </div>
      </section>
    `;
    return;
  }

  populateFilters(state.items);
  els.subtitle.textContent = `${state.items.length} items across ${new Set(state.items.map((i) => i.client).filter(Boolean)).size} clients`;
  renderAll();
  setMode("normal");
}

init();