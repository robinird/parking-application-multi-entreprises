import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = (await request.json()) as { password?: unknown };

    if (typeof body.password !== 'string' || body.password.trim() === '') {
      return NextResponse.json(
        { success: false, error: 'Le mot de passe est requis.' },
        { status: 400 }
      );
    }

    const expectedPassword = process.env.SUPER_ADMIN_PASSWORD;

    if (!expectedPassword) {
      console.error('[Admin Auth] SUPER_ADMIN_PASSWORD non défini dans .env.local');
      return NextResponse.json(
        { success: false, error: 'Configuration serveur incomplète.' },
        { status: 500 }
      );
    }

    if (body.password !== expectedPassword) {
      return NextResponse.json(
        { success: false, error: 'Mot de passe incorrect.' },
        { status: 401 }
      );
    }

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error('[Admin Auth] Erreur critique:', error);
    return NextResponse.json(
      { success: false, error: 'Erreur interne du serveur.' },
      { status: 500 }
    );
  }
}
