import React from "react";
import { type UIMessage } from "ai";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import BlinkingCursor from "@/components/BlinkingCursor";

interface ChatMessageProps {
  message: UIMessage;
  isLastMessage: boolean;
  isStreaming: boolean;
}

// Matches the footnote definitions the chat system prompt instructs the LLM
// to emit, one per line: [^n]: [Title (date)](URL)
const FOOTNOTE_DEFINITION_PATTERN = /^\[\^([^\]]+)\]:\s*\[[^\]]*\]\((\S+)\)/gm;

export default function ChatMessage({
  message,
  isLastMessage,
  isStreaming,
}: ChatMessageProps) {
  const isUser = message.role === "user";
  const showCursor = isLastMessage && isStreaming && !isUser;
  // Scopes footnote ids (fn-1, fnref-1, footnote-label, ...) to this message,
  // so ids stay unique across multiple AI replies in one conversation.
  const footnoteLabelId = `msg-${message.id}-footnote-label`;

  return (
    <li
      className={`flex ${isUser ? "justify-end" : "justify-start"}`}
      role="listitem"
    >
      <div
        className={`prose prose-invert rounded-2xl p-4 max-w-xl ${
          isUser ? "bg-[#43475f] text-white" : "bg-[#262a42] text-white"
        }`}
      >
        {/* Let TypeScript infer the type of 'part' here */}
        {message.parts.map((part, index) => {
          if (part.type === "text") {
            // The in-text footnote marker's href always points at an
            // in-page anchor (remark-gfm's own behavior, not configurable).
            // We want it to open the cited article directly instead, so we
            // look up each footnote number's real URL from the definitions
            // the LLM writes at the end of its answer.
            const footnoteUrls = new Map<string, string>();
            for (const m of part.text.matchAll(FOOTNOTE_DEFINITION_PATTERN)) {
              footnoteUrls.set(m[1], m[2]);
            }

            return (
              <ReactMarkdown
                key={index}
                remarkPlugins={[remarkGfm]}
                remarkRehypeOptions={{
                  clobberPrefix: `msg-${message.id}-`,
                }}
                components={{
                  a: ({ node, ...props }) => {
                    if ("data-footnote-ref" in props) {
                      const footnoteId = String(props.href ?? "").replace(
                        /^#.*fn-/,
                        "",
                      );
                      return (
                        <a
                          {...props}
                          href={footnoteUrls.get(footnoteId) ?? props.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-describedby={footnoteLabelId}
                          className="mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#c0a700] px-1 align-baseline text-[10px] font-medium leading-none text-white no-underline hover:bg-blue-500/40 hover:text-blue-100"
                        />
                      );
                    }

                    // No backlink: a single article can be cited by more
                    // than one in-text marker, so a 1:1 "back to text" link
                    // wouldn't make sense.
                    if ("data-footnote-backref" in props) {
                      return null;
                    }

                    // Plain link — under the citation prompt rules this only
                    // occurs inside a footnote definition (the article title
                    // in the reference list at the end of the answer).
                    return (
                      <a
                        {...props}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline text-[11px] text-[#c0a700] underline decoration-[#c0a700] underline-offset-2 hover:text-blue-300 hover:decoration-blue-300"
                      />
                    );
                  },
                  sup: ({ node, ...props }) => (
                    <sup {...props} className="align-baseline text-[100%]" />
                  ),
                  section: ({ node, ...props }) => {
                    if (!("data-footnotes" in props)) {
                      return <section {...props} />;
                    }
                    return (
                      <section
                        {...props}
                        className="mt-3 border-t border-gray-600/50 pt-2 text-[11px] leading-snug text-white"
                      />
                    );
                  },
                  h2: ({ node, id, ...props }) => {
                    if (id !== "footnote-label") {
                      return <h2 id={id} {...props} />;
                    }
                    return (
                      <h2
                        id={footnoteLabelId}
                        className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-white"
                      >
                        参照ページ
                      </h2>
                    );
                  },
                }}
              >
                {part.text}
              </ReactMarkdown>
            );
          }
          // Return null for other part types we don't handle yet
          return null;
        })}
        {showCursor && <BlinkingCursor />}
      </div>
    </li>
  );
}
