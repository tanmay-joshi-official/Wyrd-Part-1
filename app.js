"use strict";

const THEME_KEY = "wyrd-theme";
const MODE_COPY = {
  normal: "Live work from the starter data.",
  empty: "Empty state preview.",
  overloaded: "5× load preview.",
};
const SUMMARY_VIEW_KEYS = ["overdue", "today", "blocked", "waitingClient", "waitingUs", "done"];
const VIEW_BUTTON_KEYS = ["all", "overdue", "today"];

const root = document.documentElement;
const body = document.body;

const themeToggle = document.getElementById("theme-toggle");
const modeButtons = Array.from(document.querySelectorAll("[data-mode]"));
const subtitle = document.getElementById("subtitle");
const board = document.getElementById("board");
const summaryCards = Array.from(document.querySelectorAll(".summary-card"));
const viewNavCounts = Array.from(document.querySelectorAll("#view-nav .nav-btn-count"));
const clientNavCount = document.querySelector("#client-nav .nav-btn-count");
const navButtons = Array.from(document.querySelectorAll(".nav-btn"));

const searchInput = document.getElementById("search");
const statusFilter = document.getElementById("status-filter");
const priorityFilter = document.getElementById("priority-filter");
const clientFilter = document.getElementById("client-filter");
const ownerFilter = document.getElementById("owner-filter");
const typeFilter = document.getElementById("type-filter");
const resetFiltersBtn = document.getElementById("reset-filters");

const state = {
  theme: "light",
  mode: "normal",
  quickView: "all",
  peopleByInitial: {},
  clientById: {},
  items: [],
  loaded: false,
  filters: {
    search: "",
    status: "all",
    priority: "all",
    client: "all",
    owner: "all",
    type: "all",
  },
};

function escapeHTML(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDate(value) {
  if (!value) return "No due date";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
  }).format(date);
}

function normalizeText(value) {
  return String(value ?? "").toLowerCase().trim();
}

function getOwnerLabel(initial) {
  if (!initial) return "Unassigned";
  return state.peopleByInitial[initial] || initial;
}

function getClientLabel(clientId) {
  if (!clientId) return "Unknown client";
  return state.clientById[clientId] || clientId;
}

function isDone(item) {
  return normalizeText(item.status).includes("done") || normalizeText(item.status).includes("complete");
}

function isBlocked(item) {
  const s = normalizeText(item.status);
  return s.includes("blocked") || s.includes("stuck") || s.includes("hold");
}

function isWaitingOnClient(item) {
  const s = normalizeText(item.status);
  return s.includes("client") || s.includes("feedback") || s.includes("review");
}

function isWaitingOnUs(item) {
  const s = normalizeText(item.status);
  return !isDone(item) && !isWaitingOnClient(item) && !isBlocked(item);
}

function getDueMeta(item, todayMidnight) {
  if (!item.due) {
    return { bucket: "no-date", label: "No due date", days: null };
  }

  const dueDate = new Date(item.due);
  if (Number.isNaN(dueDate.getTime())) {
    return { bucket: "invalid", label: String(item.due), days: null };
  }

  const dueMidnight = new Date(dueDate);
  dueMidnight.setHours(0, 0, 0, 0);

  const diffDays = Math.round((dueMidnight - todayMidnight) / 86400000);

  if (diffDays < 0) return { bucket: "overdue", label: `${Math.abs(diffDays)}d overdue`, days: diffDays };
  if (diffDays === 0) return { bucket: "today", label: "Due today", days: diffDays };
  if (diffDays === 1) return { bucket: "tomorrow", label: "Due tomorrow", days: diffDays };
  if (diffDays <= 7) return { bucket: "soon", label: `Due in ${diffDays}d`, days: diffDays };
  return { bucket: "later", label: `Due in ${diffDays}d`, days: diffDays };
}

function prepareItems(rawItems, today) {
  const todayMidnight = new Date(today);
  todayMidnight.setHours(0, 0, 0, 0);

  return rawItems.map((item, index) => {
    const dueMeta = getDueMeta(item, todayMidnight);

    return {
      ...item,
      _id: item.id ?? `item-${index}`,
      _owners: Array.isArray(item.owners) ? item.owners : [],
      _dueMeta: dueMeta,
      _clientLabel: getClientLabel(item.client),
      _priority: normalizeText(item.priority),
      _status: normalizeText(item.status),
      _type: normalizeText(item.type),
      _searchBlob: [
        item.title,
        item.client,
        getClientLabel(item.client),
        item.brand,
        item.type,
        item.status,
        item.priority,
        ...(Array.isArray(item.owners) ? item.owners.map(getOwnerLabel) : []),
      ]
        .join(" ")
        .toLowerCase(),
    };
  });
}

function getVisibleItems() {
  if (!state.loaded) return [];

  if (state.mode === "empty") return [];

  if (state.mode === "overloaded") {
    const overloaded = [];
    for (let i = 0; i < 5; i += 1) {
      overloaded.push(
        ...state.items.map((item, index) => ({
          ...item,
          _id: `${item._id}-x${i}-${index}`,
        })),
      );
    }
    return overloaded;
  }

  return state.items;
}

function matchesQuickView(item, view) {
  switch (view) {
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

function applyFilters(items) {
  const search = normalizeText(state.filters.search);

  return items.filter((item) => {
    if (state.quickView !== "all" && !matchesQuickView(item, state.quickView)) {
      return false;
    }

    if (search && !item._searchBlob.includes(search)) {
      return false;
    }

    if (state.filters.status !== "all" && normalizeText(item.status) !== state.filters.status) {
      return false;
    }

    if (state.filters.priority !== "all" && normalizeText(item.priority) !== state.filters.priority) {
      return false;
    }

    if (state.filters.client !== "all" && item.client !== state.filters.client) {
      return false;
    }

    if (state.filters.owner !== "all" && !item._owners.includes(state.filters.owner)) {
      return false;
    }

    if (state.filters.type !== "all" && normalizeText(item.type) !== state.filters.type) {
      return false;
    }

    return true;
  });
}

function getOrderedItems(items) {
  return items
    .slice()
    .sort((a, b) => {
      const aDays = a._dueMeta.days ?? 9999;
      const bDays = b._dueMeta.days ?? 9999;
      if (aDays !== bDays) return aDays - bDays;
      if (normalizeText(a.priority) !== normalizeText(b.priority)) {
        const rank = { high: 0, medium: 1, low: 2 };
        return (rank[normalizeText(a.priority)] ?? 9) - (rank[normalizeText(b.priority)] ?? 9);
      }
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

  items.forEach((item) => {
    if (isDone(item)) {
      groups[6].items.push(item);
      return;
    }
    if (item._dueMeta.bucket === "overdue") {
      groups[0].items.push(item);
      return;
    }
    if (item._dueMeta.bucket === "today") {
      groups[1].items.push(item);
      return;
    }
    if (isBlocked(item)) {
      groups[2].items.push(item);
      return;
    }
    if (isWaitingOnClient(item)) {
      groups[3].items.push(item);
      return;
    }
    if (isWaitingOnUs(item)) {
      groups[4].items.push(item);
      return;
    }
    groups[5].items.push(item);
  });

  return groups
    .map((group) => ({
      ...group,
      items: getOrderedItems(group.items),
    }))
    .filter((group) => group.items.length > 0);
}

function setSelectOptions(select, values) {
  const currentValue = select.value || "all";
  select.querySelectorAll("option:not([value='all'])").forEach((option) => option.remove());

  values.forEach((value) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    select.appendChild(option);
  });

  if ([...select.options].some((option) => option.value === currentValue)) {
    select.value = currentValue;
  } else {
    select.value = "all";
  }
}

function populateFilters(items) {
  const statuses = [...new Set(items.map((item) => item.status).filter(Boolean))].sort((a, b) =>
    String(a).localeCompare(String(b)),
  );
  const priorities = [...new Set(items.map((item) => item.priority).filter(Boolean))].sort((a, b) =>
    String(a).localeCompare(String(b)),
  );
  const clients = [...new Set(items.map((item) => item.client).filter(Boolean))].sort((a, b) =>
    String(getClientLabel(a)).localeCompare(String(getClientLabel(b))),
  );
  const owners = [...new Set(items.flatMap((item) => item._owners).filter(Boolean))].sort((a, b) =>
    String(getOwnerLabel(a)).localeCompare(String(getOwnerLabel(b))),
  );
  const types = [...new Set(items.map((item) => item.type).filter(Boolean))].sort((a, b) =>
    String(a).localeCompare(String(b)),
  );

  setSelectOptions(statusFilter, statuses);
  setSelectOptions(priorityFilter, priorities);
  setSelectOptions(clientFilter, clients);
  setSelectOptions(ownerFilter, owners);
  setSelectOptions(typeFilter, types);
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

  const uniqueClients = new Set();

  items.forEach((item) => {
    if (item.client) uniqueClients.add(item.client);
    if (item._dueMeta.bucket === "overdue" && !isDone(item)) summary.overdue += 1;
    if (item._dueMeta.bucket === "today" && !isDone(item)) summary.today += 1;
    if (isBlocked(item)) summary.blocked += 1;
    if (isWaitingOnClient(item)) summary.waitingClient += 1;
    if (isWaitingOnUs(item)) summary.waitingUs += 1;
    if (isDone(item)) summary.done += 1;
  });

  const values = [summary.overdue, summary.today, summary.blocked, summary.waitingClient, summary.waitingUs, summary.done];

  summaryCards.forEach((card, index) => {
    const valueEl = card.querySelector(".summary-value");
    const view = SUMMARY_VIEW_KEYS[index];
    if (valueEl) valueEl.textContent = String(values[index] ?? 0);
    card.classList.toggle("is-active", state.quickView === view);
  });

  if (viewNavCounts[0]) viewNavCounts[0].textContent = String(items.length);
  if (viewNavCounts[1]) viewNavCounts[1].textContent = String(summary.overdue);
  if (viewNavCounts[2]) viewNavCounts[2].textContent = String(summary.today);
  if (clientNavCount) clientNavCount.textContent = String(uniqueClients.size);
}

function priorityTone(priority) {
  const p = normalizeText(priority);
  if (p.includes("high")) return "urgent";
  if (p.includes("medium")) return "warning";
  return "success";
}

function buildItemCard(item) {
  const ownerLabels = item._owners.length
    ? item._owners.map((owner) => `<span class="owner-chip">${escapeHTML(getOwnerLabel(owner))}</span>`).join("")
    : `<span class="owner-chip is-empty">Unassigned</span>`;

  const statusTone = isDone(item)
    ? "done"
    : isBlocked(item)
      ? "blocked"
      : isWaitingOnClient(item)
        ? "client"
        : "active";

  return `
    <article class="work-card">
      <div class="work-card-top">
        <div class="work-card-main">
          <p class="work-brand">${escapeHTML(item._clientLabel)}</p>
          <h3 class="work-title">${escapeHTML(item.title ?? "Untitled item")}</h3>
          <p class="work-subtitle">${escapeHTML(item.brand ?? "")}</p>
        </div>

        <div class="work-meta">
          <span class="pill pill-${statusTone}">${escapeHTML(item.status ?? "Unknown")}</span>
          <span class="pill pill-${priorityTone(item.priority)}">${escapeHTML(item.priority ?? "No priority")}</span>
        </div>
      </div>

      <div class="work-grid">
        <div class="work-field">
          <span>Type</span>
          <strong>${escapeHTML(item.type ?? "—")}</strong>
        </div>
        <div class="work-field">
          <span>Due</span>
          <strong>${escapeHTML(formatDate(item.due))}</strong>
        </div>
        <div class="work-field">
          <span>Due status</span>
          <strong>${escapeHTML(item._dueMeta.label)}</strong>
        </div>
        <div class="work-field work-field-wide">
          <span>Owners</span>
          <div class="owner-row">${ownerLabels}</div>
        </div>
      </div>
    </article>
  `;
}

function renderEmptyState(messageTitle, messageBody, icon = "○") {
  board.innerHTML = `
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
    board.innerHTML = `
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
    board.innerHTML = `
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
          <p>Try changing the dataset mode or the filters in the next commit.</p>
        </div>
      </section>
    `;
    return;
  }

  if (items.length === 0) {
    renderEmptyState(
      "No matching work",
      "Your search or filters removed everything from the current dataset.",
      "!",
    );
    return;
  }

  if (state.mode === "overloaded") {
    board.innerHTML = `
      <section class="group">
        <div class="group-head">
          <div>
            <h2 class="group-title">Overloaded queue</h2>
            <p class="group-copy">The data below is repeated 5× to stress the layout.</p>
          </div>
          <span class="group-count">${items.length} items</span>
        </div>
        <div class="work-list work-list-overloaded">
          ${items.map(buildItemCard).join("")}
        </div>
      </section>
    `;
    return;
  }

  const groups = getTriageGroups(items);

  board.innerHTML = `
    <div class="triage-grid">
      ${groups
        .map(
          (group) => `
          <section class="group triage-section">
            <div class="triage-section-head">
              <div>
                <h2 class="group-title">${escapeHTML(group.title)}</h2>
                <p class="group-copy">${escapeHTML(group.copy)}</p>
              </div>
              <span class="group-count">${group.items.length} items</span>
            </div>
            <div class="triage-card-list">
              ${group.items.map(buildItemCard).join("")}
            </div>
          </section>
        `,
        )
        .join("")}
    </div>
  `;
}

function renderAll() {
  const visibleItems = getVisibleItems();
  const filteredItems = applyFilters(visibleItems);
  renderSummary(filteredItems);
  renderBoard(filteredItems);
  syncQuickViewUI();
}

function setTheme(theme) {
  state.theme = theme;
  root.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  themeToggle.textContent = theme === "dark" ? "Light mode" : "Dark mode";
  themeToggle.setAttribute("aria-pressed", String(theme === "dark"));
}

function setMode(mode) {
  state.mode = mode;
  modeButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.mode === mode);
  });
  body.dataset.mode = mode;
  if (subtitle) subtitle.textContent = MODE_COPY[mode] || MODE_COPY.normal;
  renderAll();
}

function syncQuickViewUI() {
  summaryCards.forEach((card, index) => {
    const view = SUMMARY_VIEW_KEYS[index];
    card.classList.toggle("is-active", state.quickView === view);
  });

  navButtons.forEach((button, index) => {
    const view = VIEW_BUTTON_KEYS[index] || "all";
    button.classList.toggle("is-active", state.quickView === view);
  });
}

function setQuickView(view) {
  state.quickView = view;
  syncQuickViewUI();
  renderAll();
}

function setFilter(name, value) {
  state.filters[name] = value;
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

  searchInput.value = "";
  statusFilter.value = "all";
  priorityFilter.value = "all";
  clientFilter.value = "all";
  ownerFilter.value = "all";
  typeFilter.value = "all";

  syncQuickViewUI();
  renderAll();
}

function bindEvents() {
  themeToggle.addEventListener("click", () => {
    setTheme(root.dataset.theme === "dark" ? "light" : "dark");
  });

  modeButtons.forEach((button) => {
    button.addEventListener("click", () => setMode(button.dataset.mode));
  });

  navButtons.forEach((button, index) => {
    button.addEventListener("click", () => {
      const view = VIEW_BUTTON_KEYS[index] || "all";
      setQuickView(view);
    });
  });

  summaryCards.forEach((card, index) => {
    card.addEventListener("click", () => {
      const view = SUMMARY_VIEW_KEYS[index];
      if (view) setQuickView(view);
    });
  });

  searchInput.addEventListener("input", (event) => {
    setFilter("search", event.target.value);
  });

  statusFilter.addEventListener("change", (event) => {
    setFilter("status", event.target.value);
  });

  priorityFilter.addEventListener("change", (event) => {
    setFilter("priority", event.target.value);
  });

  clientFilter.addEventListener("change", (event) => {
    setFilter("client", event.target.value);
  });

  ownerFilter.addEventListener("change", (event) => {
    setFilter("owner", event.target.value);
  });

  typeFilter.addEventListener("change", (event) => {
    setFilter("type", event.target.value);
  });

  resetFiltersBtn.addEventListener("click", resetFilters);
}

async function loadData() {
  const [workItemsResponse, peopleResponse] = await Promise.all([
    fetch("data/work-items.json"),
    fetch("data/people-and-clients.json"),
  ]);

  if (!workItemsResponse.ok) {
    throw new Error(`Could not load data/work-items.json (${workItemsResponse.status})`);
  }

  if (!peopleResponse.ok) {
    throw new Error(`Could not load data/people-and-clients.json (${peopleResponse.status})`);
  }

  const [workItems, peopleData] = await Promise.all([workItemsResponse.json(), peopleResponse.json()]);

  const people = peopleData?.people || {};
  const clients = peopleData?.clients || {};

  state.peopleByInitial = people;
  state.clientById = clients;
  state.items = prepareItems(
    Array.isArray(workItems) ? workItems : [],
    peopleData?.today || new Date().toISOString().slice(0, 10),
  );
  state.loaded = true;
  populateFilters(state.items);
}

async function init() {
  const savedTheme = localStorage.getItem(THEME_KEY);
  const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  setTheme(savedTheme || (prefersDark ? "dark" : "light"));
  bindEvents();

  try {
    await loadData();
  } catch (error) {
    console.error(error);
    board.innerHTML = `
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

  renderAll();
  setMode("normal");
}

init();