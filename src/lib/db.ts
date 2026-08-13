import { AppState, CompanyConfig, CompanyData, User, Branch, Bench } from '@/types';

// ---------------------------------------------------------------------------
// Interfaces internes pour le parsing sécurisé depuis Redis (évite les "any")
// ---------------------------------------------------------------------------

interface RawUser {
  id?: string | number;
  userId?: string | number;
  firstName?: string;
  lastName?: string;
  benchId?: string;
  isParked?: boolean;
  parkedAt?: string;
  token?: string;
}

interface RawBranch {
  id?: string;
  name?: string;
  capacity?: number;
}

interface RawBench {
  id?: string;
  branchId?: string;
  name?: string;
  capacity?: number;
  token?: string;
  qrCodeToken?: string;
}

interface RawConfig {
  companyId?: string;
  companyName?: string;
  primaryColor?: string;
  logoUrl?: string;
  features?: {
    requireQrCode?: boolean;
    allowGuestUsers?: boolean;
  };
  totalSpaces?: number;
}

interface RawCompanyData {
  config?: RawConfig;
  state?: Partial<AppState> & {
    users?: RawUser[];
    branches?: RawBranch[];
    benches?: RawBench[];
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;

function buildDefaultConfig(companyId: string): CompanyConfig {
  return {
    companyId,
    companyName: companyId.charAt(0).toUpperCase() + companyId.slice(1).replace(/-/g, ' '),
    primaryColor: '#10b981',
    logoUrl: '',
    features: {
      requireQrCode: false,
      allowGuestUsers: true,
    },
    totalSpaces: 50,
  };
}

function buildDefaultState(): AppState {
  return {
    totalSpaces: 50,
    availableSpaces: 50,
    parkedUsersCount: 0,
    branches: [
      { id: 'branch-tech', name: 'Tech & Engineering', capacity: 30 },
      { id: 'branch-ops', name: 'Operations & Business', capacity: 20 },
    ],
    benches: [
      {
        id: 'bench-dev',
        name: 'Dev Team',
        branchId: 'branch-tech',
        capacity: 15,
        token: 'TOKEN_DEV_123',
        qrCodeToken: 'TOKEN_DEV_123',
      },
      {
        id: 'bench-data',
        name: 'Data & IA',
        branchId: 'branch-tech',
        capacity: 15,
        token: 'TOKEN_DATA_456',
        qrCodeToken: 'TOKEN_DATA_456',
      },
      {
        id: 'bench-sales',
        name: 'Sales & HR',
        branchId: 'branch-ops',
        capacity: 20,
        token: 'TOKEN_OPS_789',
        qrCodeToken: 'TOKEN_OPS_789',
      },
    ],
    users: [],
  };
}

function buildDefaultCompanyData(companyId: string): CompanyData {
  const config = buildDefaultConfig(companyId);
  const state = buildDefaultState();
  state.totalSpaces = config.totalSpaces;
  state.availableSpaces = config.totalSpaces;
  return { config, state };
}

// ---------------------------------------------------------------------------
// Parsing helpers (strict, sans any)
// ---------------------------------------------------------------------------

function parseUsers(raw: RawUser[] | undefined): User[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((u) => ({
    id: String(u.id ?? u.userId ?? `usr_${Math.random().toString(36).substring(2, 9)}`),
    firstName: String(u.firstName ?? 'Utilisateur'),
    lastName: String(u.lastName ?? 'Anonyme'),
    benchId: u.benchId ? String(u.benchId) : undefined,
    isParked: Boolean(u.isParked),
    parkedAt: u.parkedAt,
    token: u.token,
  }));
}

function parseBranches(raw: RawBranch[] | undefined, defaultBranches: Branch[]): Branch[] {
  if (!Array.isArray(raw) || raw.length === 0) return defaultBranches;
  return raw.map((b, index) => ({
    id: String(b.id ?? `branch-${index}`),
    name: String(b.name ?? 'Branche sans nom'),
    capacity: typeof b.capacity === 'number' && !isNaN(b.capacity) ? b.capacity : 0,
  }));
}

function parseBenches(raw: RawBench[] | undefined, defaultBenches: Bench[]): Bench[] {
  if (!Array.isArray(raw) || raw.length === 0) return defaultBenches;
  return raw.map((b, index) => {
    const tok = b.token ?? b.qrCodeToken ?? `tok_${b.id ?? index}_${Math.random().toString(36).substring(2, 7)}`;
    return {
      id: String(b.id ?? `bench-${index}`),
      branchId: String(b.branchId ?? 'branch-tech'),
      name: String(b.name ?? 'Bench sans nom'),
      capacity: typeof b.capacity === 'number' && !isNaN(b.capacity) ? b.capacity : 0,
      token: tok,
      qrCodeToken: b.qrCodeToken ?? tok,
    };
  });
}

function parseConfig(raw: RawConfig | undefined, companyId: string): CompanyConfig {
  const def = buildDefaultConfig(companyId);
  if (!raw) return def;
  return {
    companyId: String(raw.companyId ?? companyId),
    companyName: String(raw.companyName ?? def.companyName),
    primaryColor: String(raw.primaryColor ?? def.primaryColor),
    logoUrl: String(raw.logoUrl ?? def.logoUrl),
    features: {
      requireQrCode: Boolean(raw.features?.requireQrCode ?? def.features.requireQrCode),
      allowGuestUsers: Boolean(raw.features?.allowGuestUsers ?? def.features.allowGuestUsers),
    },
    totalSpaces: typeof raw.totalSpaces === 'number' && !isNaN(raw.totalSpaces)
      ? raw.totalSpaces
      : def.totalSpaces,
  };
}

// ---------------------------------------------------------------------------
// Core DB functions
// ---------------------------------------------------------------------------

/**
 * Lit l'état complet d'une entreprise depuis Redis.
 * Clé : `parking_state_${companyId}`
 * Si la clé n'existe pas, retourne un état par défaut pour ce companyId.
 */
export async function readDB(companyId: string): Promise<CompanyData> {
  if (!REDIS_URL || !REDIS_TOKEN) {
    console.warn('[DB] Variables Redis non configurées. Utilisation de l\'état par défaut.');
    return buildDefaultCompanyData(companyId);
  }

  const key = `parking_state_${companyId}`;

  try {
    const res = await fetch(`${REDIS_URL}/get/${key}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
      cache: 'no-store',
    });

    if (!res.ok) {
      throw new Error(`[DB] Erreur HTTP Redis GET: ${res.status}`);
    }

    const data = (await res.json()) as { result?: string | RawCompanyData | null };

    if (!data || data.result === null || data.result === undefined) {
      return buildDefaultCompanyData(companyId);
    }

    const parsed: RawCompanyData =
      typeof data.result === 'string'
        ? (JSON.parse(data.result) as RawCompanyData)
        : data.result;

    const defaultState = buildDefaultState();
    const config = parseConfig(parsed.config, companyId);
    const rawState = parsed.state ?? {};

    const users = parseUsers(rawState.users);
    const branches = parseBranches(rawState.branches as RawBranch[] | undefined, defaultState.branches);
    const benches = parseBenches(rawState.benches as RawBench[] | undefined, defaultState.benches);

    const parkedUsersCount = users.filter((u) => u.isParked).length;
    const totalSpaces =
      typeof rawState.totalSpaces === 'number' && !isNaN(rawState.totalSpaces)
        ? rawState.totalSpaces
        : config.totalSpaces;

    const state: AppState = {
      totalSpaces,
      availableSpaces: Math.max(0, totalSpaces - parkedUsersCount),
      parkedUsersCount,
      branches,
      benches,
      users,
    };

    return { config, state };
  } catch (error) {
    console.error('[DB] Erreur lors de la lecture DB :', error);
    return buildDefaultCompanyData(companyId);
  }
}

/**
 * Écrit l'état complet d'une entreprise dans Redis.
 * Clé : `parking_state_${companyId}`
 * Recalcule automatiquement availableSpaces avant la sauvegarde.
 */
export async function writeDB(companyId: string, data: CompanyData): Promise<CompanyData> {
  const parkedUsersCount = data.state.users.filter((u) => Boolean(u.isParked)).length;

  const normalizedState: AppState = {
    totalSpaces: Number(data.state.totalSpaces) || data.config.totalSpaces || 50,
    availableSpaces: Math.max(
      0,
      (Number(data.state.totalSpaces) || data.config.totalSpaces || 50) - parkedUsersCount
    ),
    parkedUsersCount,
    branches: Array.isArray(data.state.branches) ? data.state.branches : [],
    benches: Array.isArray(data.state.benches) ? data.state.benches : [],
    users: Array.isArray(data.state.users) ? data.state.users : [],
  };

  const normalizedData: CompanyData = {
    config: data.config,
    state: normalizedState,
  };

  if (!REDIS_URL || !REDIS_TOKEN) {
    console.error('[DB] Impossible d\'écrire : variables Redis manquantes.');
    return normalizedData;
  }

  const key = `parking_state_${companyId}`;

  try {
    const res = await fetch(`${REDIS_URL}/set/${key}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(normalizedData),
      cache: 'no-store',
    });

    if (!res.ok) {
      throw new Error(`[DB] Erreur HTTP Redis SET: ${res.status}`);
    }

    return normalizedData;
  } catch (error) {
    console.error('[DB] Erreur lors de l\'écriture DB :', error);
    return normalizedData;
  }
}
