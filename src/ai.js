async function post(url, headers, body) {
  const res = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body), signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

const system = 'You are a helpful Discord bot. Answer clearly in under 3000 characters.';

async function ask(model, prompt) {
  if (model === 'grok') {
    const data = await post('https://api.x.ai/v1/chat/completions',
      { Authorization: `Bearer ${process.env.XAI_API_KEY}` },
      { model: process.env.GROK_MODEL || 'grok-4.7', messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] });
    return data.choices?.[0]?.message?.content || 'No answer.';
  }
  const name = process.env.GEMINI_MODEL || 'gemini-flash-latest';
  const data = await post(`https://generativelanguage.googleapis.com/v1beta/models/${name}:generateContent`,
    { 'x-goog-api-key': process.env.GEMINI_API_KEY },
    { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }] });
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') || 'No answer.';
}

module.exports = { ask };
