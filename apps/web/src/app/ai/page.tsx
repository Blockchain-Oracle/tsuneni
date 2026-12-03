import type { Metadata } from "next";
import { AiScreen } from "@/features/ai/ai-screen";

export const metadata: Metadata = { title: "Use Tsuneni in your AI app", description: "Add Tsuneni to Claude, ChatGPT, VS Code, Cursor, Goose, Claude Code, Codex or Gemini CLI: ask about your positions, draft a rule, watch one fire." };

export default function Page() {
  return <AiScreen />;
}
