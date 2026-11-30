import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// Opens the invoice PDF via a short-lived signed link (RLS + storage policy apply).
export async function GET(request, { params }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: inv } = await supabase.from('invoices').select('file_path').eq('id', id).maybeSingle();
  if (!inv) return new NextResponse('Not found', { status: 404 });

  const { data, error } = await supabase.storage.from('invoices').createSignedUrl(inv.file_path, 120);
  if (error) return new NextResponse(error.message, { status: 500 });
  return NextResponse.redirect(data.signedUrl);
}
