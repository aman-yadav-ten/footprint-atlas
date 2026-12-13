"use strict";

const form = document.getElementById("discovery-form");
const emailInput = document.getElementById("email");
const phoneInput = document.getElementById("phone");
const searchButton = document.getElementById("discover-button");
const sources = document.getElementById("discovery-sources");
const status = document.getElementById("discovery-status");
const results = document.getElementById("discovery-results");

function node(tag, value, className) {
  const item = document.createElement(tag);
  if (value !== undefined) item.textContent = value;
  if (className) item.className = className;
  return item;
}

function feedback(message, error = false) {
  status.textContent = message;
  status.classList.toggle("error", error);
}

function describeSources({ webSearch } = {}) {
  sources.textContent = webSearch
    ? "GitHub and Gravatar check email matches. Brave searches indexed profiles for either identifier."
    : "Email checks GitHub and Gravatar. Phone and broader platform coverage need a Brave Search API key.";
}

describeSources();
fetch("/api/discovery-status")
  .then(response => response.ok ? response.json() : {})
  .then(describeSources)
  .catch(() => {});

function profileRow(match) {
  let url;
  try {
    url = new URL(match.url);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const profile = node("article", undefined, "profile");
  const detail = node("div");
  detail.append(
    node("h3", match.label || match.platform),
    node("p", match.label ? match.platform + " · " + match.evidence : match.evidence)
  );
  const link = node("a", "Open profile");
  link.href = url.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.setAttribute("aria-label", "Open " + (match.label || match.platform) + " profile");
  profile.append(detail, link);
  return profile;
}

function showResults(data) {
  const profiles = data.matches.map(profileRow).filter(Boolean);
  const checked = data.checks.some(check => check.state === "checked" || check.state === "partial");
  const count = profiles.length;
  const heading = count
    ? count + (count === 1 ? " profile found" : " profiles found")
    : checked ? "No matches in the sources checked" : "No source completed the search";
  const checks = node("ul", undefined, "source-checks");
  checks.setAttribute("aria-label", "Search sources");
  const states = { checked: "Checked", partial: "Partially checked", unavailable: "Unavailable", "not configured": "Key required" };
  for (const { source, state } of data.checks) {
    checks.append(node("li", source + " · " + (states[state] || "Unavailable")));
  }
  results.replaceChildren(node("h2", heading), checks, ...profiles);
  if (data.matches.some(match => match.evidence.startsWith("Indexed"))) {
    results.append(node("p", "An indexed mention is a lead to review. It does not verify who owns the profile.", "source-note"));
  }
  results.hidden = false;
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (searchButton.disabled) return;

  results.replaceChildren();
  results.hidden = true;
  const email = emailInput.value.trim();
  const phoneInputValue = phoneInput.value.trim();
  const phone = phoneInputValue.replace(/[ ().-]/g, "");
  if (!email && !phoneInputValue) {
    feedback("Enter an email address or phone number.", true);
    return;
  }
  if (phoneInputValue && !/^\+[1-9]\d{7,14}$/.test(phone)) {
    feedback("Enter a phone number with a country code, starting with +.", true);
    return;
  }

  searchButton.disabled = true;
  emailInput.readOnly = true;
  phoneInput.readOnly = true;
  feedback("Checking public sources…");
  try {
    const response = await fetch("/api/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, phone }),
      signal: AbortSignal.timeout(17000)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "The lookup is temporarily unavailable.");
    showResults(data);
    feedback("");
  } catch (error) {
    const message = error.name === "TimeoutError" || error.name === "TypeError"
      ? "The lookup timed out or lost its connection. Try again."
      : error.message;
    feedback(message, true);
  } finally {
    searchButton.disabled = false;
    emailInput.readOnly = false;
    phoneInput.readOnly = false;
  }
});
