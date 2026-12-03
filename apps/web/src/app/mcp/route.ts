// <app>/mcp: the address people add to their AI app (Claude, ChatGPT, VS Code, Cursor, Goose, Claude Code, Codex,
// Gemini CLI). The handler lives with the rest of the connector in src/mcp.
import { handle, preflight } from "@/mcp/endpoint";

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
export const OPTIONS = preflight;
