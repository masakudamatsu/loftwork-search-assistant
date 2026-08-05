"use client";

import { FC } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import ChatInput from "@/components/ChatInput";
import MessageList from "@/components/MessageList";
import TypingIndicator from "@/components/TypingIndicator";
import MetadataDisplay from "@/components/MetadataDisplay";
import SuggestedQuestionCard from "@/components/SuggestedQuestionCard";
import suggestedQuestions from "@/data/suggestedQuestions.json";

interface ChatInterfaceProps {
  lastCrawledAt: string | null;
}

const ChatInterface: FC<ChatInterfaceProps> = ({ lastCrawledAt }) => {
  const { messages, sendMessage, status, stop, error, regenerate } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });

  const handleSendMessage = (message: { text: string }) => {
    sendMessage({
      role: "user",
      parts: [{ type: "text", text: message.text }],
    });
  };

  const isLoading = status === "submitted" || status === "streaming";
  const isStreaming = status === "streaming";

  return (
    <main className="flex h-screen flex-col p-4 sm:p-8">
      {messages.length === 0 ? (
        // Welcome Screen
        <div className="flex h-full flex-col gap-8 items-center justify-center mx-2 sm:mx-16 md:mx-auto max-w-[650px]">
          <div className="flex flex-col gap-4 mb-4 text-left text-white">
            <h1 className="font-display text-[10vw] sm:text-[8vw] md:text-7xl leading-none font-semibold">
              Loftwork.com <span>Search Assistant</span>
            </h1>
            <p className="">
              Loftwork について知りたいことを入力してください。
              サイト全体を検索して、参照ページへのリンク付きでお答えします。
            </p>
          </div>

          <div className="w-full max-w-2xl">
            <ChatInput
              onSendMessage={handleSendMessage}
              isLoading={isLoading}
              stop={stop}
              placeholder="キーワードでも文章でも"
            />
          </div>
          <h2 className="font-display text-1xl font-semibold text-white w-full text-left">
            Popular Questions
          </h2>
          <div className="grid w-full max-w-2xl gap-3 sm:grid-cols-2">
            {suggestedQuestions.map((question) => (
              <SuggestedQuestionCard
                key={question}
                question={question}
                onSendMessage={handleSendMessage}
              />
            ))}
          </div>
          <MetadataDisplay variant="welcome" lastCrawledAt={lastCrawledAt} />
        </div>
      ) : (
        // Active Chat
        <>
          <div className="flex-grow overflow-y-auto">
            <div className="mx-auto w-full max-w-2xl p-4">
              <MessageList messages={messages} isStreaming={isStreaming} />

              {error && (
                <div className="mt-8 flex flex-col items-center justify-center gap-4 text-center">
                  <p className="text-gray-700">
                    Our servers are at capacity right now. Please hold
                    tight—I’ll be ready to chat again very soon.
                  </p>
                  <button
                    onClick={() => regenerate()}
                    className="rounded bg-blue-500 px-4 py-2 font-semibold text-white hover:bg-blue-700"
                  >
                    Ask Again
                  </button>
                </div>
              )}

              <div className="flex justify-start">
                {status === "submitted" && !error && <TypingIndicator />}
              </div>
            </div>
          </div>
          <div className="w-full max-w-2xl self-center p-4">
            <MetadataDisplay variant="chat" lastCrawledAt={lastCrawledAt} />
            <ChatInput
              onSendMessage={handleSendMessage}
              isLoading={isLoading}
              stop={stop}
              placeholder="続けて質問する..."
            />
          </div>
        </>
      )}
    </main>
  );
};

export default ChatInterface;
