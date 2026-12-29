// Reads public GitHub data for the user in config.json and saves it to profile/data/github.json.
// Needs GITHUB_TOKEN. Without it, prints a message and exits without an error.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(fs.readFileSync(path.join(HERE, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('fetch: no GITHUB_TOKEN set, skipping. render.mjs will use sample data.');
  process.exit(0);
}

async function gql(query, variables = {}) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'profile-cards',
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) {
    throw new Error(`GraphQL ${res.status}: ${JSON.stringify(body.errors || body)}`);
  }
  return body.data;
}

const MAIN = `
query($login: String!, $cursor: String) {
  user(login: $login) {
    id
    login
    name
    createdAt
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    repositories(ownerAffiliations: OWNER, isFork: false, first: 100, after: $cursor) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        stargazerCount
        languages(first: 20, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
    contributionsCollection {
      contributionYears
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
  }
}`;

const YEAR = `
query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    contributionsCollection(from: $from, to: $to) { totalCommitContributions restrictedContributionsCount }
  }
}`;

// Recent commits (by this user, on the default branch of recently pushed repos) and pull requests.
const RECENT = `
query($login: String!, $author: ID!) {
  user(login: $login) {
    repositories(ownerAffiliations: [OWNER, COLLABORATOR], first: 8, orderBy: { field: PUSHED_AT, direction: DESC }) {
      nodes {
        name
        defaultBranchRef {
          target {
            ... on Commit {
              history(first: 5, author: { id: $author }) {
                nodes { messageHeadline committedDate }
              }
            }
          }
        }
      }
    }
    pullRequests(first: 5, orderBy: { field: CREATED_AT, direction: DESC }) {
      nodes { title createdAt state repository { name } }
    }
  }
}`;

const LEVELS = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

async function main() {
  const login = config.username;
  let cursor = null;
  let user = null;
  const repos = [];
  do {
    const data = await gql(MAIN, { login, cursor });
    if (!data.user) throw new Error(`User ${login} not found`);
    user = user || data.user;
    repos.push(...data.user.repositories.nodes);
    const page = data.user.repositories.pageInfo;
    cursor = page.hasNextPage ? page.endCursor : null;
  } while (cursor);

  // Commits across every year the account has contributions.
  let commits = 0;
  for (const year of user.contributionsCollection.contributionYears) {
    const from = `${year}-01-01T00:00:00Z`;
    const to = `${year}-12-31T23:59:59Z`;
    const d = await gql(YEAR, { login, from, to });
    commits += d.user.contributionsCollection.totalCommitContributions;
  }

  const languages = new Map();
  for (const repo of repos) {
    if (repo.name.toLowerCase() === login.toLowerCase()) continue; // the profile repo itself
    for (const e of repo.languages.edges) {
      const cur = languages.get(e.node.name) || { name: e.node.name, color: e.node.color, bytes: 0 };
      cur.bytes += e.size;
      languages.set(e.node.name, cur);
    }
  }

  const recent = (await gql(RECENT, { login, author: user.id })).user;
  const activity = [];
  for (const repo of recent.repositories.nodes) {
    for (const c of repo.defaultBranchRef?.target?.history?.nodes || []) {
      activity.push({ type: 'commit', repo: repo.name, message: c.messageHeadline, date: c.committedDate });
    }
  }
  for (const pr of recent.pullRequests.nodes) {
    activity.push({ type: 'pr', repo: pr.repository.name, message: pr.title, date: pr.createdAt, state: pr.state });
  }
  activity.sort((a, b) => b.date.localeCompare(a.date));
  // A merged PR and its commit usually share a title: keep only the PR.
  const key = (a) => `${a.repo}|${a.message.replace(/\s*\(#\d+\)$/, '').replace(/^Merge pull request .*$/, '').toLowerCase()}`;
  const prKeys = new Set(activity.filter((a) => a.type === 'pr').map(key));
  const deduped = activity.filter((a) => a.type === 'pr' || !prKeys.has(key(a)));

  const cal = user.contributionsCollection.contributionCalendar;
  const days = cal.weeks.flatMap((w) =>
    w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, level: LEVELS[d.contributionLevel] ?? 0 })),
  );

  const out = {
    login: user.login,
    name: user.name,
    totals: {
      commits,
      prs: user.pullRequests.totalCount,
      issues: user.issues.totalCount,
      stars: repos.reduce((s, r) => s + r.stargazerCount, 0),
      repos: user.repositories.totalCount,
      followers: user.followers.totalCount,
    },
    calendar: { total: cal.totalContributions, days },
    languages: [...languages.values()].sort((a, b) => b.bytes - a.bytes),
    activity: deduped.slice(0, 6),
  };

  fs.mkdirSync(path.join(HERE, 'data'), { recursive: true });
  fs.writeFileSync(path.join(HERE, 'data', 'github.json'), JSON.stringify(out, null, 2) + '\n');
  console.log(
    `fetch: saved ${days.length} days, ${out.languages.length} languages, ${commits} commits, ${out.totals.repos} repos.`,
  );
}

main().catch((err) => {
  console.error('fetch failed:', err.message);
  process.exit(1);
});
