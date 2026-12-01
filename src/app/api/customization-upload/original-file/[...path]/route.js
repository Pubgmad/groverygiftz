import { NextResponse } from 'next/server';
import path from 'path';
import { readUploadFile } from '@/lib/uploadStorage';

export const dynamic = 'force-dynamic';

async function resolveOriginalRelativePath(params) {
  const { path: pathParts = [] } = await params;
  const relativePath = pathParts
    .map((part) => {
      try { return decodeURIComponent(part); } catch { return part; }
    })
    .join('/');
  if (!relativePath.startsWith('customizations/')) return null;
  if (relativePath.startsWith('customizations/previews/')) return null;
  return relativePath;
}

export async function HEAD(req, { params }) {
  const { requireAdminPermission } = await import('@/lib/adminAccess');
  const { error } = await requireAdminPermission('orders', 'read');
  if (error) return error;

  try {
    const { statUploadFile } = await import('@/lib/uploadStorage');
    const relativePath = await resolveOriginalRelativePath(params);
    if (!relativePath) return NextResponse.json({ error: 'Invalid file' }, { status: 400 });
    const file = await statUploadFile(relativePath);
    if (!file) return NextResponse.json({ error: 'Original file not found' }, { status: 404 });
    return new NextResponse(null, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(file.size),
        'Cache-Control': 'private, no-transform',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return NextResponse.json({ error: 'Original file not found' }, { status: 404 });
  }
}

export async function GET(req, { params }) {
  const { requireAdminPermission } = await import('@/lib/adminAccess');
  const { error } = await requireAdminPermission('orders', 'read');
  if (error) return error;

  try {
    const relativePath = await resolveOriginalRelativePath(params);
    if (!relativePath) return NextResponse.json({ error: 'Invalid file' }, { status: 400 });
    const file = await readUploadFile(relativePath);
    if (!file) return NextResponse.json({ error: 'Original file not found' }, { status: 404 });
    const downloadName = new URL(req.url).searchParams.get('name') || path.basename(relativePath);
    return new NextResponse(file.buffer, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(file.stat.size),
        'Content-Disposition': `attachment; filename="${downloadName.replace(/"/g, '')}"`,
        'Cache-Control': 'private, no-transform',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return NextResponse.json({ error: 'Original file not found' }, { status: 404 });
  }
}
