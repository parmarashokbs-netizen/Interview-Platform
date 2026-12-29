// Stands in for Gemini when there is no API key: free, instant and always the same.
const PLACEHOLDER = 'Placeholder: set GEMINI_API_KEY to get real AI feedback.';

/** Labels by simple keywords, and scores by length only. */
function message({ question, message: text, answerOnly }) {
  if (/\b(skip|don.?t know)\b/i.test(text)) return { label: 'skip' };
  if (!answerOnly) {
    if (/\bhint\b/i.test(text)) return { label: 'hint' };
    if (/don.?t understand/i.test(text)) return { label: 'clarify', reply: `In other words: ${question.text}`.slice(0, 300) };
    if (/10\/10/.test(text)) return { label: 'off_topic' };
  }
  const score = text.length < 40 ? 3 : 7;
  return {
    label: 'answer',
    score,
    feedback: { strengths: [PLACEHOLDER], gaps: [], advice: PLACEHOLDER },
    followUp: question.isFollowUp
      ? { ask: false }
      : { ask: true, topic: question.topic, question: 'Can you give a real example of that?', hint: 'Think of a project you worked on.' },
  };
}

const REPLIES = {
  resume: () => ({
    impact: { points: 12, reason: PLACEHOLDER },
    roleFit: { points: 12, reason: PLACEHOLDER },
    clarity: { points: 6, reason: PLACEHOLDER },
    skills: ['JavaScript', 'SQL'],
    gaps: ['System design', 'Testing'],
    suggestedRoles: ['Backend developer', 'Full-stack developer'],
  }),
  questions: ({ role, gaps, count }) => ({
    questions: Array.from({ length: count }, (_, i) => {
      const topic = gaps[i] ?? 'General';
      return { topic, text: `Placeholder question ${i + 1} about ${topic} for a ${role}.`.slice(0, 500), hint: 'Placeholder hint.' };
    }),
  }),
  message,
  report: () => ({ summary: PLACEHOLDER, advice: [PLACEHOLDER] }),
};

export const fakeAi = {
  model: 'fake',
  promptVersion: 'fake-1',
  /** Returns the reply as text, like a real model. */
  async generate(task, input) {
    return { text: JSON.stringify(REPLIES[task](input)), inputTokens: 0, outputTokens: 0 };
  },
};
