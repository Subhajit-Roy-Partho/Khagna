import { AGENT_SPEC } from "@/lib/agent-spec";

// GET /api/agent/spec: public, no auth. The machine-readable agent API (endpoints, scopes, limits, examples).
export function GET() {
  return Response.json(AGENT_SPEC, { headers: { "Cache-Control": "public, max-age=300" } });
}
