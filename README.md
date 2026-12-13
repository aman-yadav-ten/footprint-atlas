# Footprint Atlas

Search for public profiles by email address, international phone number, or both.

Run `npm run dev` with Node.js 20 or later and open `http://127.0.0.1:8741`. No packages need to be installed. `npm run build` generates the Sites Worker in `dist/server/index.js`.

## Search coverage

- Email automatically checks GitHub's public email index and Gravatar. GitHub results must match the public email on the profile. The browser retries through GitHub’s public API if the Site cannot finish the GitHub checks. Gravatar receives the SHA-256 hash of the address and can return verified profile links.
- Enable automatic web lookup with a key from [Tavily's free Researcher plan](https://www.tavily.com/pricing). Set `TAVILY_API_KEY` as a Sites runtime secret and redeploy. For local development, set it in the Node process environment before starting the preview. Keep the key out of Git and browser code.
- Each lookup uses one Tavily basic search credit per identifier. With the free plan and pay-as-you-go disabled, search stops when the monthly credits run out and the app offers Google search links.
- Public web search targets Instagram, Spotify, Facebook, X, TikTok, Snapchat, LinkedIn, Crunchbase, Wellfound, About.me, GitHub, GitLab, Stack Overflow, Hugging Face, Reddit, Quora, Medium, Discord, Gravatar, YouTube, Pinterest, Behance, and Dribbble. The app only displays an indexed profile when the returned text contains the exact email or international phone digits. The index may omit profiles and an indexed mention does not establish ownership.
- If the automatic public web index is unavailable, the results offer exact Google searches for either identifier. Choose a platform or search across public websites. The browser sends the identifier to Google only when a link is opened.
- Contact inputs are sent to the Site in a POST body and forwarded to the relevant lookup providers. The application does not persist contact inputs or results.
