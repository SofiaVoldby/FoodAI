// GitHub REST client for the Agent Console (owner: agent-console-engineer; reviewer: security-expert).
// D3: Approve commits straight to main. D5: fine-grained PAT (GITHUB_TOKEN), Contents read/write on one repo.
// Flow: refs → (compare for stale) → commit → trees → commits → refs (force:false). Sources:
// https://docs.github.com/en/rest/git/trees , /git/commits , /git/refs , /repos/contents (apiVersion 2022-11-28).
export type Env = Record<string, string | undefined>;
export class GitHubError extends Error { constructor(public status: number, public op: string) { super(`github ${op} ${status}`); } }

export function repoConfig(env: Env, deployContext?: string) {
  const full = env.GITHUB_REPO?.includes('/') ? env.GITHUB_REPO : `${env.GITHUB_OWNER || 'sofiavoldby'}/${env.GITHUB_REPO || 'foodai'}`;
  if (!/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(full) || /\/\.{1,2}$/.test(full)) throw new Error('GITHUB_REPO is invalid');
  // GITHUB_API_URL / GITHUB_WEB_URL let QA point at a local mock, and are honoured ONLY in the local `dev` context
  // (Argus review 2026-12-12). Everywhere else the host is pinned to api.github.com, so a stray env var (D4: no env
  // scopes) can't send GITHUB_TOKEN elsewhere. A sandbox test in production uses GITHUB_REPO + a sandbox-only PAT.
  const dev = deployContext === 'dev';
  const api = ((dev && env.GITHUB_API_URL) || 'https://api.github.com').replace(/\/+$/, '');
  if (!api.startsWith('https://') && !(dev && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(api))) {
    throw new Error('GITHUB_API_URL must be https');
  }
  const branch = env.GITHUB_BRANCH || 'main';
  if (!/^[A-Za-z0-9._/-]{1,100}$/.test(branch) || branch.split('/').some((s) => s === '' || s === '.' || s === '..')) {
    throw new Error('GITHUB_BRANCH is invalid');
  }
  const webBase = ((dev && env.GITHUB_WEB_URL) || 'https://github.com').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(webBase)) throw new Error('GITHUB_WEB_URL must be http(s)');
  return { api, repo: full, branch, webBase };
}

export function makeGitHub(env: Env, deployContext?: string, fetchImpl: typeof fetch = fetch) {
  const token = env.GITHUB_TOKEN;
  if (!token) throw new Error('GITHUB_TOKEN missing');
  const { api, repo, branch, webBase } = repoConfig(env, deployContext);
  const base = `${api}/repos/${repo}`;
  const call = async (method: string, url: string, body?: unknown, op = url) => {
    const res = await fetchImpl(`${base}${url}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'foodai-agent-console',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new GitHubError(res.status, `${method} ${op}`);
    return res.status === 204 ? null : res.json();
  };
  const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

  return {
    repo, branch,
    commitUrl: (sha: string) => `${webBase}/${repo}/commit/${sha}`,
    async headSha(): Promise<string> {
      const r = await call('GET', `/git/ref/heads/${branch}`, undefined, 'ref');
      return r.object.sha;
    },
    /** File text at a commit, or null if it doesn't exist there. */
    async readFile(p: string, ref: string): Promise<{ text: string; sha: string } | null> {
      try {
        const r = await call('GET', `/contents/${enc(p)}?ref=${encodeURIComponent(ref)}`, undefined, 'contents');
        if (!r || Array.isArray(r) || r.type !== 'file' || typeof r.content !== 'string') return null;
        if (r.size > 100_000) throw new GitHubError(413, 'contents');
        return { text: Buffer.from(r.content, 'base64').toString('utf8'), sha: r.sha };
      } catch (err) {
        if (err instanceof GitHubError && err.status === 404) return null;
        throw err;
      }
    },
    async changedSince(baseSha: string, headSha: string): Promise<Set<string>> {
      const r = await call('GET', `/compare/${baseSha}...${headSha}`, undefined, 'compare');
      return new Set((r.files ?? []).flatMap((f: any) => [f.filename, f.previous_filename].filter(Boolean)));
    },
    /** One atomic commit on the branch. Returns {status:'stale'} instead of overwriting newer work. */
    async commitFiles(files: { path: string; content: string }[], message: string, baseSha: string) {
      const head = await this.headSha();
      if (head !== baseSha) {
        const touched = await this.changedSince(baseSha, head);
        if (files.some((f) => touched.has(f.path))) return { status: 'stale' as const };
      }
      const headCommit = await call('GET', `/git/commits/${head}`, undefined, 'commit');
      const tree = await call('POST', '/git/trees', {
        base_tree: headCommit.tree.sha,
        tree: files.map((f) => ({ path: f.path, mode: '100644', type: 'blob', content: f.content })),
      }, 'trees');
      const commit = await call('POST', '/git/commits', { message, tree: tree.sha, parents: [head] }, 'commits');
      try {
        await call('PATCH', `/git/refs/heads/${branch}`, { sha: commit.sha, force: false }, 'refs');
      } catch (err) {
        if (err instanceof GitHubError && err.status === 422) return { status: 'stale' as const }; // main moved: never force
        throw err;
      }
      return { status: 'committed' as const, sha: commit.sha as string };
    },
  };
}
export type GitHub = ReturnType<typeof makeGitHub>;
