import { Settings, Car } from 'lucide-react';

interface HeaderProps {
  available: number;
  total: number;
  onOpenAdmin: () => void;
  companyName?: string;
  logoUrl?: string;
  primaryColor?: string;
}

export function Header({
  available,
  total,
  onOpenAdmin,
  companyName,
  logoUrl,
  primaryColor = '#10b981',
}: HeaderProps) {
  const isFull = available === 0;
  const displayName = companyName ?? 'Parking';

  return (
    <header className="sticky top-0 z-10 w-full glass-dark border-b border-border/40 backdrop-blur-md">
      <div className="container mx-auto px-4 h-16 flex items-center justify-between">
        {/* Logo + Nom */}
        <div className="flex items-center gap-2">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl}
              alt={displayName}
              className="h-8 w-8 rounded-lg object-contain"
              width={32}
              height={32}
            />
          ) : (
            <div
              className="p-2 rounded-xl"
              style={{ backgroundColor: `${primaryColor}20` }}
            >
              <Car className="w-6 h-6" style={{ color: primaryColor }} />
            </div>
          )}
          <h1 className="font-bold text-lg tracking-tight">{displayName}</h1>
        </div>

        {/* Compteur + Bouton admin */}
        <div className="flex items-center gap-4">
          <div className="flex flex-col items-end">
            <span className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">
              Disponibles
            </span>
            <div className="flex items-baseline gap-1">
              <span
                className="text-2xl font-black"
                style={{ color: isFull ? '#ef4444' : primaryColor }}
              >
                {available}
              </span>
              <span className="text-sm text-muted-foreground font-medium">/ {total}</span>
            </div>
          </div>

          <button
            onClick={onOpenAdmin}
            className="p-2 text-muted-foreground hover:text-foreground hover:bg-white/10 rounded-full transition-colors active:scale-95"
            title="Administration"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </div>
    </header>
  );
}
