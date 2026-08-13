import { NextResponse } from 'next/server';
import { readDB, writeDB } from '@/lib/db';
import { Bench, User } from '@/types';

export const dynamic = 'force-dynamic';

// ---------------------------------------------------------------------------
// Helper : résout le benchId scanné à partir du token/QR ou du benchId direct
// ---------------------------------------------------------------------------
function resolveScannedBenchId(
  payload: {
    benchId?: string;
    token?: string;
    qrCodeData?: string;
  },
  benches: Bench[]
): string | undefined {
  const rawToken = typeof payload.token === 'string' ? payload.token.trim() : '';
  const rawQr = typeof payload.qrCodeData === 'string' ? payload.qrCodeData.trim() : '';
  const directBenchId = typeof payload.benchId === 'string' ? payload.benchId.trim() : '';

  const searchKey = rawToken || rawQr || directBenchId;
  if (!searchKey) return undefined;

  let parsedToken = searchKey;
  let parsedId = '';

  try {
    const jsonVal: unknown = JSON.parse(searchKey);
    if (jsonVal !== null && typeof jsonVal === 'object' && !Array.isArray(jsonVal)) {
      const obj = jsonVal as Record<string, unknown>;
      if (typeof obj['token'] === 'string') parsedToken = obj['token'].trim();
      if (typeof obj['benchId'] === 'string') parsedId = obj['benchId'].trim();
      if (typeof obj['id'] === 'string') parsedId = obj['id'].trim();
    }
  } catch {
    // Non-JSON : on utilise la chaîne brute
  }

  const found = benches.find((b) => {
    if (parsedId && b.id === parsedId) return true;
    if (directBenchId && b.id === directBenchId) return true;
    if (b.id === searchKey) return true;
    if (b.qrCodeToken && (b.qrCodeToken === searchKey || b.qrCodeToken === parsedToken)) return true;
    if (b.token && (b.token === searchKey || b.token === parsedToken)) return true;
    if (searchKey.includes(b.id)) return true;
    if (b.qrCodeToken && searchKey.includes(b.qrCodeToken)) return true;
    return false;
  });

  return found ? found.id : (parsedId || directBenchId || searchKey);
}

// ---------------------------------------------------------------------------
// POST /api/park
// Body: { companyId, userId, firstName, lastName, benchId, isParked, token?, qrCodeData? }
// ---------------------------------------------------------------------------
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = (await request.json()) as {
      companyId?: unknown;
      userId?: unknown;
      firstName?: unknown;
      lastName?: unknown;
      benchId?: string;
      isParked?: unknown;
      token?: string;
      qrCodeData?: string;
    };

    const { companyId, userId, firstName, lastName, benchId, isParked, token, qrCodeData } = body;

    if (typeof companyId !== 'string' || companyId.trim() === '') {
      return NextResponse.json(
        { error: 'Le champ companyId est requis.' },
        { status: 400 }
      );
    }

    if (typeof userId !== 'string' || userId.trim() === '') {
      return NextResponse.json(
        { error: 'Le champ userId est requis.' },
        { status: 400 }
      );
    }

    if (typeof isParked !== 'boolean') {
      return NextResponse.json(
        { error: 'Le champ isParked (boolean) est requis.' },
        { status: 400 }
      );
    }

    const normalizedCompanyId = companyId.trim();
    const normalizedUserId = userId.trim();

    const companyData = await readDB(normalizedCompanyId);
    const { config, state } = companyData;

    let targetBench: Bench | undefined = undefined;

    if (isParked) {
      // -----------------------------------------------------------------------
      // Vérification QR Code / Token si requireQrCode est activé
      // -----------------------------------------------------------------------
      if (config.features.requireQrCode) {
        const targetBenchId = resolveScannedBenchId(
          { benchId, token, qrCodeData },
          state.benches
        );

        if (!targetBenchId) {
          return NextResponse.json(
            { error: 'Un QR Code valide ou un token est requis pour se garer.' },
            { status: 400 }
          );
        }

        targetBench = state.benches.find(
          (b) => b.id === targetBenchId || b.qrCodeToken === targetBenchId
        );

        if (!targetBench) {
          return NextResponse.json(
            { error: 'QR code ou token invalide pour ce bench.' },
            { status: 403 }
          );
        }

        // Contrôle de sécurité : ne pas scanner un bench autre que celui assigné
        const existingUser = state.users.find((u) => u.id === normalizedUserId);
        const userAssignedBenchId = existingUser?.benchId;

        if (userAssignedBenchId && targetBench.id !== userAssignedBenchId) {
          return NextResponse.json(
            {
              error: `Le QR code scanné (${targetBench.name}) ne correspond pas à votre bench assigné.`,
            },
            { status: 403 }
          );
        }
      } else {
        // requireQrCode = false → on utilise directement le benchId fourni
        if (benchId) {
          targetBench = state.benches.find((b) => b.id === benchId);
        }
        // Si le bench n'est pas trouvé mais que requireQrCode est false, on continue sans bench strict
      }

      // -----------------------------------------------------------------------
      // 1. Contrôle capacité globale (basé sur config.totalSpaces)
      // -----------------------------------------------------------------------
      const currentParkedCount = state.users.filter((u) => u.isParked).length;
      const globalLimit = config.totalSpaces > 0 ? config.totalSpaces : state.totalSpaces;

      if (currentParkedCount >= globalLimit) {
        return NextResponse.json(
          { error: 'Le parking est globalement complet.' },
          { status: 403 }
        );
      }

      // -----------------------------------------------------------------------
      // 2. Contrôle capacité du bench (si un bench est ciblé)
      // -----------------------------------------------------------------------
      if (targetBench) {
        const benchLimit = targetBench.capacity ?? Infinity;
        const parkedInBench = state.users.filter(
          (u) => u.isParked && u.benchId === targetBench!.id && u.id !== normalizedUserId
        ).length;

        if (parkedInBench >= benchLimit) {
          return NextResponse.json(
            { error: `Le bench ${targetBench.name} a atteint sa capacité maximale.` },
            { status: 403 }
          );
        }

        // -----------------------------------------------------------------------
        // 3. Contrôle capacité de la branche
        // -----------------------------------------------------------------------
        const targetBranch = state.branches.find((br) => br.id === targetBench!.branchId);
        if (targetBranch) {
          const branchLimit = targetBranch.capacity ?? Infinity;
          const branchBenchIds = new Set(
            state.benches.filter((b) => b.branchId === targetBranch.id).map((b) => b.id)
          );
          const parkedInBranch = state.users.filter(
            (u) => u.isParked && u.benchId !== undefined && branchBenchIds.has(u.benchId) && u.id !== normalizedUserId
          ).length;

          if (parkedInBranch >= branchLimit) {
            return NextResponse.json(
              { error: `La branche ${targetBranch.name} est complète.` },
              { status: 403 }
            );
          }
        }
      }
    }

    // -----------------------------------------------------------------------
    // Mise à jour de la liste d'utilisateurs
    // -----------------------------------------------------------------------
    const effectiveBenchId: string | undefined =
      benchId ?? (isParked && targetBench ? targetBench.id : undefined);

    const existingUserIndex = state.users.findIndex((u) => u.id === normalizedUserId);
    let updatedUsers: User[];

    const now = new Date().toISOString();

    if (existingUserIndex !== -1) {
      updatedUsers = state.users.map((u, idx): User => {
        if (idx !== existingUserIndex) return u;
        return {
          ...u,
          firstName: typeof firstName === 'string' && firstName.trim() ? firstName.trim() : u.firstName,
          lastName: typeof lastName === 'string' && lastName.trim() ? lastName.trim() : u.lastName,
          benchId: effectiveBenchId ?? u.benchId,
          isParked,
          parkedAt: isParked ? (u.parkedAt ?? now) : undefined,
        };
      });
    } else {
      const newUser: User = {
        id: normalizedUserId,
        firstName: typeof firstName === 'string' && firstName.trim() ? firstName.trim() : 'Utilisateur',
        lastName: typeof lastName === 'string' && lastName.trim() ? lastName.trim() : '',
        benchId: effectiveBenchId ?? state.benches[0]?.id,
        isParked,
        parkedAt: isParked ? now : undefined,
      };
      updatedUsers = [...state.users, newUser];
    }

    const parkedUsersCount = updatedUsers.filter((u) => u.isParked).length;
    const newTotalSpaces = config.totalSpaces > 0 ? config.totalSpaces : state.totalSpaces;

    const savedData = await writeDB(normalizedCompanyId, {
      config,
      state: {
        ...state,
        users: updatedUsers,
        parkedUsersCount,
        availableSpaces: Math.max(0, newTotalSpaces - parkedUsersCount),
        totalSpaces: newTotalSpaces,
      },
    });

    return NextResponse.json(savedData, { status: 200 });
  } catch (error) {
    console.error('[POST /api/park] Erreur critique:', error);
    return NextResponse.json(
      { error: 'Erreur interne du serveur lors de l\'enregistrement de la place.' },
      { status: 500 }
    );
  }
}
