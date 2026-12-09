/**
 * Collects from GitHub the collaborators of the footer, the same way the documentation (docs/tools/project.ts) and the design system
 * (moodle-design-system/tools/fetch-project.ts) do: everyone who contributed to a public repository of the organisation, the ones who
 * contributed most first. It writes them to src/data/collaborators.generated.json (not committed); the page adds the public members of the
 * organisation when it opens (src/Footer.tsx).
 *
 * It runs before every build and the Pages workflow builds every day, so the site follows GitHub. When GitHub does not answer, the file of
 * the last build is kept and the build does not fail because of it. WWW_NO_FETCH=1 skips it.
 *
 * usage: node tools/project.ts
 */

import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

interface Person {
  login: string;
  url: string;
  avatar: string;
  contributions: number;
}

interface ApiUser {
  login: string;
  html_url: string;
  avatar_url: string;
  type: string;
  contributions?: number;
}

interface ApiRepo {
  name: string;
  fork: boolean;
  archived: boolean;
}

const ORG = 'didactika';

const run = (command: string): string => {
  try {
    return execSync(command, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

const token = (): string => process.env.GH_TOKEN || process.env.GITHUB_TOKEN || run('gh auth token');

const github = async <T>(path: string): Promise<T> => {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'User-Agent': 'didactika-www' };
  const key = token();
  if (key) {
    headers.Authorization = `Bearer ${key}`;
  }
  const response = await fetch(`https://api.github.com${path}`, { headers });
  if (!response.ok) {
    throw new Error(`${response.status} ${path}`);
  }
  return response.json() as Promise<T>;
};

async function collect(): Promise<Person[]> {
  const repos = (await github<ApiRepo[]>(`/orgs/${ORG}/repos?type=public&per_page=100`)).filter((repo) => !repo.fork && !repo.archived);
  const totals = new Map<string, Person>();
  for (const repo of repos) {
    const users = await github<ApiUser[]>(`/repos/${ORG}/${repo.name}/contributors?per_page=100`).catch(() => [] as ApiUser[]);
    for (const user of users) {
      if (user.type !== 'User') {
        continue;
      }
      const known = totals.get(user.login) ?? { login: user.login, url: user.html_url, avatar: user.avatar_url, contributions: 0 };
      known.contributions += user.contributions ?? 0;
      totals.set(user.login, known);
    }
  }
  return [...totals.values()].sort((a, b) => b.contributions - a.contributions);
}

const out = join(resolve(import.meta.dirname, '..'), 'src', 'data', 'collaborators.generated.json');
mkdirSync(dirname(out), { recursive: true });
const keep = (why: string) => {
  if (!existsSync(out)) {
    writeFileSync(out, '[]\n');
  }
  console.log(`collaborators: ${why}`);
};

if (process.env.WWW_NO_FETCH) {
  keep('not fetched (WWW_NO_FETCH)');
} else {
  try {
    const people = await collect();
    writeFileSync(out, JSON.stringify(people, null, 1) + '\n');
    console.log(`collaborators: ${people.length}`);
  } catch (error) {
    keep(`kept the last data (${error instanceof Error ? error.message : String(error)})`);
  }
}
