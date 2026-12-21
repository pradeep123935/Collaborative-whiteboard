import { sameOrigin } from "@/lib/origin";
import { session } from "@/lib/auth";
import { synchronize } from "@/lib/rooms.mts";

export const runtime = "nodejs";

export async function POST(request: Request, context: {params: Promise<{room:string}>}) {
  const current = await session();
  if (!current) return Response.json({message:"Please log in to join the whiteboard."},{status:401});
  if (!sameOrigin(request)) return Response.json({message:"Origin mismatch"},{status:403});
  const {room} = await context.params;
  return synchronize(room, current.user, await request.text());
}
