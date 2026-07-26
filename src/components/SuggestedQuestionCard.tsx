"use client";

interface SuggestedQuestionCardProps {
  question: string;
  onSendMessage: (message: { text: string }) => void;
}

export default function SuggestedQuestionCard({
  question,
  onSendMessage,
}: SuggestedQuestionCardProps) {
  return (
    <button
      type="button"
      onClick={() => onSendMessage({ text: question })}
      className="w-full rounded-xl bg-[#43475f] p-4 text-left text-sm text-white shadow-md transition-all hover:-translate-y-0.5 hover:bg-[#5f637b] hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:ring-offset-gray-800"
    >
      {question}
    </button>
  );
}
