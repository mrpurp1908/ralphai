import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
export async function GET() {
  const vision = !!((process.env.VISION_API_KEY && process.env.VISION_BASE_URL && process.env.VISION_MODEL) || process.env.KUNAVO_API_KEY);
  return NextResponse.json({ vision, imageGeneration: !!process.env.KUNAVO_API_KEY, videoGeneration: !!process.env.KUNAVO_API_KEY, documentAnalysis: !!process.env.KUNAVO_API_KEY, fileExport: true });
}
