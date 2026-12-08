
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
export default async (req) => {
  if (req.method !== "POST") {
    return json({ error: "Método no permitido." }, 405);
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return json({ error: "Falta configurar GEMINI_API_KEY en Netlify." }, 500);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON no válido." }, 400);
  }

  const message = typeof body?.message === "string"
  ? body.message.trim()
  : "";

const image = body?.image;

if (!message && !image) {
  return json({ error: "Escribe una consulta o envía una imagen." }, 400);
}

if (message.length > 8000) {
  return json({ error: "Consulta demasiado larga." }, 413);
}

const parts = [];

if (message) parts.push({ text: message });

if (image) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(image.mimeType) ||
    typeof image.data !== "string" ||
    image.data.length > 6000000
  ) {
    return json({ error: "Imagen no válida o demasiado grande." }, 400);
  }

  parts.push({
    inline_data: {
      mime_type: image.mimeType,
      data: image.data
    }
  });
}
    ? body.message.trim()
    : "";

  if (!message) return json({ error: "Escribe una consulta." }, 400);
  if (message.length > 8000) {
    return json({ error: "Consulta demasiado larga." }, 413);
  }

  const system = "Eres NÉMESIS, un asistente universal de videojuegos en español de España. Ayudas con builds, equipo, habilidades, jefes, misiones y estrategias. Sé claro, práctico y honesto. No afirmes ver partidas ni imágenes que no se te hayan enviado.";

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          system_instruction: {
            parts: [{ text: system }]
          },
          contents: [{
            role: "user",
            parts: parts
          }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 900
          }
        })
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      return json({
        error: data?.error?.message || "Error de conexión con Gemini."
      }, 502);
    }

    const reply = data?.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "")
      .join("\n").trim();

    if (!reply) {
      return json({ error: "Gemini no ha devuelto texto." }, 502);
    }

    return json({ reply });

  } catch {
    return json({
      error: "No se pudo contactar con Gemini."
    }, 502);
  }
};

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}
