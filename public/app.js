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
    ? "GitHub and Gravatar check email matches. Tavily checks public pages that mention the email address or phone number."
    : "Email checks GitHub and Gravatar. You can open a Google search for any supported platform using either field.";
}

describeSources();
fetch("/api/discovery-status")
  .then(response => response.ok ? response.json() : {})
  .then(describeSources)
  .catch(() => {});

function githubBrowserOptions() {
  return {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    headers: { Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(10000)
  };
}

async function retryGitHubInBrowser(data, input) {
  const check = data.checks.find(check => check.source === "GitHub");
  if (!check || check.state === "checked") return;
  const email = input.trim().toLowerCase();
  const options = githubBrowserOptions();
  const query = new URLSearchParams({ q: '"' + email + '" in:email', per_page: "10" });
  try {
    const search = await fetch("https://api.github.com/search/users?" + query, options);
    if (!search.ok) return;
    const indexed = await search.json();
    if (!Array.isArray(indexed.items)) return;
    const handles = indexed.items
      .map(item => item?.login)
      .filter(handle => typeof handle === "string" && HANDLE.test(handle))
      .slice(0, 10);
    const profiles = await Promise.allSettled(handles.map(async handle => {
      const response = await fetch("https://api.github.com/users/" + encodeURIComponent(handle), options);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error("GitHub profile unavailable");
      const profile = await response.json();
      if (profile.login?.toLowerCase() !== handle.toLowerCase() || profile.email?.toLowerCase() !== email) return null;
      return {
        platform: "GitHub",
        url: "https://github.com/" + handle,
        label: profile.name || handle,
        evidence: "Public GitHub profile email"
      };
    }));
    const knownUrls = new Set(data.matches.map(match => match.url.toLowerCase().replace(/\/$/, "")));
    for (const result of profiles) {
      if (result.status !== "fulfilled" || !result.value) continue;
      const match = result.value;
      const key = match.url.toLowerCase();
      if (!knownUrls.has(key)) data.matches.push(match);
      knownUrls.add(key);
    }
    check.state = indexed.incomplete_results || indexed.total_count > handles.length || profiles.some(result => result.status === "rejected")
      ? "partial"
      : "checked";
  } catch {
    // Keep the source status returned by the Site when GitHub is unreachable.
  }
}

async function checkGitHubProfileLinks(data) {
  const handles = new Map();
  for (const match of data.matches) {
    if (match.platform !== "GitHub") continue;
    const account = publicProfile(match.url);
    if (account?.platform !== "GitHub") continue;
    const handle = new URL(account.url).pathname.slice(1);
    if (HANDLE.test(handle)) handles.set(handle.toLowerCase(), handle);
  }
  if (!handles.size) return;

  feedback("Checking links published on matched GitHub profiles…");
  const options = githubBrowserOptions();
  const candidates = [...handles.values()].slice(0, 3);
  const linked = await Promise.allSettled(candidates.map(async handle => {
    const response = await fetch("https://api.github.com/users/" + encodeURIComponent(handle) + "/social_accounts", options);
    if (!response.ok) throw new Error("GitHub profile links unavailable");
    const accounts = await response.json();
    if (!Array.isArray(accounts)) throw new Error("Unexpected GitHub response");
    return accounts.slice(0, 30).flatMap(account => {
      const profile = publicProfile(account?.url);
      if (!profile || profile.platform === "GitHub") return [];
      return [{
        ...profile,
        label: "",
        evidence: "Linked from a matched GitHub profile",
        sourceUrl: "https://github.com/" + handle
      }];
    });
  }));

  const seen = new Set(data.matches.map(profileKey));
  let completed = 0;
  for (const result of linked) {
    if (result.status !== "fulfilled") continue;
    completed++;
    for (const profile of result.value) {
      const key = profileKey(profile);
      if (seen.has(key)) continue;
      seen.add(key);
      data.matches.push(profile);
    }
  }
  data.checks.push({
    source: "GitHub profile links",
    state: completed === handles.size ? "checked" : completed ? "partial" : "unavailable"
  });
}

async function checkRemainingPlatforms(data, email, phone) {
  const found = new Set(data.matches.map(match => match.platform));
  const missing = focusedPlatforms.filter(platform => !found.has(platform));
  const webIndex = data.checks.find(check => check.source === "Public web index");
  if (!missing.length) return;

  const unavailable = missing.map(source => ({ source, state: "unavailable" }));
  if (!webIndex || !["checked", "partial"].includes(webIndex.state)) {
    data.platformChecks = unavailable;
    return;
  }

  feedback("Checking individual social platforms for public matches…");
  try {
    const response = await fetch("/api/discover/platforms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, phone, platforms: missing }),
      signal: AbortSignal.timeout(23000)
    });
    if (!response.ok) throw new Error("Platform search unavailable");
    const result = await response.json();
    const seen = new Set(data.matches.map(profileKey));
    for (const match of result.matches) {
      const key = profileKey(match);
      if (seen.has(key)) continue;
      seen.add(key);
      data.matches.push(match);
    }
    data.platformChecks = result.checks;
  } catch {
    data.platformChecks = unavailable;
  }

  if (!data.webSearchPlatforms?.length) {
    const unchecked = new Set(data.platformChecks
      .filter(check => check.state === "partial" || check.state === "unavailable")
      .map(check => check.source));
    data.webSearchPlatforms = profileRoutes.filter(([platform]) => unchecked.has(platform))
      .map(([platform, domains]) => ({ platform, domain: domains[0] }));
  }
}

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
  if (match.sourceUrl) {
    const sources = node("div", undefined, "profile-sources");
    for (const [value, label] of [[match.contactUrl, "Contact source"], [match.sourceUrl, "Profile source"]]) {
      if (!value) continue;
      let source;
      try {
        source = new URL(value);
      } catch {
        continue;
      }
      if (source.protocol !== "https:" || source.username || source.password) continue;
      const evidenceLink = node("a", label);
      evidenceLink.href = source.href;
      evidenceLink.target = "_blank";
      evidenceLink.rel = "noopener noreferrer";
      sources.append(evidenceLink);
    }
    detail.append(sources);
  }
  profile.append(detail, link);
  return profile;
}

function webSearchLinks(platforms, email, phone) {
  const panel = node("section", undefined, "web-search");
  panel.setAttribute("aria-labelledby", "web-search-heading");
  const title = node("h3", "Search on Google");
  title.id = "web-search-heading";
  const description = node("p", "Choose a platform. Opening a search sends the selected email or phone number to Google in a new tab.");
  const controls = node("div", undefined, "web-search-controls");
  const field = node("div");
  const label = node("label", "Platform");
  label.htmlFor = "web-search-platform";
  const select = node("select");
  select.id = "web-search-platform";
  const all = node("option", "All public websites");
  all.value = "";
  select.append(all);
  for (const { platform, domain } of platforms) {
    const option = node("option", platform);
    option.value = domain;
    select.append(option);
  }
  field.append(label, select);
  controls.append(field);

  const links = [];
  for (const [value, type] of [[email, "email"], [phone, "phone number"]]) {
    if (!value) continue;
    const label = type === "email" ? "Search email" : "Search phone";
    const link = node("a", label, "web-search-link");
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    links.push({ value, link });
    controls.append(link);
  }

  function setSearchLinks() {
    for (const { value, link } of links) {
      const url = new URL("https://www.google.com/search");
      const filter = select.value ? " site:" + select.value : "";
      url.searchParams.set("q", '"' + value + '"' + filter);
      link.href = url.href;
    }
  }
  select.addEventListener("change", setSearchLinks);
  setSearchLinks();
  panel.append(title, description, controls);
  return panel;
}

function showResults(data, email, phone) {
  const profiles = data.matches.map(profileRow).filter(Boolean);
  const checked = data.checks.some(check => check.state === "checked" || check.state === "partial");
  const count = profiles.length;
  const heading = count
    ? count + (count === 1 ? " profile found" : " profiles found")
    : checked ? "No matches in the sources checked" : "No automatic results";
  const checks = node("ul", undefined, "source-checks");
  checks.setAttribute("aria-label", "Search sources");
  const states = { checked: "Checked", partial: "Partially checked", unavailable: "Unavailable", "not configured": "Manual search available" };
  for (const { source, state } of data.checks) {
    checks.append(node("li", source + " · " + (states[state] || "Unavailable")));
  }
  results.replaceChildren(node("h2", heading), checks, ...profiles);
  if (data.platformChecks?.length) {
    const platformChecks = node("ul", undefined, "source-checks");
    platformChecks.setAttribute("aria-label", "Dedicated platform searches");
    const labels = { found: "Match found", "no match": "No public match", partial: "Partially checked", unavailable: "Unavailable" };
    for (const { source, state } of data.platformChecks) {
      platformChecks.append(node("li", source + " · " + labels[state]));
    }
    checks.after(platformChecks);
  }
  if (count === 0 && checked) {
    results.append(node("p", "A match needs public evidence that connects the email or phone number to a profile.", "source-note"));
  }
  if (data.matches.some(match => /^(?:Indexed|Public page|Public GitHub commit)/.test(match.evidence))) {
    results.append(node("p", "Public mentions and commit metadata are leads. Review the source before assuming account ownership.", "source-note"));
  }
  if (data.webSearchPlatforms?.length) {
    results.append(webSearchLinks(data.webSearchPlatforms, email, phone));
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
    if (email) {
      if (data.checks.some(check => check.source === "GitHub" && check.state !== "checked")) {
        feedback("Retrying GitHub from your browser…");
      }
      await retryGitHubInBrowser(data, email);
    }
    await checkGitHubProfileLinks(data);
    showResults(data, email, phoneInputValue);
    await checkRemainingPlatforms(data, email, phone);
    if (data.platformChecks) showResults(data, email, phoneInputValue);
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
