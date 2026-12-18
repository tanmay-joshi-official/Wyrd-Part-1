"use strict";

const THEME_KEY = "wyrd-theme";
const root = document.documentElement;
const themeToggle = document.getElementById("theme-toggle");
const modeButtons = Array.from(document.querySelectorAll("[data-mode]"));
const subtitle = document.getElementById("subtitle");

const MODE_COPY = {
  normal: "Workspace shell ready. Live data, grouping, and filters come next.",
  empty: "Empty state preview. The next commit will wire in the real data model.",
  overloaded: "5× load preview. The next commit will stress the layout with live work items.",
};

function setTheme(theme) {
  root.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  const isDark = theme === "dark";
  themeToggle.textContent = isDark ? "Light mode" : "Dark mode";
  themeToggle.setAttribute("aria-pressed", String(isDark));
}

function setMode(mode) {
  modeButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.mode === mode);
  });
  document.body.dataset.mode = mode;
  if (subtitle) {
    subtitle.textContent = MODE_COPY[mode] || MODE_COPY.normal;
  }
}

function initTheme() {
  const storedTheme = localStorage.getItem(THEME_KEY);
  const preferredDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  setTheme(storedTheme || (preferredDark ? "dark" : "light"));
}

function bindEvents() {
  themeToggle.addEventListener("click", () => {
    setTheme(root.dataset.theme === "dark" ? "light" : "dark");
  });

  modeButtons.forEach((button) => {
    button.addEventListener("click", () => setMode(button.dataset.mode));
  });
}

initTheme();
bindEvents();
setMode("normal");