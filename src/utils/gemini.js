const apiKey = (import.meta.env.VITE_GEMINI_API_KEY || '').trim()
const model = (import.meta.env.VITE_GEMINI_MODEL || 'gemini-2.5-flash').trim()

export function hasGeminiApiKey() {
  return Boolean(apiKey)
}

// Llama a Gemini generateContent por REST usando fetch nativo.
// La clave se envía en el header x-goog-api-key para no exponerla en la URL.
export async function askGemini({ systemInstruction, userText, generationConfig = {} }) {
  if (!hasGeminiApiKey()) {
    throw new Error('Falta configurar VITE_GEMINI_API_KEY en el archivo .env.')
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`

  const body = {
    systemInstruction: {
      parts: [{ text: systemInstruction }]
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userText }]
      }
    ],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 1400,
      responseMimeType: 'application/json',
      ...generationConfig
    }
  }

  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify(body)
    })
  } catch {
    throw new Error('No se pudo conectar con la API de Gemini. Revisá tu conexión o CORS.')
  }

  const data = await response.json().catch(() => null)

  if (!response.ok) {
    const message = data?.error?.message || `Gemini respondió con estado ${response.status}.`
    throw new Error(message)
  }

  const text = data?.candidates?.[0]?.content?.parts
    ?.filter((part) => !part.thought)
    .map((part) => part.text || '')
    .join('')
    .trim()

  if (!text) {
    throw new Error('Gemini no devolvió una respuesta utilizable.')
  }

  return text
}
