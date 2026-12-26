import { NextResponse } from "next/server";
import { openApiDocument } from "@/lib/terminal/api-spec";

/** The API described for machines: import this address into any OpenAPI tool, client generator or GPT action. */
export function GET() {
  return NextResponse.json(openApiDocument(), { headers: { "Cache-Control": "public, max-age=300" } });
}
