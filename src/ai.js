// ai.js — one function, `askAI`, that talks to whichever AI provider is configured.
// The rest of the app never needs to know which provider is being used.
// Switch providers by changing AI_PROVIDER in .env: mock | groq | anthropic

const provider = (process.env.AI_PROVIDER || 'mock').toLowerCase();

/**
 * Send a system prompt + user message to the AI and return its text reply.
 * @param {string} system - instructions for how the AI should behave
 * @param {string} user   - the actual content (e.g. the code diff)
 * @param {{ json?: boolean }} [options] - json: ask the provider to return a JSON object
 * @returns {Promise<string>}
 */
export async function askAI(system, user, { json = false } = {}) {
  switch (provider) {
    case 'mock':
      return mockReply(user);
    case 'groq':
      return askGroq(system, user, json);
    case 'anthropic':
      return askAnthropic(system, user);
    default:
      throw new Error(`Unknown AI_PROVIDER "${provider}". Use mock, groq or anthropic.`);
  }
}

export function currentProvider() {
  return provider;
}

// --- Mock: no API key, no network. Lets you build and test the whole pipeline for free.
// Returns a JSON review with one comment on the first added line it finds.
function mockReply(user) {
  const files = [...user.matchAll(/^### File: (.+)$/gm)].map((m) => m[1]);
  const comments = [];
  const firstFile = user.split(/^### File: /m)[1];
  const added = firstFile?.match(/^\s*(\d+) \+ /m);
  if (files.length && added) {
    comments.push({
      path: files[0],
      line: Number(added[1]),
      severity: 'minor',
      category: 'readability',
      title: 'Mock comment',
      explanation: 'This is a mock review. Set `AI_PROVIDER=groq` in `.env` for a real one.',
      suggestion: null,
    });
  }
  return JSON.stringify({
    summary: `Mock review of ${files.length} file(s): ${files.join(', ') || '(none found)'}.`,
    verdict: 'approve_with_suggestions',
    comments,
  });
}

// --- Groq: free tier, OpenAI-compatible "chat completions" API.
async function askGroq(system, user, json) {
  const apiKey = requireEnv('GROQ_API_KEY');
  const model = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.2, // low = more consistent, less "creative" reviews
      // JSON mode: Groq guarantees the reply is a valid JSON object.
      ...(json && { response_format: { type: 'json_object' } }),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });

  if (!res.ok) throw new Error(`Groq API error ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.choices[0].message.content;
}

// --- Anthropic Claude: plug in later with ANTHROPIC_API_KEY.
async function askAnthropic(system, user) {
  const apiKey = requireEnv('ANTHROPIC_API_KEY');
  const model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      system,
      messages: [{ role: 'user', content: user }],
    }),
  });

  if (!res.ok) throw new Error(`Anthropic API error ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}. Add it to your .env file.`);
  return value;
}
