import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json(
    { message: "Hello, world!", servicio: "LCE Obras", revision: process.env.RENDER_GIT_COMMIT ?? null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
