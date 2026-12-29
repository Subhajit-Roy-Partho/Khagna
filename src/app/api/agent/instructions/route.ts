import { instructionsResponse } from "@/lib/agent-instructions";

// Public, no auth: how an AI agent fills a user's wallet with a token the user issued (docs/29).
export function GET() {
  return instructionsResponse();
}
