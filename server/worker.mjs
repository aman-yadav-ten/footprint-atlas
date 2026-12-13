const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const PHONE = /^\+[1-9]\d{7,14}$/;
const HANDLE = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const profileRoutes = [
  ["Instagram", ["instagram.com"], /^\/[\w.]+\/?$/i, ["accounts", "about", "explore", "direct", "reels", "stories"]],
  ["Spotify", ["open.spotify.com"], /^\/user\/[^/]+\/?$/],
  ["Facebook", ["facebook.com"], /^\/(?:[\w.]+|people\/[^/]+\/\d+)\/?$/i, ["groups", "events", "watch", "share", "login", "marketplace", "reel", "home.php"]],
  ["X (Twitter)", ["x.com", "twitter.com"], /^\/\w{1,15}\/?$/i, ["home", "explore", "search", "settings", "notifications", "messages", "login", "intent", "i"]],
  ["TikTok", ["tiktok.com"], /^\/@[\w.]+\/?$/],
  ["Snapchat", ["snapchat.com"], /^\/(?:add\/|@|%40)[\w.-]+\/?$/i],
  ["LinkedIn", ["linkedin.com"], /^\/(?:in|company|school)\/[\w%-]+(?:\/about)?\/?$/i],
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
      if (platform === "LinkedIn") url.pathname = url.pathname.replace(/\/about$/i, "");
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

function containsContact(text, email, phone, allowNationalNumber = false) {
  if (typeof text !== "string") return false;
  if (email) {
    const addresses = text.toLowerCase().match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi) || [];
    if (addresses.includes(email)) return true;
  }
  if (phone) {
    const numbers = text.match(/(?<!\d)\+?\d(?:[ .()\u00a0-]*\d){7,14}(?!\d)/g) || [];
    const full = phone.slice(1);
    const local = allowNationalNumber && /^1\d{10}$/.test(full) ? full.slice(1) : "";
    return numbers.some(number => {
      const digits = number.replace(/\D/g, "");
      return digits === full || (local && digits === local);
    });
  }
  return false;
}

async function searchTavily(token, options) {
  const data = await upstream("https://api.tavily.com/search", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + token,
      "Content-Type": "application/json",
      "Accept": "application/json"
    },
    body: JSON.stringify({ search_depth: "basic", auto_parameters: false, ...options })
  });
  if (!Array.isArray(data?.results)) throw new Error("Unexpected search response");
  return data.results;
}

async function checkSearch(email, phone, token) {
  const contacts = [email, phone].filter(Boolean);
  const searches = await Promise.allSettled(contacts.map(async contact => {
    const entries = await searchTavily(token, {
      query: '"' + contact + '"',
      exact_match: true,
      max_results: 20,
      include_domains: searchableDomains
    });

    const isEmail = contact === email;
    const matches = [];
    for (const item of entries) {
      const profile = publicProfile(item?.url);
      const texts = [item?.title, item?.content];
      if (profile && texts.some(text => containsContact(text, isEmail ? contact : "", isEmail ? "" : contact))) {
        matches.push(profileMatch(profile, "", isEmail ? "Indexed email mention" : "Indexed phone mention"));
      }
    }
    return matches;
  }));
  const matches = searches.flatMap(search => search.status === "fulfilled" ? search.value : []);
  const completed = searches.filter(search => search.status === "fulfilled").length;
  return { source: "Public web index", matches, state: completed === searches.length ? "checked" : completed ? "partial" : "unavailable" };
}

const websiteSource = "Organization website links";

function websiteUrl(value, base) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value.replaceAll("&amp;", "&"), base);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(url.hostname)) return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

function organizationDomain(hostname) {
  const labels = hostname.split(".");
  const countrySuffix = labels.at(-1).length === 2 && /^(?:ac|co|com|edu|gov|net|org)$/.test(labels.at(-2));
  return labels.slice(countrySuffix ? -3 : -2).join(".");
}

function onDomain(hostname, domain) {
  return hostname === domain || hostname.endsWith("." + domain);
}

function contactPage(entries, domain, email, phone) {
  const candidates = [];
  for (const item of entries) {
    const page = websiteUrl(item?.url);
    if (!page || searchableDomains.some(host => onDomain(page.hostname, host))) continue;
    if (domain && !onDomain(page.hostname, domain)) continue;
    const officialDomain = /\.(gov|mil)$/.test(page.hostname);
    const contactPath = /\/(?:contact(?:-us)?|about(?:-us)?|headquarters|help)(?:[/-]|$)/i.test(page.pathname);
    if (!domain && !officialDomain && !contactPath) continue;
    const excerpt = [item?.title, item?.content, item?.raw_content].filter(Boolean).join(" ").slice(0, 600000);
    if (!containsContact(excerpt, email, phone, officialDomain || contactPath)) continue;
    candidates.push({ page, markdown: item.raw_content || "", rank: (officialDomain ? 2 : 0) + (contactPath ? 1 : 0) });
  }
  return candidates.sort((a, b) => b.rank - a.rank)[0];
}

function publishedLinks(content, page) {
  const text = content.slice(0, 750000);
  const links = new Map();
  const add = href => {
    const url = websiteUrl(href, page);
    if (url) links.set(url.href, url);
  };
  for (const a of text.matchAll(/<a\b[^>]*?\s+href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi)) {
    add(a[1] || a[2] || a[3]);
  }
  for (const a of text.matchAll(/\]\(<?([^<>\s)]+)>?(?:\s+"[^"]*")?\)/g)) {
    add(a[1]);
  }
  return [...links.values()];
}

async function readGovernmentPage(url, domain) {
  if (!/\.(gov|mil)$/.test(domain) || !onDomain(url.hostname, domain)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2800);
  try {
    let page = url;
    for (let redirects = 0; redirects < 2; redirects++) {
      const response = await fetch(page.href, {
        headers: { Accept: "text/html" },
        redirect: "manual",
        signal: controller.signal
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        page = websiteUrl(response.headers.get("Location"), page);
        if (!page || !onDomain(page.hostname, domain)) return null;
        continue;
      }
      if (!response.ok || !response.headers.get("content-type")?.includes("text/html") || !response.body) {
        await response.body?.cancel();
        return null;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let html = "";
      for (let size = 0; size < 750000;) {
        const item = await reader.read();
        if (item.done) break;
        size += item.value.length;
        html += decoder.decode(item.value, { stream: true });
      }
      void reader.cancel().catch(() => {});
      return { page, links: publishedLinks(html, page) };
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
  return null;
}

function websiteProfiles(pages, domain, contact) {
  const brand = domain.split(".")[0].replace(/[^a-z0-9]/gi, "").toLowerCase();
  const results = new Map();
  for (const { page, links } of pages) {
    for (const link of links) {
      const profile = publicProfile(link.href);
      if (!profile || (profile.platform === "LinkedIn" && /^\/in\//i.test(link.pathname))) continue;
      const handle = new URL(profile.url).pathname.split("/").filter(Boolean).at(-1) || "";
      const slug = handle.replace(/^@|^%40/i, "").replace(/[^a-z0-9]/gi, "").toLowerCase();
      const rank = slug === brand ? 3 : slug.startsWith(brand) ? 2 : 0;
      const isDirectory = /social[-_]?media|follow[-_]?us|connect/i.test(page.pathname);
      if (isDirectory && !rank) continue;
      if ((results.get(profile.platform)?.rank ?? -1) >= rank) continue;
      results.set(profile.platform, {
        rank,
        match: {
          ...profileMatch(profile, handle.replace(/^%40/i, "@"), "Linked from the organization website"),
          sourceUrl: page.href,
          contactUrl: contact.href
        }
      });
    }
  }
  return [...results.values()].map(result => result.match);
}

async function websiteLinksForContact(email, phone, token) {
  const emailDomain = email && organizationDomain(email.split("@").at(-1));
  if (emailDomain && /^(?:gmail|googlemail|outlook|hotmail|live|yahoo|icloud|aol|proton|protonmail|gmx|mail|yandex|qq|zoho|fastmail)\./i.test(emailDomain)) return [];
  const domestic = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(phone);
  const phrase = email || (domestic ? domestic.slice(1).join("-") : phone);
  const initial = await searchTavily(token, {
    query: '"' + phrase + '" contact',
    exact_match: true,
    max_results: 8,
    ...(emailDomain ? { include_domains: [emailDomain] } : { exclude_domains: searchableDomains }),
    include_raw_content: "markdown"
  });
  const contact = contactPage(initial, emailDomain, email, phone);
  if (!contact) return [];

  const domain = organizationDomain(contact.page.hostname);
  const pages = [{ page: contact.page, links: publishedLinks(contact.markdown, contact.page) }];
  const liveContact = await readGovernmentPage(contact.page, domain);
  if (liveContact) pages.push(liveContact);
  const directories = pages.flatMap(page => page.links).filter(link =>
    onDomain(link.hostname, domain) && /\/(?:social[-_]?media|follow[-_]?us|connect)(?:\/|$)/i.test(link.pathname)
  );
  for (const directory of [...new Map(directories.map(url => [url.href, url])).values()].slice(0, 1)) {
    const liveDirectory = await readGovernmentPage(directory, domain);
    if (liveDirectory) pages.push(liveDirectory);
  }

  if (pages.length < 3 || !/\.(gov|mil)$/.test(domain)) {
    try {
      const directories = await searchTavily(token, {
        query: "official social media accounts and profile links",
        include_domains: [domain],
        max_results: 3,
        include_raw_content: "markdown"
      });
      for (const item of directories) {
        const page = websiteUrl(item?.url);
        if (page && onDomain(page.hostname, domain) && typeof item.raw_content === "string") {
          pages.push({ page, links: publishedLinks(item.raw_content, page) });
        }
      }
    } catch {
      // A contact page can still provide useful links when its directory is unavailable.
    }
  }

  return websiteProfiles(pages, domain, contact.page);
}

async function checkWebsiteLinks(email, phone, token) {
  const contacts = [email && [email, ""], phone && ["", phone]].filter(Boolean);
  const searches = await Promise.allSettled(contacts.map(([email, phone]) => websiteLinksForContact(email, phone, token)));
  const completed = searches.filter(result => result.status === "fulfilled").length;
  return {
    source: websiteSource,
    matches: searches.flatMap(result => result.status === "fulfilled" ? result.value : []),
    state: completed === searches.length ? "checked" : completed ? "partial" : "unavailable"
  };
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
  if (env.TAVILY_API_KEY) {
    jobs.push(
      ["Public web index", checkSearch(email, phone, env.TAVILY_API_KEY)],
      [websiteSource, checkWebsiteLinks(email, phone, env.TAVILY_API_KEY)]
    );
  }
  const checks = await Promise.all(jobs.map(async ([source, promise]) => {
    try {
      return await promise;
    } catch {
      return { source, matches: [], state: "unavailable" };
    }
  }));
  if (!env.TAVILY_API_KEY) {
    checks.push({ source: "Public web index", matches: [], state: "not configured" });
  }

  const matches = new Map();
  for (const check of checks) {
    for (const match of check.matches) {
      const key = match.platform + "|" + match.url.toLowerCase().replace("://www.", "://").replace("://twitter.com/", "://x.com/");
      if (!matches.has(key) || (match.sourceUrl && !matches.get(key).sourceUrl)) matches.set(key, match);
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
      return json({ webSearch: Boolean(env.TAVILY_API_KEY) });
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
