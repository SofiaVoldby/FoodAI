// Local stand-in for the GitHub REST API (contents, compare, git refs/commits/trees) over an in-memory repo.
// QA points GITHUB_API_URL at it so Approve is tested end to end without touching sofiavoldby/foodai.
import http from 'node:http';
import crypto from 'node:crypto';

export async function startMockGitHub({ files = {}, token = 'github_pat_FAKE_test_token_0000', repo = 'sofiavoldby/foodai', port = 0 } = {}) {
  const sha = (s) => crypto.createHash('sha1').update(s).digest('hex');
  const commits = new Map(); // sha -> { tree: Map(path -> content), parents, message }
  const root = sha('root' + Math.random());
  commits.set(root, { files: new Map(Object.entries(files)), parents: [], message: 'initial' });
  const trees = new Map(); // tree sha -> Map
  let head = root;
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : undefined;
    const url = new URL(req.url, 'http://x');
    calls.push({ method: req.method, path: url.pathname, body, auth: req.headers.authorization, version: req.headers['x-github-api-version'] });
    const send = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== `Bearer ${token}`) return send(401, { message: 'Bad credentials' });
    const prefix = `/repos/${repo}`;
    if (!url.pathname.startsWith(prefix)) return send(404, { message: 'Not Found' });
    const p = url.pathname.slice(prefix.length);
    if (p === '/git/ref/heads/main' && req.method === 'GET') return send(200, { ref: 'refs/heads/main', object: { sha: head, type: 'commit' } });
    if (p.startsWith('/contents/') && req.method === 'GET') {
      const path = decodeURIComponent(p.slice('/contents/'.length));
      const c = commits.get(url.searchParams.get('ref') ?? head);
      const text = c?.files.get(path);
      if (text === undefined) return send(404, { message: 'Not Found' });
      return send(200, { type: 'file', path, sha: sha('blob' + text), size: Buffer.byteLength(text), encoding: 'base64', content: Buffer.from(text).toString('base64') });
    }
    if (p.startsWith('/compare/') && req.method === 'GET') {
      const [a, b] = p.slice('/compare/'.length).split('...');
      const A = commits.get(a), B = commits.get(b);
      if (!A || !B) return send(404, { message: 'Not Found' });
      const names = new Set([...A.files.keys(), ...B.files.keys()]);
      return send(200, { files: [...names].filter((n) => A.files.get(n) !== B.files.get(n)).map((filename) => ({ filename })) });
    }
    if (p.startsWith('/git/commits/') && req.method === 'GET') {
      const s = p.slice('/git/commits/'.length);
      const c = commits.get(s);
      if (!c) return send(404, { message: 'Not Found' });
      const t = sha('tree' + s);
      trees.set(t, c.files);
      return send(200, { sha: s, tree: { sha: t }, parents: c.parents.map((x) => ({ sha: x })), message: c.message });
    }
    if (p === '/git/trees' && req.method === 'POST') {
      const base = trees.get(body.base_tree);
      if (!base) return send(422, { message: 'base_tree not found' });
      const next = new Map(base);
      for (const item of body.tree) next.set(item.path, item.content);
      const t = sha('tree' + JSON.stringify([...next]));
      trees.set(t, next);
      return send(201, { sha: t });
    }
    if (p === '/git/commits' && req.method === 'POST') {
      const t = trees.get(body.tree);
      if (!t) return send(422, { message: 'tree not found' });
      const s = sha('commit' + body.message + body.tree + Math.random());
      commits.set(s, { files: t, parents: body.parents, message: body.message });
      return send(201, { sha: s });
    }
    if (p === '/git/refs/heads/main' && req.method === 'PATCH') {
      const c = commits.get(body.sha);
      if (!c) return send(422, { message: 'Object does not exist' });
      if (!body.force && c.parents[0] !== head) return send(422, { message: 'Update is not a fast forward' });
      head = body.sha;
      return send(200, { ref: 'refs/heads/main', object: { sha: head } });
    }
    return send(404, { message: 'Not Found' });
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${server.address().port}`, token, calls,
    head: () => head,
    file: (path, ref = head) => commits.get(ref)?.files.get(path),
    message: (ref = head) => commits.get(ref)?.message,
    /** Simulate someone else pushing to main. */
    push(changes, message = 'other change') {
      const next = new Map(commits.get(head).files);
      for (const [k, v] of Object.entries(changes)) next.set(k, v);
      const s = sha('commit' + message + Math.random());
      commits.set(s, { files: next, parents: [head], message });
      head = s;
      return s;
    },
    writes: () => calls.filter((c) => c.method !== 'GET'),
    close: () => new Promise((r) => server.close(r)),
  };
}
