const MODEL = "gemini-3.5-flash-lite";
const MAX_MESSAGE_LENGTH = 8000;
const MAX_IMAGE_BASE64_LENGTH = 6000000;

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp"
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname !== "/api/chat") {
      return env.ASSETS.fetch(request);
    }

    if (request.method !== "POST") {
      return json({ error: "Método no permitido." }, 405, {
        Allow: "POST"
      });
    }

    const apiKey = env.GEMINI_API_KEY;

    if (!apiKey) {
      return json({
        error: "Falta configurar GEMINI_API_KEY en Cloudflare."
      }, 500);
    }

    let body;

    try {
      body = await request.json();
    } catch {
      return json({
        error: "El cuerpo de la petición no contiene JSON válido."
      }, 400);
    }

    const message = typeof body?.message === "string"
      ? body.message.trim()
      : "";

    const image = body?.image ?? null;

    const voiceMode = body?.voiceMode === true;

    const history = Array.isArray(body?.history)
      ? body.history.slice(voiceMode ? -8 : -20)
          .filter(item =>
            item &&
            (item.role === "user" || item.role === "model") &&
            typeof item.text === "string" &&
            item.text.trim()
          )
          .map(item => ({
            role: item.role,
            parts: [{
              text: item.text.slice(0, MAX_MESSAGE_LENGTH)
            }]
          }))
      : [];

    if (!message && !image) {
      return json({
        error: "Escribe una consulta o selecciona una imagen."
      }, 400);
    }

    if (message.length > MAX_MESSAGE_LENGTH) {
      return json({
        error: "La consulta es demasiado larga."
      }, 413);
    }

    const parts = [];

    if (message) {
      parts.push({ text: message });
    }

    if (image !== null) {
      if (
        typeof image !== "object" ||
        !ALLOWED_IMAGE_TYPES.has(image.mimeType) ||
        typeof image.data !== "string" ||
        image.data.length === 0 ||
        image.data.length > MAX_IMAGE_BASE64_LENGTH ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)
      ) {
        return json({
          error: "La imagen no es válida o supera el tamaño permitido."
        }, 400);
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
      "Responde de forma clara, práctica y directa.",
      "Si recibes una imagen, analiza únicamente lo que realmente se vea.",
      "Si algo no se distingue, dilo y no inventes armas, objetos, enemigos, cantidades ni estados.",
      "Cuando recibas una observación automática, compara la captura con el historial reciente: busca cambios, amenazas cercanas, recursos, objetivos y oportunidades tácticas.",
      "En observaciones automáticas, no repitas lo que ya se dijo. Si no hay ningún cambio relevante ni consejo que merezca interrumpir al jugador, responde exactamente [[SILENT]]. Si hay algo importante, da una sola recomendación breve, concreta y accionable.",
      "Adapta los consejos al contexto y estilo de juego que aparezcan en la conversación, sin asumir preferencias que no se hayan mostrado.",
      "No afirmes ver vídeo en directo ni controlar la consola. Las imágenes son capturas puntuales.",
      "Evita Markdown complejo y símbolos decorativos porque tus respuestas también se leen en voz alta.",
      ...(voiceMode ? ["MODO VOZ: responde de forma inmediata y concisa, normalmente en 1 a 3 frases y unas 20 a 45 palabras. Prioriza una respuesta útil para escuchar mientras se juega; no añadas introducciones ni listas largas salvo que sean necesarias."] : [])
    ].join(" ");

    try {
      const model = env.GEMINI_MODEL || MODEL;

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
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
            contents: [
              ...history,
              {
                role: "user",
                parts
              }
            ],
            generationConfig: {
              temperature: 0.65,
              maxOutputTokens: voiceMode ? 260 : 900
            }
          })
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const apiMessage = data?.error?.message;

        return json({
          error: typeof apiMessage === "string"
            ? apiMessage
            : "Error de conexión con Gemini.",
          upstreamStatus: response.status
        }, 502);
      }

      const reply = data?.candidates?.[0]?.content?.parts
        ?.map(part =>
          typeof part.text === "string" ? part.text : ""
        )
        .join("\n")
        .trim();

      if (!reply) {
        return json({
          error: "Gemini no ha devuelto texto."
        }, 502);
      }

      return json({ reply });

    } catch {
      return json({
        error: "No se pudo contactar con Gemini."
      }, 502);
    }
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
