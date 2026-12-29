const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

async function fetchGeminiRecommendations(subject, groupSummaries, apiKey, customFetch = fetch) {
  if (!apiKey) {
    throw new Error('Missing GEMINI_API_KEY');
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_MODEL}:generateContent`;

  const prompt = `Student requested subject: "${subject}"
Available study groups (JSON):
${JSON.stringify(groupSummaries)}

Task: Recommend up to 5 relevant study groups from the list above based on the requested subject.
Return ONLY a valid JSON array where each element is an object with:
- "id": number (the group ID)
- "explanation": string (short explanation why it matches)
No extra text or markdown formatting outside the JSON array if possible.`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);

  let parsed;
  try {
    const response = await customFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt }
            ]
          }
        ]
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      if (response.status === 429) {
        throw new Error('Rate limited');
      }
      throw new Error(`Gemini API error: ${response.status} ${errorText}`);
    }

    const data = await response.json();
    const candidate = data.candidates?.[0];
    const part = candidate?.content?.parts?.[0];
    const text = part?.text;

    if (!text) {
      throw new Error('Invalid model output: empty response');
    }

    const cleanedText = text.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
    parsed = JSON.parse(cleanedText);

    if (!Array.isArray(parsed)) {
      throw new Error('Invalid model output: not an array');
    }
  } catch (err) {
    if (err.name === 'AbortError' || err.code === 'ABORT_ERR' || (err.message && err.message.toLowerCase().includes('abort'))) {
      throw new Error('Model request timed out');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }

  return parsed;
}

module.exports = {
  fetchGeminiRecommendations
};
