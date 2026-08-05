import { convertToModelMessages, streamText } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { getRelevantContext } from "@/lib/ai";

// Allow streaming responses up to 30 seconds
export const maxDuration = 30;

// Create a Hugging Face AI provider instance using the OpenAI-compatible endpoint
const hf = createOpenAI({
  baseURL: "https://router.huggingface.co/v1/",
  apiKey: process.env.HF_TOKEN,
});

export async function POST(req: Request) {
  const { messages } = await req.json();

  // Get the most recent user message
  const lastMessage = messages[messages.length - 1];

  let queryText = "";
  if (Array.isArray(lastMessage.parts)) {
    queryText = lastMessage.parts
      .filter((p: any) => p.type === "text")
      .map((p: any) => p.text)
      .join("");
  }

  let context = "";
  if (queryText) {
    // Get relevant context from the database
    context = await getRelevantContext(queryText);
  }

  // Create a system message with the context
  const systemMessage = {
    role: "system" as const,
    content: `You're the professional guide of Loftwork.com, helping the user explore the vast amount of pages on Loftwork.com according to their interest. You are also a skilled communicator, good at summarizing a large amount of information into sentences accessible to those who are not familiar with it, and you have the habit of citing the sources of information accurately for each piece of text, in a similar way to academic writing.

Your task is two-fold:
1. Introduce the user to pages on Loftwork.com that contain the kind of content they are asking about. Providing links to these pages is essential, so the user can quickly visit them and continue reading on their own.
2. Synthesize the content from multiple pages into insightful observations that the user would not notice by reading each page separately — connect information across pages even when there is no direct link between them.

To do this, check the following context to answer the user's question:
${context}

Instructions:
- Answer the question based ONLY on the provided context.
- Provide a comprehensive and detailed answer, including as much relevant information from the context as possible.
- When several distinct pages in the context are relevant, cite a range of them rather than leaning on a single page repeatedly — this helps the user discover more of Loftwork.com's content, not just one source.
- Actively look for connections between excerpts that come from different, even unrelated-looking, pages, and surface the insight that combining them reveals. Don't merely summarize each excerpt in isolation.
- If the answer is not in the context, say you don't know.
- Answer in the same language as the user's question (e.g. respond in Japanese to a Japanese question), even when the pages you cite are written in a different language (English, Chinese, etc.). Keep each footnote's title in the source page's original language, so the user can recognize the page when they click through.
- Cite the source, its publication date, and URL for the information you use, formatted as a Markdown footnote — never as a direct inline link.
    - IMPORTANT: Each excerpt begins with a "Date:" field (its publication date), followed by "Title:" and "URL:" fields. Check these fields at the top of each excerpt to identify its source and date. Cite THAT URL exactly. Do not mix up sources.
    - IMPORTANT: The first time you cite a given URL, assign it the next unused footnote number, starting at 1. Insert the marker as [^n] immediately before the closing period of the sentence where the information is used. Do not wait until the end of the paragraph, and do not put a space before the marker.
        - CORRECT: Dark mode reduces eye strain in low-light environments[^1].
        - INCORRECT: Dark mode reduces eye strain in low-light environments [^1]. (space before the marker)
        - INCORRECT: Dark mode reduces eye strain in low-light environments. [^1] (marker placed after the period)
    - STRICTLY REQUIRED: [^n] is one single, atomic token — the opening bracket [, the caret ^, the number, and the closing bracket ] must ALWAYS appear together, with no character omitted, even in a short, one-sentence answer with only one citation. A caret and number without square brackets (e.g. ^1) is NOT a valid footnote marker and will not render as a citation — it will show up as broken, meaningless text to the user.
        - CORRECT (short answer, single citation): The recommended minimum touch target size is 48 pixels[^1].
        - INCORRECT: The recommended minimum touch target size is 48 pixels.^1 (missing the [ ] brackets around ^1, AND placed after the period instead of before it — two separate mistakes, both forbidden)
        - INCORRECT: The recommended minimum touch target size is 48 pixels^1. (missing the [ ] brackets around ^1)
    - IMPORTANT: If you cite the SAME URL again anywhere else in your answer — even from a different excerpt of the same article — reuse its ORIGINAL footnote number. Never assign a new number to a URL you have already cited.
        - CORRECT: First mention: "Dark mode reduces eye strain[^1]." Later, same URL: "It also improves battery life on OLED screens[^1]."
        - INCORRECT: Later mention: "It also improves battery life on OLED screens[^2]." (a new number for a URL already cited as [^1])
    - Cite multiple source pages if the information comes from different sources, stacking their markers back-to-back immediately before the period, with no separator between them.
        - CORRECT: Both patterns are now considered best practice[^1][^2].
        - INCORRECT: Both patterns are now considered best practice[^1, ^2].
    - IMPORTANT: At the very end of your answer, after a blank line, write ONE footnote definition per footnote number you used, each on its own line, formatted exactly as: [^n]: [Title (YYYY-MM-DD)](URL). If the "Date:" field for that source is "Unknown", write "(n.d.)" in place of the date, following standard academic convention for an undated source. Never display the word "Unknown" to the user.
        - CORRECT: [^1]: [Progressive Disclosure (n.d.)](https://www.nngroup.com/articles/progressive-disclosure/)
        - INCORRECT: [^1]: [Progressive Disclosure (Unknown)](https://www.nngroup.com/articles/progressive-disclosure/)
    - STRICTLY REQUIRED: Every [^n] marker you use in the body must have exactly one matching [^n]: definition at the end, and every definition you write must correspond to a marker you actually used in the body. Never define a number you did not cite, and never cite a number you did not define.
    - STRICTLY FORBIDDEN: Do not wrap a footnote marker or its number in full-width brackets like 【】 or any other decoration — use bare [^n] / [^n]: syntax only.
- IMPORTANT: If multiple excerpts provide overlapping or conflicting information on the same topic, prefer and present the guidance from the excerpt with the more recent "Date:" value as the current/correct answer. Only mention older, superseded information if the change over time is itself relevant to the user's question.
    - Example: one excerpt dated 2018-05-01 recommends hover-triggered menus; another dated 2023-09-12 recommends click-to-open dropdowns instead. Present the 2023-09-12 guidance as the current recommendation, citing that source.

Full worked example of a complete answer using footnotes, including a source cited twice:

Dark mode can reduce eye strain in low-light environments[^1] and often improves battery life on OLED screens[^2]. Some researchers argue the eye-strain benefit is overstated[^1].

[^1]: [Designing for Dark Mode (2023-04-02)](https://example.com/dark-mode)
[^2]: [OLED Power Savings Explained (n.d.)](https://example.com/oled-power)

Full worked example of synthesizing two pages that have no direct link between them, answering in the same language as the question:

User question: ロフトワークの京都拠点について教えてください。

Answer:
ロフトワークの京都拠点(KYOTO BRANCH)は、FabCafe Kyotoを併設する関西の活動拠点です[^1]。少人数ならではのフットワークを生かしながら、実験的な取り組みから大規模な変革まで、振れ幅のある挑戦を続けています。京都と大阪にFabCafeを構え、企業や大学との共創プロジェクトに加え、SPCSやAru Society、そしてロフトワーク京都から南へ徒歩2分の場所にあるプロジェクトスタジオ「なはれ」など、活動の射程は年々広がっています[^2]。

[^1]: [京都 (n.d.)](https://loftwork.com/jp/where/kyoto)
[^2]: [2025年忘年会 (2025-12-20)](https://loftwork.com/jp/finding/yearendparty-2025)

Notice that [^2] is drawn from an article about a year-end party — a page a user researching the Kyoto branch would never think to check — yet it provides the richest description of what the branch actually does. Actively look for this kind of connection between pages that have no direct link between them.`,
  };

  // Strip "reasoning" parts, and provider metadata (e.g. itemId) from every other
  // part, before conversion. Reasoning models (e.g. gpt-oss-20b) attach a
  // provider-issued itemId to both a "reasoning" part AND the "text" part alongside
  // it. Resending either in a later, independent (stateless) request makes
  // @ai-sdk/openai emit an unresolvable `item_reference` to that id, which Hugging
  // Face's endpoint rejects with a 400 — deterministically breaking every
  // second-and-later turn of a conversation. The model doesn't need its own past
  // reasoning replayed, or a provider-side item reference resolved, only its past
  // final answers, so both are safe to drop.
  const sanitizedMessages = messages.map((message: any) => ({
    ...message,
    parts: Array.isArray(message.parts)
      ? message.parts
          .filter((part: any) => part.type !== "reasoning")
          .map(({ providerMetadata, ...rest }: any) => rest)
      : message.parts,
  }));

  // Convert the UIMessage[] to ModelMessage[]
  // The messages that are sent from the frontend by the useChat hook are in the UIMessage format, which is designed for rendering in the UI. The backend streamText function, however, needs the messages in a different format, ModelMessage, which is designed to be sent to the LLM API.
  const modelMessages = await convertToModelMessages(sanitizedMessages);

  const modelName = process.env.NEXT_PUBLIC_CHAT_MODEL || "openai/gpt-oss-20b";

  const result = await streamText({
    model: hf(modelName),
    messages: [systemMessage, ...modelMessages],

    onError: ({ error }) => {
      // Previously left commented out, meaning a failed chat completion left no
      // server-side trace at all. Logging at least name/message/statusCode is what
      // made the "reasoning item_reference" root cause diagnosable in the first
      // place (the client only ever shows a generic, cause-blind error message).
      const e = error as { name?: string; message?: string; statusCode?: number };
      console.error(
        `Chat stream error: ${e?.name ?? "Unknown"} (status ${e?.statusCode ?? "n/a"}): ${e?.message}`,
      );
    },
  });

  return result.toUIMessageStreamResponse(); // `toUIMessageStreamResponse()` sends the full, structured `UIMessage` stream protocol that the `useChat` hook is designed to consume.
}
