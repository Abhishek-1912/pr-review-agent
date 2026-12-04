// notify.js — sends the digest to chat tools through incoming webhooks.
// The webhook URLs come only from your own secrets (SLACK_WEBHOOK_URL / TEAMS_WEBHOOK_URL).

async function postJson(url, payload, name) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`${name} webhook failed: ${res.status} ${await res.text()}`);
}

/** Slack incoming webhook: https://api.slack.com/messaging/webhooks */
export function sendToSlack(url, text) {
  return postJson(url, { text, unfurl_links: false }, 'Slack');
}

/**
 * Microsoft Teams "Workflows" webhook (the replacement for old Office 365 connectors).
 * Teams cards support basic Markdown but not headings, so headings become bold lines.
 */
export function sendToTeams(url, markdown) {
  const text = markdown.replace(/^#{1,6} (.+)$/gm, '**$1**');
  return postJson(url, {
    type: 'message',
    attachments: [{
      contentType: 'application/vnd.microsoft.card.adaptive',
      content: {
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
        type: 'AdaptiveCard',
        version: '1.4',
        body: [{ type: 'TextBlock', text, wrap: true }],
      },
    }],
  }, 'Teams');
}
