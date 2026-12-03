// Tiny local stand-in for POST /v1/messages so the examples run the real SDK without a key.
// It replays scripted assistant turns and records each request body for assertions.
import http from 'node:http';

export async function startMockAnthropic(turns) {
  const requests = [];
  let i = 0;
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    requests.push({ body, headers: req.headers });
    const turn = turns[Math.min(i++, turns.length - 1)];
    const message = {
      id: `msg_mock_${i}`, type: 'message', role: 'assistant', model: body.model,
      content: turn.content, stop_reason: turn.stop_reason, stop_sequence: null, stop_details: null,
      usage: { input_tokens: 10, output_tokens: 5 },
    };
    if (!body.stream) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(message));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    send('message_start', { message: { ...message, content: [], stop_reason: null } });
    message.content.forEach((block, index) => {
      if (block.type === 'text') {
        send('content_block_start', { index, content_block: { type: 'text', text: '' } });
        for (const piece of block.text.match(/.{1,8}/gs) ?? []) send('content_block_delta', { index, delta: { type: 'text_delta', text: piece } });
      } else {
        send('content_block_start', { index, content_block: { ...block, input: {} } });
        send('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } });
      }
      send('content_block_stop', { index });
    });
    send('message_delta', { delta: { stop_reason: turn.stop_reason, stop_sequence: null }, usage: { output_tokens: 5 } });
    send('message_stop', {});
    res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { baseURL: `http://127.0.0.1:${server.address().port}`, requests, close: () => server.close() };
}
