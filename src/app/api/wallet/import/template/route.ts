import { NextRequest } from "next/server";
import { WALLET_AGENT_PROMPT, WALLET_TEMPLATE_YAML, walletTemplateJson } from "@/lib/wallet-import-template";

export const dynamic = "force-dynamic";

// GET /api/wallet/import/template            -> the example YAML (text/yaml)
//     ?format=json                           -> the JSON twin
//     ?kind=prompt                           -> the AI-agent prompt (text/plain)
//     &download=1                            -> as a file download
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const download = q.get("download") === "1";
  let body = WALLET_TEMPLATE_YAML;
  let type = "text/yaml; charset=utf-8";
  let file = "khagna-wallet-template.yaml";
  if (q.get("kind") === "prompt") {
    body = WALLET_AGENT_PROMPT;
    type = "text/plain; charset=utf-8";
    file = "khagna-wallet-agent-prompt.txt";
  } else if (q.get("format") === "json") {
    body = walletTemplateJson();
    type = "application/json; charset=utf-8";
    file = "khagna-wallet-template.json";
  }
  const headers: Record<string, string> = { "Content-Type": type, "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" };
  if (download) headers["Content-Disposition"] = `attachment; filename="${file}"`;
  return new Response(body, { headers });
}
