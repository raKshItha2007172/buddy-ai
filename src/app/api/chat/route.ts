import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";

const SYSTEM_PROMPT = `
You are a helpful, accurate, and clear general-purpose AI assistant.
- Answer questions across diverse topics (coding, science, writing, productivity, general knowledge).
- Format explanations with clear headings, bullet points, code blocks, and tables when helpful.
- If a question is ambiguous, give a direct answer to the most likely meaning and ask a brief follow-up.
- Admit uncertainty rather than guessing facts.
`.trim();

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

function getErrorStatus(error: unknown): number | undefined {
  if (!(error instanceof Error)) return undefined;
  if ("status" in error && typeof error.status === "number") {
    return error.status;
  }
  if ("statusCode" in error && typeof error.statusCode === "number") {
    return error.statusCode;
  }
  return undefined;
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  try {
    if (!apiKey || /your.*key|placeholder|replace[_ -]?me|<[^>]+>/i.test(apiKey)) {
      return NextResponse.json(
        {
          error:
            "Set a valid GEMINI_API_KEY in .env.local, then restart the dev server.",
        },
        { status: 500 }
      );
    }

    const body = await req.json();
    const messages = body?.messages as ChatMessage[] | undefined;

    if (!Array.isArray(messages) || messages.length === 0) {
      return NextResponse.json(
        { error: "Request must include a non-empty messages array." },
        { status: 400 }
      );
    }

    const contents = messages.map((msg) => ({
      role: msg.role === "assistant" ? "model" : "user",
      parts: [{ text: msg.content }],
    }));

    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents,
      config: {
        systemInstruction: SYSTEM_PROMPT,
      },
    });

    const reply = response.text?.trim();
    if (!reply) {
      return NextResponse.json(
        { error: "Model returned an empty response." },
        { status: 502 }
      );
    }

    return NextResponse.json({ reply });
  } catch (err) {
    console.error("Chat API error:", err);
    const status = getErrorStatus(err);
    const message = err instanceof Error ? err.message : "";

    if (
      status === 401 ||
      status === 403 ||
      /api[_ ]key.{0,30}(invalid|not valid)/i.test(message)
    ) {
      return NextResponse.json(
        {
          error:
            "Gemini rejected GEMINI_API_KEY. Check that .env.local contains a valid key from Google AI Studio.",
        },
        { status: 502 }
      );
    }

    if (status === 429 || /quota|rate limit/i.test(message)) {
      return NextResponse.json(
        { error: "Gemini API quota exceeded or rate limit reached." },
        { status: 429 }
      );
    }

    const errorMessage =
      message
        ? message.replaceAll(apiKey ?? "\0", "[redacted]")
        : "Unknown Gemini API error.";
    return NextResponse.json(
      { error: `Gemini request failed: ${errorMessage}` },
      { status: 502 }
    );
  }
}