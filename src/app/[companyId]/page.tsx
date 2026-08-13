'use client';

import { useState, useEffect, useCallback } from 'react';
import useSWR from 'swr';
import { CompanyData, CompanyConfig, AppState } from '@/types';
import { Header } from '@/components/Header';
import { ProfileSelector } from '@/components/ProfileSelector';
import { ParkingButton } from '@/components/ParkingButton';
import { QrScannerModal } from '@/components/QrScannerModal';
import { calculateBenchAvailability, calculateBranchAvailability } from '@/lib/parkingUtils';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CarFront,
  AlertTriangle,
  Settings,
  X,
  Save,
  Lock,
  AlertCircle,
  Users,
  Building2,
  Layers,
  ToggleLeft,
  ToggleRight,
  Loader2,
  UserMinus,
  SlidersHorizontal,
  QrCode,
  Printer,
  RefreshCw,
  Plus,
  Trash2,
} from 'lucide-react';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface PageParams {
  companyId: string;
}

// ---------------------------------------------------------------------------
// Fetcher SWR
// ---------------------------------------------------------------------------

const fetcher = (url: string): Promise<CompanyData & { success: boolean }> =>
  fetch(url).then((res) => res.json());

// ---------------------------------------------------------------------------
// Composant principal
// ---------------------------------------------------------------------------

export default function CompanyDashboard({
  params,
}: {
  // Next.js 14: params est toujours un objet synchrone
  // Next.js 15: params peut être une Promise — on gère les deux via un type union
  params: PageParams;
}) {
  const companyId = params.companyId;

  // ---- State utilisateur ----
  const [isClient, setIsClient] = useState(false);
  const [userId, setUserId] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [benchId, setBenchId] = useState('');

  // ---- State UI ----
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [actionError, setActionError] = useState('');

  // ---- SWR ----
  const { data: companyData, mutate } = useSWR<CompanyData & { success: boolean }>(
    companyId ? `/api/state?companyId=${encodeURIComponent(companyId)}` : null,
    fetcher,
    { refreshInterval: 5000, revalidateOnFocus: true }
  );

  const config: CompanyConfig | undefined = companyData?.config;
  const state: AppState | undefined = companyData?.state;

  // ---- Hydratation client ----
  useEffect(() => {
    setIsClient(true);
    const storageKey = `parking_${companyId}`;
    const stored = localStorage.getItem(storageKey);
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as {
          userId?: string;
          firstName?: string;
          lastName?: string;
          benchId?: string;
        };
        if (parsed.userId && parsed.firstName && parsed.lastName && parsed.benchId) {
          setUserId(parsed.userId);
          setFirstName(parsed.firstName);
          setLastName(parsed.lastName);
          setBenchId(parsed.benchId);
          return;
        }
      } catch {
        // reset si JSON corrompu
      }
    }
    const newId = `user_${Math.random().toString(36).substring(2, 9)}`;
    setUserId(newId);
    localStorage.setItem(
      `parking_${companyId}`,
      JSON.stringify({ userId: newId, firstName: '', lastName: '', benchId: '' })
    );
  }, [companyId]);

  const handleSelectProfile = useCallback(
    (fName: string, lName: string, bench: string) => {
      setFirstName(fName);
      setLastName(lName);
      setBenchId(bench);
      localStorage.setItem(
        `parking_${companyId}`,
        JSON.stringify({ userId, firstName: fName, lastName: lName, benchId: bench })
      );
    },
    [companyId, userId]
  );

  // ---- Disponibilités ----
  const currentUserState = (state?.users ?? []).find((u) => u.id === userId);
  const isParked = currentUserState?.isParked ?? false;

  const currentUserBench = (state?.benches ?? []).find((b) => b.id === benchId);
  const currentUserBranch = (state?.branches ?? []).find(
    (br) => br.id === currentUserBench?.branchId
  );

  const benchAvailability = calculateBenchAvailability(currentUserBench, state?.users ?? []);
  const branchAvailability = calculateBranchAvailability(
    currentUserBranch,
    state?.benches ?? [],
    state?.users ?? []
  );

  const safeTotalSpaces = config?.totalSpaces ?? state?.totalSpaces ?? 0;
  const parkedCount = (state?.users ?? []).filter((u) => u.isParked).length;
  const safeAvailableSpaces = Math.max(0, safeTotalSpaces - parkedCount);

  const isBenchFull = benchAvailability?.status === 'red';
  const isBranchFull = branchAvailability?.status === 'red';
  const isGlobalFull = safeTotalSpaces > 0 ? safeAvailableSpaces <= 0 : false;
  const needsProfile = !firstName || !lastName || !benchId;
  const isBlockedFromParking = !isParked && (isGlobalFull || isBenchFull || isBranchFull);
  const isButtonDisabled = isBlockedFromParking || needsProfile;

  let statusMessage = 'Une place vous attend !';
  if (isParked) {
    statusMessage = 'Votre place est actuellement réservée.';
  } else if (isBlockedFromParking) {
    if (isGlobalFull) statusMessage = 'Le parking est globalement complet pour le moment.';
    else if (isBenchFull)
      statusMessage = `Complet ! Plus de places pour le bench ${currentUserBench?.name}.`;
    else if (isBranchFull)
      statusMessage = `Complet ! Plus de places pour la branche ${currentUserBranch?.name}.`;
  }

  // ---- Action parking ----
  const executeParkingAction = useCallback(
    async (targetParkedState: boolean, token?: string) => {
      if (!state || !config) return;
      setIsActionLoading(true);
      setActionError('');

      // Optimistic update
      mutate(
        (current) => {
          if (!current) return current;
          return {
            ...current,
            state: {
              ...current.state,
              availableSpaces: Math.max(
                0,
                current.state.availableSpaces + (targetParkedState ? -1 : 1)
              ),
              users: current.state.users.map((u) =>
                u.id === userId ? { ...u, isParked: targetParkedState } : u
              ),
            },
          };
        },
        false
      );

      try {
        const response = await fetch('/api/park', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            companyId,
            userId,
            firstName,
            lastName,
            benchId,
            isParked: targetParkedState,
            token: token ?? '',
          }),
        });

        if (!response.ok) {
          const errorData = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(errorData.error ?? `Erreur serveur (${response.status})`);
        }

        await mutate();
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Une erreur est survenue.';
        setActionError(msg);
        await mutate();
      } finally {
        setIsActionLoading(false);
      }
    },
    [state, config, companyId, userId, firstName, lastName, benchId, mutate]
  );

  const handleParkingButtonClick = useCallback(() => {
    setActionError('');
    if (isParked) {
      void executeParkingAction(false);
    } else if (config?.features.requireQrCode) {
      setIsScannerOpen(true);
    } else {
      void executeParkingAction(true);
    }
  }, [isParked, config, executeParkingAction]);

  const handleScanSuccess = useCallback(
    (token: string) => {
      setIsScannerOpen(false);
      void executeParkingAction(true, token);
    },
    [executeParkingAction]
  );

  // ---- primaryColor dynamique ----
  const primaryColor = config?.primaryColor ?? '#10b981';

  // ---- Loading state ----
  if (!isClient || !companyData) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-screen">
        <div className="flex flex-col items-center gap-4" style={{ color: '#10b981' }}>
          <CarFront className="w-12 h-12 animate-pulse" />
          <p className="font-medium text-lg">Chargement...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Injection de la couleur primaire dynamique via CSS variable */}
      <style>{`:root { --primary: ${primaryColor}; --color-primary: ${primaryColor}; }`}</style>

      {/* Sélection de profil si pas encore fait */}
      {needsProfile && state && (
        <ProfileSelector state={state} onSelectProfile={handleSelectProfile} />
      )}

      {/* Header adapté multi-tenant */}
      <Header
        available={safeAvailableSpaces}
        total={safeTotalSpaces}
        onOpenAdmin={() => setIsAdminOpen(true)}
        companyName={config?.companyName}
        logoUrl={config?.logoUrl}
        primaryColor={primaryColor}
      />

      {/* Modale Super Admin */}
      {isAdminOpen && (
        <SuperAdminModal
          companyId={companyId}
          config={config}
          state={state}
          onClose={() => setIsAdminOpen(false)}
          onUpdate={() => void mutate()}
        />
      )}

      {/* Scanner QR */}
      {state && (
        <QrScannerModal
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          onScanSuccess={handleScanSuccess}
          benchName={currentUserBench?.name}
        />
      )}

      {/* Contenu principal */}
      <main className="flex-1 flex flex-col items-center justify-center p-6 relative overflow-hidden">
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] rounded-full blur-[100px] -z-10 pointer-events-none opacity-5"
          style={{ backgroundColor: primaryColor }}
        />

        <AnimatePresence mode="wait">
          {!needsProfile && state && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col items-center w-full max-w-md"
            >
              <div className="mb-8 text-center">
                <h2 className="text-2xl font-light mb-1">
                  Bonjour, <span className="font-bold">{firstName}</span>
                </h2>
                <p
                  className={`text-sm ${
                    isBlockedFromParking && !isParked
                      ? 'text-red-500 font-medium'
                      : 'text-muted-foreground'
                  }`}
                >
                  {statusMessage}
                </p>
              </div>

              {actionError && (
                <div className="mb-6 w-full p-3.5 bg-red-500/10 border border-red-500/30 rounded-xl flex items-center gap-2.5 text-red-400 text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span className="font-medium">{actionError}</span>
                </div>
              )}

              <ParkingButton
                isParked={isParked}
                isLoading={isActionLoading}
                onClick={handleParkingButtonClick}
                disabled={isButtonDisabled}
                user={
                  currentUserState ?? {
                    id: userId,
                    firstName,
                    lastName,
                    benchId,
                    isParked: false,
                  }
                }
                branches={state.branches}
                benches={state.benches}
                users={state.users}
                branchAvailability={branchAvailability}
                benchAvailability={benchAvailability}
              />

              <div className="mt-12 flex items-center gap-2 px-4 py-2 rounded-full glass">
                <div
                  className={`w-2.5 h-2.5 rounded-full animate-pulse`}
                  style={{
                    backgroundColor: isParked
                      ? '#ef4444'
                      : isBlockedFromParking
                      ? '#a1a1aa'
                      : primaryColor,
                  }}
                />
                <span className="text-sm font-medium">
                  {isParked ? 'Occupé' : isBlockedFromParking ? 'Complet' : 'Libre'}
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </>
  );
}

// ===========================================================================
// Composant Super Admin Modal (inline, intégré dans la page)
// ===========================================================================

interface SuperAdminModalProps {
  companyId: string;
  config: CompanyConfig | undefined;
  state: AppState | undefined;
  onClose: () => void;
  onUpdate: () => void;
}

function SuperAdminModal({
  companyId,
  config,
  state,
  onClose,
  onUpdate,
}: SuperAdminModalProps) {
  const [step, setStep] = useState<'auth' | 'panel'>('auth');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [isAuthLoading, setIsAuthLoading] = useState(false);

  // Formulaire config
  const [companyName, setCompanyName] = useState(config?.companyName ?? '');
  const [primaryColor, setPrimaryColor] = useState(config?.primaryColor ?? '#10b981');
  const [logoUrl, setLogoUrl] = useState(config?.logoUrl ?? '');
  const [totalSpaces, setTotalSpaces] = useState(config?.totalSpaces ?? 50);
  const [requireQrCode, setRequireQrCode] = useState(
    config?.features.requireQrCode ?? false
  );
  const [allowGuestUsers, setAllowGuestUsers] = useState(
    config?.features.allowGuestUsers ?? true
  );

  // Branches / Benches édition
  const [branches, setBranches] = useState(
    state?.branches ? JSON.parse(JSON.stringify(state.branches)) as typeof state.branches : []
  );
  const [benches, setBenches] = useState(
    state?.benches ? JSON.parse(JSON.stringify(state.benches)) as typeof state.benches : []
  );
  const [selectedBranchId, setSelectedBranchId] = useState(state?.branches?.[0]?.id ?? '');
  const [qrModalBench, setQrModalBench] = useState<(typeof benches)[0] | null>(null);

  const [activeTab, setActiveTab] = useState<'config' | 'users'>('config');
  const [saveError, setSaveError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isUnparkingId, setIsUnparkingId] = useState<string | null>(null);

  // Auth
  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;
    setIsAuthLoading(true);
    setAuthError('');
    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json()) as { success: boolean; error?: string };
      if (!res.ok || !data.success) {
        throw new Error(data.error ?? 'Mot de passe incorrect.');
      }
      setStep('panel');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Erreur inconnue.');
      setPassword('');
    } finally {
      setIsAuthLoading(false);
    }
  };

  // Sauvegarde config
  const handleSave = async () => {
    setIsSaving(true);
    setSaveError('');
    try {
      const res = await fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId,
          config: {
            companyName,
            primaryColor,
            logoUrl,
            totalSpaces: Number(totalSpaces),
            features: { requireQrCode, allowGuestUsers },
          },
          state: {
            totalSpaces: Number(totalSpaces),
            branches,
            benches,
          },
        }),
      });
      const data = (await res.json()) as { success: boolean; error?: string };
      if (!res.ok || !data.success) throw new Error(data.error ?? 'Erreur de sauvegarde.');
      onUpdate();
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Erreur inconnue.');
    } finally {
      setIsSaving(false);
    }
  };

  // Force déparquer un utilisateur
  const handleForceUnpark = async (user: NonNullable<AppState['users'][0]>) => {
    const targetId = user.id;
    setIsUnparkingId(targetId);
    setSaveError('');
    try {
      const res = await fetch('/api/park', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId,
          userId: targetId,
          firstName: user.firstName,
          lastName: user.lastName,
          benchId: user.benchId ?? '',
          isParked: false,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error ?? `Erreur (${res.status})`);
      }
      onUpdate();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Erreur lors de la libération.');
    } finally {
      setIsUnparkingId(null);
    }
  };

  // Branches CRUD
  const addBranch = () => {
    const newId = `b_${Date.now()}`;
    setBranches([...branches, { id: newId, name: 'Nouvelle Branche', capacity: 20 }]);
    setSelectedBranchId(newId);
  };
  const updateBranch = (id: string, name: string) =>
    setBranches(branches.map((b) => (b.id === id ? { ...b, name } : b)));
  const updateBranchCapacity = (id: string, cap: string) =>
    setBranches(
      branches.map((b) => (b.id === id ? { ...b, capacity: cap ? Number(cap) : 0 } : b))
    );
  const removeBranch = (id: string) => {
    setBranches(branches.filter((b) => b.id !== id));
    setBenches(benches.filter((b) => b.branchId !== id));
    if (selectedBranchId === id) setSelectedBranchId('');
  };

  // Benches CRUD
  const addBench = () => {
    if (!selectedBranchId) return;
    const newId = `bench_${Date.now()}`;
    const newToken = `tok_${Math.random().toString(36).substring(2, 9)}`;
    setBenches([
      ...benches,
      { id: newId, branchId: selectedBranchId, name: 'Nouveau Bench', capacity: 5, qrCodeToken: newToken },
    ]);
  };
  const updateBench = (id: string, name: string) =>
    setBenches(benches.map((b) => (b.id === id ? { ...b, name } : b)));
  const updateBenchCapacity = (id: string, cap: string) =>
    setBenches(
      benches.map((b) => (b.id === id ? { ...b, capacity: cap ? Number(cap) : 0 } : b))
    );
  const removeBench = (id: string) => setBenches(benches.filter((b) => b.id !== id));
  const regenerateBenchToken = (benchId: string) => {
    const newToken = `tok_${Math.random().toString(36).substring(2, 9)}`;
    setBenches((prev) =>
      prev.map((b) => (b.id === benchId ? { ...b, qrCodeToken: newToken } : b))
    );
    if (qrModalBench?.id === benchId) {
      setQrModalBench({ ...qrModalBench, qrCodeToken: newToken });
    }
  };

  const currentBenches = benches.filter((b) => b.branchId === selectedBranchId);
  const parkedUsers = (state?.users ?? []).filter((u) => u.isParked);

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-background/80 backdrop-blur-md overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="bg-card border border-border w-full max-w-3xl rounded-3xl shadow-2xl relative my-8 flex flex-col max-h-[90vh]"
        >
          {/* Header modal */}
          <div className="flex items-center justify-between p-6 border-b border-border bg-muted/30 shrink-0">
            <h2 className="text-xl font-bold flex items-center gap-2">
              <Settings className="w-5 h-5 text-primary" />
              {step === 'auth' ? 'Super Admin' : `Administration — ${config?.companyName ?? companyId}`}
            </h2>
            <button
              onClick={onClose}
              className="p-2 bg-background hover:bg-muted rounded-full transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-6 overflow-y-auto flex-1">
            {/* ---- Étape Auth ---- */}
            {step === 'auth' && (
              <form onSubmit={(e) => void handleAuth(e)} className="space-y-4 max-w-sm mx-auto mt-8 mb-12">
                <div className="flex flex-col items-center mb-6 text-center">
                  <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center mb-4">
                    <Lock className="w-8 h-8 text-muted-foreground" />
                  </div>
                  <p className="text-muted-foreground text-sm">
                    Saisissez le mot de passe Super Admin pour accéder aux paramètres de{' '}
                    <strong>{config?.companyName ?? companyId}</strong>.
                  </p>
                </div>

                {authError && (
                  <div className="p-3 bg-red-500/10 text-red-400 text-sm rounded-lg flex items-center gap-2">
                    <AlertCircle className="w-4 h-4" /> {authError}
                  </div>
                )}

                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mot de passe..."
                  className="w-full bg-background border border-border rounded-xl px-4 py-3 text-center tracking-[0.5em] font-mono text-xl focus:border-primary outline-none transition-all"
                  autoFocus
                  disabled={isAuthLoading}
                />

                <button
                  type="submit"
                  disabled={!password.trim() || isAuthLoading}
                  className="w-full py-3 rounded-xl bg-primary text-primary-foreground font-bold hover:bg-primary/90 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
                >
                  {isAuthLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Vérification...
                    </>
                  ) : (
                    'Déverrouiller'
                  )}
                </button>
              </form>
            )}

            {/* ---- Panneau Admin ---- */}
            {step === 'panel' && (
              <div className="space-y-6">
                {/* Tabs */}
                <div className="flex bg-muted p-1 rounded-xl w-full max-w-md mx-auto mb-6">
                  <button
                    onClick={() => { setActiveTab('config'); setSaveError(''); }}
                    className={`flex-1 py-2 text-sm font-medium rounded-lg flex items-center justify-center gap-2 transition-all ${
                      activeTab === 'config'
                        ? 'bg-background shadow text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <SlidersHorizontal className="w-4 h-4" /> Configuration
                  </button>
                  <button
                    onClick={() => { setActiveTab('users'); setSaveError(''); }}
                    className={`flex-1 py-2 text-sm font-medium rounded-lg flex items-center justify-center gap-2 transition-all ${
                      activeTab === 'users'
                        ? 'bg-background shadow text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Users className="w-4 h-4" /> Garés ({parkedUsers.length})
                  </button>
                </div>

                {saveError && (
                  <div className="p-3 bg-red-500/10 text-red-400 text-sm rounded-lg flex items-center gap-2">
                    <AlertCircle className="w-4 h-4" /> {saveError}
                  </div>
                )}

                {/* ---- Tab Utilisateurs ---- */}
                {activeTab === 'users' && (
                  <div className="space-y-4">
                    <h3 className="font-semibold text-lg border-b border-border pb-2">
                      Suivi des places en temps réel
                    </h3>
                    {parkedUsers.length === 0 ? (
                      <div className="text-center p-8 bg-muted/20 border border-border rounded-xl">
                        <Users className="w-12 h-12 text-muted-foreground mx-auto mb-3 opacity-50" />
                        <p className="text-muted-foreground text-sm">Le parking est actuellement vide.</p>
                      </div>
                    ) : (
                      <div className="bg-muted/20 border border-border rounded-xl overflow-hidden">
                        <table className="w-full text-left text-sm">
                          <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                            <tr>
                              <th className="px-4 py-3 font-medium">Utilisateur</th>
                              <th className="px-4 py-3 font-medium">Emplacement</th>
                              <th className="px-4 py-3 font-medium">Arrivée</th>
                              <th className="px-4 py-3 font-medium text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {parkedUsers.map((user) => {
                              const bBench = (state?.benches ?? []).find((b) => b.id === user.benchId);
                              const bBranch = (state?.branches ?? []).find(
                                (br) => br.id === bBench?.branchId
                              );
                              return (
                                <tr key={user.id} className="hover:bg-muted/30 transition-colors">
                                  <td className="px-4 py-3 font-medium">
                                    {user.firstName} {user.lastName}
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="text-xs text-muted-foreground">{bBranch?.name ?? 'Inconnu'}</div>
                                    <div>{bBench?.name ?? 'Inconnu'}</div>
                                  </td>
                                  <td className="px-4 py-3 text-muted-foreground">
                                    {user.parkedAt
                                      ? new Date(user.parkedAt).toLocaleTimeString('fr-FR', {
                                          hour: '2-digit',
                                          minute: '2-digit',
                                        })
                                      : 'N/A'}
                                  </td>
                                  <td className="px-4 py-3 text-right">
                                    <button
                                      onClick={() => void handleForceUnpark(user)}
                                      disabled={isUnparkingId === user.id}
                                      className="text-xs bg-red-500/10 text-red-400 hover:bg-red-500 hover:text-white px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1 ml-auto disabled:opacity-50"
                                    >
                                      {isUnparkingId === user.id ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <UserMinus className="w-3 h-3" />
                                      )}
                                      Libérer
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* ---- Tab Configuration ---- */}
                {activeTab === 'config' && (
                  <>
                    {/* Section Identité */}
                    <section className="space-y-4">
                      <h3 className="font-semibold text-lg border-b border-border pb-2">
                        Identité de l'entreprise
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label className="text-sm font-medium">Nom de l'entreprise</label>
                          <input
                            type="text"
                            value={companyName}
                            onChange={(e) => setCompanyName(e.target.value)}
                            className="w-full bg-background border border-border rounded-xl px-4 py-3 outline-none focus:border-primary text-foreground"
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-medium">URL du logo</label>
                          <input
                            type="url"
                            value={logoUrl}
                            onChange={(e) => setLogoUrl(e.target.value)}
                            placeholder="https://..."
                            className="w-full bg-background border border-border rounded-xl px-4 py-3 outline-none focus:border-primary text-foreground"
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-medium">Couleur principale</label>
                          <div className="flex items-center gap-3">
                            <input
                              type="color"
                              value={primaryColor}
                              onChange={(e) => setPrimaryColor(e.target.value)}
                              className="w-12 h-12 rounded-xl border border-border cursor-pointer bg-background p-1"
                            />
                            <input
                              type="text"
                              value={primaryColor}
                              onChange={(e) => setPrimaryColor(e.target.value)}
                              className="flex-1 bg-background border border-border rounded-xl px-4 py-3 outline-none focus:border-primary font-mono text-foreground"
                            />
                          </div>
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-medium">Places totales (global)</label>
                          <input
                            type="number"
                            min="0"
                            value={totalSpaces}
                            onChange={(e) =>
                              setTotalSpaces(e.target.value === '' ? 0 : Number(e.target.value))
                            }
                            className="w-full bg-background border border-border rounded-xl px-4 py-3 outline-none focus:border-primary text-foreground"
                          />
                        </div>
                      </div>
                    </section>

                    {/* Section Features */}
                    <section className="space-y-4">
                      <h3 className="font-semibold text-lg border-b border-border pb-2">
                        Fonctionnalités
                      </h3>
                      <div className="space-y-3">
                        <ToggleRow
                          label="Exiger un QR Code pour se garer"
                          description="Les utilisateurs devront scanner le QR Code de leur bench pour valider leur stationnement."
                          enabled={requireQrCode}
                          onToggle={() => setRequireQrCode((v) => !v)}
                        />
                        <ToggleRow
                          label="Autoriser les utilisateurs invités"
                          description="Permet à des utilisateurs sans profil complet d'utiliser l'application."
                          enabled={allowGuestUsers}
                          onToggle={() => setAllowGuestUsers((v) => !v)}
                        />
                      </div>
                    </section>

                    {/* Section Structure Branches/Benches */}
                    <section className="space-y-4">
                      <h3 className="font-semibold text-lg border-b border-border pb-2">
                        Structure — Branches & Benches
                      </h3>
                      <div className="flex flex-col md:flex-row gap-6">
                        {/* Branches */}
                        <div className="flex-1 space-y-3">
                          <div className="flex items-center justify-between">
                            <label className="text-sm font-medium text-muted-foreground flex items-center gap-1">
                              <Building2 className="w-4 h-4" /> Branches
                            </label>
                            <button
                              onClick={addBranch}
                              className="text-primary hover:text-primary/80 flex items-center gap-1 text-xs font-medium"
                            >
                              <Plus className="w-3 h-3" /> Ajouter
                            </button>
                          </div>
                          <div className="bg-muted/20 border border-border rounded-xl p-2 space-y-2 max-h-[300px] overflow-y-auto">
                            {branches.map((branch) => (
                              <div
                                key={branch.id}
                                onClick={() => setSelectedBranchId(branch.id)}
                                className={`flex flex-col gap-2 p-3 rounded-lg cursor-pointer transition-colors border-l-2 ${
                                  selectedBranchId === branch.id
                                    ? 'bg-primary/5 border-primary'
                                    : 'hover:bg-muted border-transparent'
                                }`}
                              >
                                <div className="flex items-center justify-between">
                                  <input
                                    type="text"
                                    value={branch.name}
                                    onChange={(e) => updateBranch(branch.id, e.target.value)}
                                    onClick={(e) => e.stopPropagation()}
                                    className="bg-transparent border-none outline-none font-medium text-sm w-3/4"
                                  />
                                  <button
                                    onClick={(e) => { e.stopPropagation(); removeBranch(branch.id); }}
                                    className="text-muted-foreground hover:text-red-400 p-1"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                                <div className="flex items-center gap-2 text-xs">
                                  <span className="text-muted-foreground whitespace-nowrap">Cap. max :</span>
                                  <input
                                    type="number"
                                    value={branch.capacity !== undefined ? branch.capacity : ''}
                                    onChange={(e) => updateBranchCapacity(branch.id, e.target.value)}
                                    onClick={(e) => e.stopPropagation()}
                                    placeholder="Illimitée"
                                    className="bg-background border border-border rounded px-2 py-1 outline-none w-20 text-xs"
                                  />
                                </div>
                              </div>
                            ))}
                            {branches.length === 0 && (
                              <p className="text-xs text-muted-foreground text-center p-4">
                                Aucune branche.
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Benches */}
                        <div className="flex-1 space-y-3">
                          <div className="flex items-center justify-between">
                            <label className="text-sm font-medium text-muted-foreground flex items-center gap-1">
                              <Layers className="w-4 h-4" /> Benches{' '}
                              {selectedBranchId &&
                                `(${branches.find((b) => b.id === selectedBranchId)?.name ?? ''})`}
                            </label>
                            {selectedBranchId && (
                              <button
                                onClick={addBench}
                                className="text-primary hover:text-primary/80 flex items-center gap-1 text-xs font-medium"
                              >
                                <Plus className="w-3 h-3" /> Ajouter
                              </button>
                            )}
                          </div>
                          <div className="bg-muted/20 border border-border rounded-xl p-2 space-y-2 max-h-[300px] overflow-y-auto">
                            {!selectedBranchId ? (
                              <p className="text-xs text-muted-foreground text-center p-4">
                                Sélectionnez une branche.
                              </p>
                            ) : currentBenches.length === 0 ? (
                              <p className="text-xs text-muted-foreground text-center p-4">
                                Aucun bench.
                              </p>
                            ) : (
                              currentBenches.map((bench) => (
                                <div
                                  key={bench.id}
                                  className="flex flex-col gap-2 p-3 rounded-lg bg-background border border-border"
                                >
                                  <div className="flex items-center justify-between">
                                    <input
                                      type="text"
                                      value={bench.name}
                                      onChange={(e) => updateBench(bench.id, e.target.value)}
                                      className="bg-transparent border-none outline-none font-medium text-sm w-3/4"
                                    />
                                    <div className="flex items-center gap-1">
                                      <button
                                        onClick={() => setQrModalBench(bench)}
                                        title="Voir QR Code"
                                        className="text-primary hover:bg-primary/10 p-1 rounded"
                                      >
                                        <QrCode className="w-4 h-4" />
                                      </button>
                                      <button
                                        onClick={() => removeBench(bench.id)}
                                        className="text-muted-foreground hover:text-red-400 p-1"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 text-xs">
                                    <span className="text-muted-foreground whitespace-nowrap">
                                      Cap. max :
                                    </span>
                                    <input
                                      type="number"
                                      value={bench.capacity !== undefined ? bench.capacity : ''}
                                      onChange={(e) => updateBenchCapacity(bench.id, e.target.value)}
                                      placeholder="Illimitée"
                                      className="bg-muted border border-border rounded px-2 py-1 outline-none w-20 text-xs"
                                    />
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* Sauvegarde */}
                    <div className="pt-4 border-t border-border mt-4 flex justify-end">
                      <button
                        onClick={() => void handleSave()}
                        disabled={isSaving}
                        className="flex items-center justify-center gap-2 px-8 py-3 rounded-xl bg-primary text-primary-foreground font-bold hover:bg-primary/90 transition-all disabled:opacity-50"
                      >
                        {isSaving ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" /> Enregistrement...
                          </>
                        ) : (
                          <>
                            Sauvegarder <Save className="w-4 h-4" />
                          </>
                        )}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </motion.div>

        {/* ---- Modale QR Code Bench ---- */}
        {qrModalBench && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="bg-card border border-border rounded-3xl p-6 max-w-sm w-full flex flex-col items-center gap-4 shadow-2xl relative"
            >
              <button
                onClick={() => setQrModalBench(null)}
                className="absolute top-4 right-4 p-2 text-muted-foreground hover:text-foreground rounded-full hover:bg-muted"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="text-center">
                <h3 className="font-bold text-lg">{qrModalBench.name}</h3>
                <p className="text-xs text-muted-foreground">QR Code d'authentification physique</p>
              </div>

              <div className="bg-white p-4 rounded-2xl shadow-md flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(
                    JSON.stringify({
                      benchId: qrModalBench.id,
                      token: qrModalBench.qrCodeToken ?? qrModalBench.id,
                    })
                  )}`}
                  alt={`QR Code ${qrModalBench.name}`}
                  className="w-48 h-48 object-contain"
                  width={192}
                  height={192}
                />
              </div>

              <div className="w-full bg-muted/40 p-2.5 rounded-xl text-[10px] font-mono text-center text-muted-foreground break-all">
                Payload :{' '}
                {JSON.stringify({
                  benchId: qrModalBench.id,
                  token: qrModalBench.qrCodeToken ?? qrModalBench.id,
                })}
              </div>

              <div className="flex w-full gap-2">
                <button
                  onClick={() => regenerateBenchToken(qrModalBench.id)}
                  className="px-3 py-2 bg-muted text-muted-foreground hover:text-foreground hover:bg-muted/80 rounded-xl text-xs font-medium flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Régénérer
                </button>
                <button
                  onClick={() => window.print()}
                  className="flex-1 py-2 bg-primary text-primary-foreground font-bold rounded-xl text-xs flex items-center justify-center gap-2 hover:bg-primary/90"
                >
                  <Printer className="w-4 h-4" /> Imprimer
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </div>
    </AnimatePresence>
  );
}

// ---------------------------------------------------------------------------
// Composant Toggle Row
// ---------------------------------------------------------------------------

interface ToggleRowProps {
  label: string;
  description: string;
  enabled: boolean;
  onToggle: () => void;
}

function ToggleRow({ label, description, enabled, onToggle }: ToggleRowProps) {
  return (
    <div className="flex items-center justify-between p-4 rounded-xl border border-border bg-muted/10 gap-4">
      <div className="flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
      </div>
      <button
        onClick={onToggle}
        className={`shrink-0 transition-colors ${enabled ? 'text-primary' : 'text-muted-foreground'}`}
        title={enabled ? 'Désactiver' : 'Activer'}
      >
        {enabled ? (
          <ToggleRight className="w-8 h-8" />
        ) : (
          <ToggleLeft className="w-8 h-8" />
        )}
      </button>
    </div>
  );
}
