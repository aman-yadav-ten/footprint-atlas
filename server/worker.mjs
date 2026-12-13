const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const PHONE = /^\+[1-9]\d{7,14}$/;
const HANDLE = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const profileRoutes = [
  ["Instagram", ["instagram.com"], /^\/[\w.]+\/?$/i, ["accounts", "about", "explore", "direct", "reels", "stories"]],
  ["Spotify", ["open.spotify.com"], /^\/user\/[^/]+\/?$/],
  ["Facebook", ["facebook.com"], /^\/(?:[\w.]+|people\/[^/]+\/\d+)\/?$/i, ["groups", "events", "watch", "share", "login", "marketplace", "reel", "home.php"]],
  ["X (Twitter)", ["x.com", "twitter.com"], /^\/\w{1,15}\/?$/i, ["home", "explore", "search", "settings", "notifications", "messages", "login", "intent", "i"]],
  ["TikTok", ["tiktok.com"], /^\/@[\w.]+\/?$/],
  ["Snapchat", ["snapchat.com"], /^\/add\/[\w.-]+\/?$/],
  ["LinkedIn", ["linkedin.com"], /^\/in\/[\w%-]+\/?$/i],
  ["Crunchbase", ["crunchbase.com"], /^\/person\/[\w-]+\/?$/i],
  ["AngelList / Wellfound", ["wellfound.com", "angellist.com", "angel.co"], /^\/(?:u|p)\/[\w-]+\/?$/i],
  ["About.me", ["about.me"], /^\/[\w.-]+\/?$/i, ["about", "features", "login", "signup", "discover"]],
  ["GitHub", ["github.com"], /^\/[\w-]+\/?$/i, ["features", "topics", "explore", "trending", "login", "signup", "search", "settings", "marketplace", "sponsors"]],
  ["GitLab", ["gitlab.com"], /^\/[\w.-]+\/?$/i, ["users", "explore", "help", "groups", "projects"]],
  ["Stack Overflow", ["stackoverflow.com"], /^\/users\/\d+(?:\/[^/]+)?\/?$/],
  ["Hugging Face", ["huggingface.co"], /^\/[\w.-]+\/?$/i, ["models", "datasets", "spaces", "docs", "blog", "login", "join", "search", "settings"]],
  ["Reddit", ["reddit.com"], /^\/(?:u|user)\/[\w-]+\/?$/i],
  ["Quora", ["quora.com"], /^\/profile\/[\w-]+\/?$/i],
  ["Medium", ["medium.com"], /^\/@[\w.-]+\/?$/i],
  ["Discord", ["discord.com"], /^\/users\/\d+\/?$/],
  ["Gravatar", ["gravatar.com"], /^\/(?:profiles\/)?[\w-]+\/?$/i, ["site", "support", "developers", "connect"]],
  ["YouTube", ["youtube.com"], /^\/(?:@[^/]+|(?:channel|user|c)\/[^/]+)\/?$/i],
  ["Pinterest", ["pinterest.com"], /^\/[\w.-]+\/?$/i, ["ideas", "search", "pin", "login", "today", "business", "about", "settings"]],
  ["Behance", ["behance.net"], /^\/[\w.-]+\/?$/i, ["gallery", "search", "hire", "joblist", "galleries", "for_you"]],
  ["Dribbble", ["dribbble.com"], /^\/[\w.-]+\/?$/i, ["shots", "stories", "jobs", "search", "designers", "hire", "discover", "signup", "session"]]
];

const searchableDomains = [...new Set(profileRoutes.flatMap(([, domains]) => domains))];

function publicProfile(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    const host = url.hostname;
    for (const [platform, domains, pattern, blocked = []] of profileRoutes) {
      if (!domains.some(domain => host === domain || host.endsWith("." + domain))) continue;
      const segment = url.pathname.split("/")[1].toLowerCase();
      const facebookId = platform === "Facebook" && segment === "profile.php" && /^\d+$/.test(url.searchParams.get("id") || "");
      if (!pattern.test(url.pathname) || blocked.includes(segment) || (segment === "profile.php" && !facebookId)) return null;
      if (facebookId) url.search = "?id=" + url.searchParams.get("id");
      else url.search = "";
      url.hash = "";
      url.pathname = url.pathname.replace(/\/$/, "");
      return { platform, url: url.href };
    }
  } catch {
    return null;
  }
  return null;
}

function profileMatch(profile, label, evidence) {
  return { ...profile, label: typeof label === "string" ? label.trim().slice(0, 100) : "", evidence };
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

async function upstream(url, options = {}) {
  const host = new URL(url).hostname;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  try {
    const response = await fetch(url, {
      ...options,
      redirect: "manual",
      signal: controller.signal
    });
    if (response.status === 404 && options.method !== "POST") return null;
    if (!response.ok) {
      console.warn("Public lookup provider returned an error", host, response.status);
      throw new Error(response.status === 429 ? "Rate limited" : "Unavailable");
    }
    return await response.json();
  } catch (error) {
    if (error.name !== "Error") {
      console.warn("Public lookup provider request failed", host, controller.signal.aborted ? "timeout" : error.name);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function checkGitHub(email) {
  const headers = { "Accept": "application/vnd.github+json", "User-Agent": "Footprint-Atlas" };
  const query = new URLSearchParams({ q: '"' + email + '" in:email', per_page: "10" });
  const data = await upstream("https://api.github.com/search/users?" + query, { headers });
  if (!Array.isArray(data?.items)) throw new Error("Unexpected response");
  const candidates = data.items
    .map(item => item?.login)
    .filter(login => typeof login === "string" && HANDLE.test(login))
    .slice(0, 10);
  const profiles = await Promise.allSettled(candidates.map(login =>
    upstream("https://api.github.com/users/" + encodeURIComponent(login), { headers })
  ));
  const matches = [];
  let partial = data.incomplete_results === true || data.total_count > candidates.length;
  for (const result of profiles) {
    if (result.status === "rejected") {
      partial = true;
      continue;
    }
    const profile = result.value;
    if (typeof profile?.email !== "string" || profile.email.toLowerCase() !== email) continue;
    const verified = publicProfile(profile.html_url);
    if (!verified || verified.platform !== "GitHub") continue;
    matches.push(profileMatch(verified, profile.name || profile.login, "Public GitHub profile email"));
  }
  return { source: "GitHub", matches, state: partial ? "partial" : "checked" };
}

async function checkGravatar(email) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email)));
  const hash = Array.from(digest, value => value.toString(16).padStart(2, "0")).join("");
  const data = await upstream("https://api.gravatar.com/v3/profiles/" + hash, {
    headers: { "Accept": "application/json" }
  });
  if (data === null) return { source: "Gravatar", matches: [], state: "checked" };
  const primary = publicProfile(data?.profile_url);
  if (!primary || primary.platform !== "Gravatar") throw new Error("Unexpected response");
  const matches = [profileMatch(primary, data.display_name, "Gravatar profile by email")];
  if (Array.isArray(data.verified_accounts)) {
    for (const account of data.verified_accounts.slice(0, 30)) {
      const profile = publicProfile(account?.url);
      if (profile) matches.push(profileMatch(profile, account.username || account.name, "Verified on this Gravatar profile"));
    }
  }
  return { source: "Gravatar", matches, state: "checked" };
}

function containsContact(text, email, phone) {
  if (typeof text !== "string") return false;
  if (email) {
    const addresses = text.toLowerCase().match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi) || [];
    if (addresses.includes(email)) return true;
  }
  if (phone) {
    const numbers = text.match(/(?<!\d)\+?\d(?:[ .()\u00a0-]*\d){7,14}(?!\d)/g) || [];
    return numbers.some(number => number.replace(/\D/g, "") === phone.slice(1));
  }
  return false;
}

async function checkSearch(email, phone, token) {
  const queries = [];
  for (const contact of [email, phone].filter(Boolean)) {
    const prefix = '"' + contact + '" (';
    let sites = [];
    for (const domain of searchableDomains) {
      const filter = "site:" + domain;
      if (prefix.length + sites.join(" OR ").length + filter.length + 5 > 600) {
        queries.push({ contact, q: prefix + sites.join(" OR ") + ")" });
        sites = [];
      }
      sites.push(filter);
    }
    if (sites.length) queries.push({ contact, q: prefix + sites.join(" OR ") + ")" });
  }
  const results = await Promise.allSettled(queries.map(({ q }) =>
    upstream("https://api.search.brave.com/res/v1/web/search", {
      method: "POST",
      headers: {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "X-Subscription-Token": token
      },
      body: JSON.stringify({
        q,
        country: "ALL",
        count: 20,
        text_decorations: false,
        extra_snippets: true
      })
    })
  ));
  const matches = [];
  for (let index = 0; index < results.length; index++) {
    const check = results[index];
    if (check.status === "rejected") continue;
    const { contact } = queries[index];
    const entries = check.value?.web?.results;
    if (!Array.isArray(entries)) continue;
    for (const item of entries) {
      const profile = publicProfile(item?.url);
      const snippets = [item?.title, item?.description, ...(Array.isArray(item?.extra_snippets) ? item.extra_snippets : [])];
      const isEmail = contact === email;
      if (profile && snippets.some(text => containsContact(text, isEmail ? contact : "", isEmail ? "" : contact))) {
        matches.push(profileMatch(profile, "", isEmail ? "Indexed email mention" : "Indexed phone mention"));
      }
    }
  }
  const failures = results.filter(result => result.status === "rejected").length;
  return { source: "Public web index", matches, state: failures === results.length ? "unavailable" : failures ? "partial" : "checked" };
}

async function discover(request, env) {
  if (request.method !== "POST") return json({ error: "Use POST." }, 405);
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "Origin not allowed." }, 403);

  let payload;
  try {
    if (!request.headers.get("content-type")?.startsWith("application/json")) throw new Error();
    const body = await request.text();
    if (body.length > 1024) throw new Error();
    payload = JSON.parse(body);
  } catch {
    return json({ error: "Invalid lookup request." }, 400);
  }
  const email = typeof payload?.email === "string" ? payload.email.trim().toLowerCase() : "";
  const phone = typeof payload?.phone === "string" ? payload.phone.trim() : "";
  if (!email && !phone) return json({ error: "Enter an email or phone number." }, 400);
  if (email && (email.length > 254 || !EMAIL.test(email))) return json({ error: "Enter a valid email address." }, 400);
  if (phone && !PHONE.test(phone)) return json({ error: "Use an international phone number beginning with +." }, 400);

  const jobs = [];
  if (email) jobs.push(["GitHub", checkGitHub(email)], ["Gravatar", checkGravatar(email)]);
  if (env.BRAVE_SEARCH_API_KEY) {
    jobs.push(["Public web index", checkSearch(email, phone, env.BRAVE_SEARCH_API_KEY)]);
  }
  const checks = await Promise.all(jobs.map(async ([source, promise]) => {
    try {
      return await promise;
    } catch {
      return { source, matches: [], state: "unavailable" };
    }
  }));
  if (!env.BRAVE_SEARCH_API_KEY) {
    checks.push({ source: "Public web index", matches: [], state: "not configured" });
  }

  const matches = new Map();
  for (const check of checks) {
    for (const match of check.matches) {
      const key = match.platform + "|" + match.url.replace("://www.", "://");
      if (!matches.has(key)) matches.set(key, match);
    }
  }
  return json({
    matches: [...matches.values()],
    checks: checks.map(({ source, state }) => ({ source, state })),
    webSearchPlatforms: checks.some(check => check.source === "Public web index" && check.state !== "checked")
      ? profileRoutes.map(([platform, domains]) => ({ platform, domain: domains[0] }))
      : []
  });
}

export default {
  async fetch(request, env = {}) {
    const path = new URL(request.url).pathname;
    if (path === "/api/discover") return discover(request, env);
    if (path === "/api/discovery-status" && request.method === "GET") {
      return json({ webSearch: Boolean(env.BRAVE_SEARCH_API_KEY) });
    }
    const asset = assets.get(path === "/index.html" ? "/" : path);
    if (!asset || !["GET", "HEAD"].includes(request.method)) return new Response("Not found", { status: 404 });
    return new Response(request.method === "HEAD" ? null : asset[0], {
      headers: {
        "Content-Type": asset[1],
        "Cache-Control": "no-cache",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'self'; connect-src 'self' https://api.github.com; object-src 'none'; base-uri 'none'; form-action 'self'"
      }
    });
  }
};
