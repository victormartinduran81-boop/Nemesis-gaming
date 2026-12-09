const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const MAX_MESSAGE_LENGTH = 8000;
const MAX_IMAGE_BASE64_LENGTH = 6_000_000;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export default async (req) => {
  if (req.method !== "POST") {
    return json({ error: "Método no permitido." }, 405, { Allow: "POST" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return json({ error: "Falta configurar GEMINI_API_KEY en las variables de entorno de Netlify." }, 500);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "El cuerpo de la petición no contiene JSON válido." }, 400);
  }

  const message = typeof body?.message === "string" ? body.message.trim() : "";
  const image = body?.image ?? null;

const history = Array.isArray(body?.history)
  ? body.history
      .slice(-20)
      .filter(item =>
        item &&
        (item.role === "user" || item.role === "model") &&
        typeof item.text === "string" &&
        item.text.trim()
      )
      .map(item => ({
        role: item.role,
        parts: [{ text: item.text.slice(0, MAX_MESSAGE_LENGTH) }]
      }))
  : [];

  if (!message && !image) {
    return json({ error: "Escribe una consulta o selecciona una imagen." }, 400);
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return json({ error: "La consulta es demasiado larga (máximo 8.000 caracteres)." }, 413);
  }

  const parts = [];
  if (message) parts.push({ text: message });

  if (image !== null) {
    if (
      typeof image !== "object" ||
      !ALLOWED_IMAGE_TYPES.has(image.mimeType) ||
      typeof image.data !== "string" ||
      image.data.length === 0 ||
      image.data.length > MAX_IMAGE_BASE64_LENGTH ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)
    ) {
      return json({ error: "La imagen no es válida o supera el tamaño permitido." }, 400);
    }

    parts.push({
      inline_data: {
        mime_type: image.mimeType,
        data: image.data
      }
    });
  }

  const system = [
    "Eres NÉMESIS, un asistente de videojuegos que habla español de España.",
    "Ayudas con builds, equipo, habilidades, jefes, misiones, tácticas y decisiones durante partidas.",
    "Responde de forma clara, práctica y directa. Prioriza instrucciones que el jugador pueda aplicar ahora.",
    "Si recibes una imagen, analiza únicamente lo que realmente se vea. Si algo no se distingue, dilo y pide una captura más clara.",
    "No afirmes ver vídeo en directo, controlar la consola ni conocer datos que el usuario no te haya proporcionado.",
    "Evita Markdown complejo, tablas y símbolos decorativos cuando una respuesta sencilla sea suficiente, porque la respuesta también puede leerse en voz alta."
  ].join(" ");

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: system }] },
          contents: [...history, { role: "user", parts }],
          generationConfig: {
            temperature: 0.65,
            maxOutputTokens: 900
          }
        })
      }
    );

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const apiMessage = data?.error?.message;
      return json({
        error: typeof apiMessage === "string" ? apiMessage : "Error de conexión con Gemini.",
        upstreamStatus: response.status
      }, 502);
    }

    const reply = data?.candidates?.[0]?.content?.parts
      ?.map((part) => typeof part.text === "string" ? part.text : "")
      .join("\n")
      .trim();

    if (!reply) {
      return json({ error: "Gemini no ha devuelto texto. Prueba con otra consulta o imagen." }, 502);
    }

    return json({ reply });
  } catch (error) {
    return json({
      error: "No se pudo contactar con Gemini. Comprueba la conexión del servidor.",
      detail: process.env.NODE_ENV === "development" ? String(error?.message || error) : undefined
    }, 502);
  }
};

function json(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  });
}
