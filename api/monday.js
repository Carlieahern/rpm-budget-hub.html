// Vercel proxy: browser -> Monday.com GraphQL API.
//
// Monday stopped sending Access-Control-Allow-Origin on api.monday.com/v2, so the
// browser blocks every direct call from the hub ("blocked by CORS policy"). Going
// through this same-origin route means no preflight and no CORS header needed.
//
// The caller's Monday token is forwarded as-is in the Authorization header; this
// route holds no secrets of its own.

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  // The apps send the literal string "server" to mean "use the token held here".
  // That keeps the real token out of the public HTML entirely. A caller that sends
  // a genuine token (Settings > test a different token) still overrides it.
  const incoming = req.headers['authorization'] || req.headers['Authorization'];
  const authHeader = (!incoming || incoming === 'server')
    ? process.env.MONDAY_API_TOKEN
    : incoming;

  if (!authHeader) {
    res.status(500).json({
      errors: [{ message: 'MONDAY_API_TOKEN is not set on the server. Add it in Vercel > Project Settings > Environment Variables, then redeploy.' }],
    });
    return;
  }

  try {
    // Vercel parses JSON bodies for us, but fall back to the raw stream in case a
    // caller sends a content-type the parser skips.
    let body = req.body;
    if (typeof body === 'undefined' || body === null) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      body = Buffer.concat(chunks).toString('utf8');
    }
    if (typeof body !== 'string') body = JSON.stringify(body);

    const mondayRes = await fetch('https://api.monday.com/v2', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': authHeader,
        'API-Version': req.headers['api-version'] || '2024-01',
      },
      body,
    });

    const text = await mondayRes.text();
    res.status(mondayRes.status);
    res.setHeader('Content-Type', 'application/json');
    // Pass Monday's response through untouched so callers keep seeing the same
    // { data, errors } shape they already handle.
    res.send(text);
  } catch (error) {
    console.error('Monday proxy error:', error);
    res.status(500).json({ errors: [{ message: error.message }] });
  }
}
