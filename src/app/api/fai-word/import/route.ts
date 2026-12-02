import { NextResponse } from 'next/server';
import { StandardInputError } from '@/lib/dbService';
import { checkedWordConfirmation, createWordFaiImport } from '@/lib/faiWordImportStorage';
import { previewFaiWord, readBody } from '@/lib/faiWordReader';
import { enqueueStandardWrite } from '@/lib/standardWriteLock';

export function POST(request: Request) {
  return previewFaiWord(request, 'standard');
}

export async function PUT(request: Request) {
  try {
    const body = await readBody(request, 4 * 1024 * 1024);
    const confirmation = checkedWordConfirmation(JSON.parse(body.toString('utf8')));
    const result = await enqueueStandardWrite(() => createWordFaiImport(confirmation));
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof StandardInputError || error instanceof SyntaxError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    console.error('Word FAI import failed:', error);
    return NextResponse.json({ error: '無法建立匯入資料，請再試一次。' }, { status: 500 });
  }
}
