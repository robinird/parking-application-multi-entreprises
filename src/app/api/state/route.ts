import { NextRequest, NextResponse } from 'next/server';
import { readDB, writeDB } from '@/lib/db';
import { CompanyConfig, AppState } from '@/types';

export const dynamic = 'force-dynamic';

// ---------------------------------------------------------------------------
// GET /api/state?companyId=xxx
// Retourne la CompanyData complète (config + state)
// ---------------------------------------------------------------------------
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const companyId = req.nextUrl.searchParams.get('companyId');

    if (!companyId || companyId.trim() === '') {
      return NextResponse.json(
        { success: false, error: 'Le paramètre companyId est requis.' },
        { status: 400 }
      );
    }

    const companyData = await readDB(companyId.trim());

    return NextResponse.json({ success: true, ...companyData });
  } catch (error) {
    console.error('[GET /api/state] Erreur:', error);
    return NextResponse.json(
      { success: false, error: 'Erreur interne du serveur lors de la récupération de l\'état.' },
      { status: 500 }
    );
  }
}

// ---------------------------------------------------------------------------
// POST /api/state
// Body: { companyId: string, config?: Partial<CompanyConfig>, state?: Partial<AppState> }
// Met à jour config et/ou state de l'entreprise et sauvegarde en BDD.
// ---------------------------------------------------------------------------
export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const body = (await req.json()) as {
      companyId?: unknown;
      config?: Partial<CompanyConfig>;
      state?: Partial<AppState>;
    };

    if (typeof body.companyId !== 'string' || body.companyId.trim() === '') {
      return NextResponse.json(
        { success: false, error: 'Le champ companyId est requis.' },
        { status: 400 }
      );
    }

    const companyId = body.companyId.trim();
    const currentData = await readDB(companyId);

    // Merge config
    const updatedConfig: CompanyConfig = {
      ...currentData.config,
      ...(body.config ?? {}),
      companyId, // immutable — on s'assure qu'il ne change pas
      features: {
        ...currentData.config.features,
        ...(body.config?.features ?? {}),
      },
    };

    // Si totalSpaces est mis à jour dans la config, on synchronise l'état
    const newTotalSpaces =
      typeof updatedConfig.totalSpaces === 'number' && !isNaN(updatedConfig.totalSpaces)
        ? updatedConfig.totalSpaces
        : currentData.state.totalSpaces;

    // Merge state
    const mergedStateRaw: AppState = {
      ...currentData.state,
      ...(body.state ?? {}),
      totalSpaces: newTotalSpaces,
    };

    // Recalcul des compteurs
    const parkedUsersCount = mergedStateRaw.users.filter((u) => u.isParked).length;
    const updatedState: AppState = {
      ...mergedStateRaw,
      parkedUsersCount,
      availableSpaces: Math.max(0, newTotalSpaces - parkedUsersCount),
    };

    const savedData = await writeDB(companyId, {
      config: updatedConfig,
      state: updatedState,
    });

    return NextResponse.json({ success: true, ...savedData });
  } catch (error) {
    console.error('[POST /api/state] Erreur:', error);
    return NextResponse.json(
      { success: false, error: 'Erreur lors de la modification de l\'état du parking.' },
      { status: 500 }
    );
  }
}
