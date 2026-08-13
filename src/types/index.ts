export interface User {
  id: string;
  firstName: string;
  lastName: string;
  benchId?: string;
  isParked: boolean;
  parkedAt?: string;
  token?: string;
}

// Alias de compatibilité (utilisé dans park/route.ts)
export type UserState = User;

export interface Branch {
  id: string;
  name: string;
  capacity: number;
}

export interface Bench {
  id: string;
  name: string;
  branchId: string;
  capacity: number;
  token?: string;
  qrCodeToken?: string;
}

export interface SpaceAvailability {
  occupied?: number;
  capacity?: number;
  free?: number;
  freePercentage?: number;
  status: 'green' | 'orange' | 'red' | 'unlimited';
  label: string;
  // Champs legacy conservés pour compatibilité avec les composants existants
  isFull?: boolean;
  available?: number;
  total?: number;
  availableSpaces?: number;
  totalSpaces?: number;
  parkedCount?: number;
}

export interface AppState {
  totalSpaces: number;
  availableSpaces: number;
  parkedUsersCount: number;
  branches: Branch[];
  benches: Bench[];
  users: User[];
}

export interface CompanyConfig {
  companyId: string;
  companyName: string;
  primaryColor: string;
  logoUrl: string;
  features: {
    requireQrCode: boolean;
    allowGuestUsers: boolean;
  };
  totalSpaces: number;
}

export interface CompanyData {
  config: CompanyConfig;
  state: AppState;
}
