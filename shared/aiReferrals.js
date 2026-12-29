export const AI_REFERRALS = [
  { name: 'ChatGPT', hosts: ['chatgpt.com', 'chat.openai.com'], sources: ['chatgpt', 'chatgpt.com', 'openai'] },
  { name: 'Claude', hosts: ['claude.ai'], sources: ['claude', 'claude.ai'] },
  { name: 'Perplexity', hosts: ['perplexity.ai'], sources: ['perplexity', 'perplexity.ai'] },
  { name: 'Gemini', hosts: ['gemini.google.com'], sources: ['gemini', 'gemini.google.com'] },
  { name: 'Microsoft Copilot', hosts: ['copilot.microsoft.com'], sources: ['copilot', 'copilot.microsoft.com'] },
  { name: 'Grok', hosts: ['grok.com'], sources: ['grok', 'grok.com'] },
];
export const AI_REFERRAL_HOSTS = AI_REFERRALS.flatMap(platform => platform.hosts);
