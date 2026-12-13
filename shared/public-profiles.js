"use strict";

const HANDLE = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const profileRoutes = [
  ["Instagram", ["instagram.com"], /^\/[\w.]+\/?$/i, ["accounts", "about", "explore", "direct", "reels", "stories"]],
  ["Spotify", ["open.spotify.com"], /^\/(?:user|artist)\/[^/]+\/?$/],
  ["Facebook", ["facebook.com"], /^\/(?:[\w.]+|people\/[^/]+\/\d+)(?:\/about(?:_contact_and_basic_info)?)?\/?$/i, ["groups", "events", "watch", "share", "login", "marketplace", "reel", "home.php"]],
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

const focusedPlatforms = ["LinkedIn", "Instagram", "Facebook", "Spotify", "Snapchat", "X (Twitter)"];

function publicProfile(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.port || url.username || url.password) return null;
    const host = url.hostname;
    for (const [platform, domains, pattern, blocked = []] of profileRoutes) {
      if (!domains.some(domain => host === domain || host.endsWith("." + domain))) continue;
      const segment = url.pathname.split("/")[1].toLowerCase();
      const facebookId = platform === "Facebook" && segment === "profile.php" && /^\d+$/.test(url.searchParams.get("id") || "");
      if (!pattern.test(url.pathname) || blocked.includes(segment) ||
          (platform === "Facebook" && segment.endsWith(".php") && !facebookId)) return null;
      url.protocol = "https:";
      if (facebookId) url.search = "?id=" + url.searchParams.get("id");
      else url.search = "";
      url.hash = "";
      url.pathname = url.pathname.replace(/\/$/, "");
      if (platform === "LinkedIn" || platform === "Facebook") {
        url.pathname = url.pathname.replace(/\/about(?:_contact_and_basic_info)?$/i, "");
      }
      return { platform, url: url.href };
    }
  } catch {
    return null;
  }
  return null;
}

function profileKey({ platform, url }) {
  return platform + "|" + url.toLowerCase().replace("://www.", "://").replace("://twitter.com/", "://x.com/");
}
