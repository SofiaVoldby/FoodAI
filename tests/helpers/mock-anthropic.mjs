// Local stand-in for POST /v1/messages (streaming and not), replaying scripted turns or a reply function.
// Records each request so tests can assert model, system prompt, effort, tools. A turn may set `usage` (token caps).
// No real key is used.
import http from 'node:http';

export async function startMockAnthropic(turns = [], { port = 0 } = {}) {
  const requests = [];
  let i = 0;
  let script = turns;
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || '{}');
    requests.push({ body, headers: req.headers });
    const pick = typeof script === 'function' ? script(body, i++) : script[Math.min(i++, Math.max(script.length - 1, 0))];
    const turn = pick ?? { content: [{ type: 'text', text: `Hello from ${body.model}.` }], stop_reason: 'end_turn' };
    if (turn.status) { res.writeHead(turn.status, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'mock failure with internal details' } })); }
    const message = {
      id: `msg_mock_${i}`, type: 'message', role: 'assistant', model: body.model, content: turn.content,
      stop_reason: turn.stop_reason, stop_sequence: null, stop_details: null, usage: { input_tokens: 10, output_tokens: 5, ...turn.usage },
    };
    if (!body.stream) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(message)); }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    send('message_start', { message: { ...message, content: [], stop_reason: null } });
    message.content.forEach((block, index) => {
      if (block.type === 'text') {
        send('content_block_start', { index, content_block: { type: 'text', text: '' } });
        for (const piece of block.text.match(/.{1,12}/gs) ?? []) send('content_block_delta', { index, delta: { type: 'text_delta', text: piece } });
      } else {
        send('content_block_start', { index, content_block: { ...block, input: {} } });
        send('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } });
      }
      send('content_block_stop', { index });
    });
    send('message_delta', { delta: { stop_reason: turn.stop_reason, stop_sequence: null }, usage: { output_tokens: message.usage.output_tokens } });
    send('message_stop', {});
    res.end();
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return {
    baseURL: `http://127.0.0.1:${server.address().port}`, requests,
    setScript(s) { script = s; i = 0; },
    close: () => new Promise((r) => server.close(r)),
  };
}
