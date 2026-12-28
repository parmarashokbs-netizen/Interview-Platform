// Stands in for Gemini until Stage 5: free, instant and always the same.
const REPLIES = {
  resume: {
    impact: { points: 12, reason: 'Placeholder: real AI feedback starts in Stage 5.' },
    roleFit: { points: 12, reason: 'Placeholder: real AI feedback starts in Stage 5.' },
    clarity: { points: 6, reason: 'Placeholder: real AI feedback starts in Stage 5.' },
    skills: ['JavaScript', 'SQL'],
    gaps: ['System design', 'Testing'],
    suggestedRoles: ['Backend developer', 'Full-stack developer'],
  },
};

export const fakeAi = {
  model: 'fake',
  promptVersion: 'fake-1',
  /** Returns the reply as text, like a real model. */
  async generate(task) {
    return { text: JSON.stringify(REPLIES[task]), inputTokens: 0, outputTokens: 0 };
  },
};
