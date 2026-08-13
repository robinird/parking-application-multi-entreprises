import { redirect } from 'next/navigation';

/**
 * Page racine : redirige vers le dashboard de l'entreprise par défaut.
 * En production, ce comportement peut être remplacé par une landing page
 * ou un sélecteur d'entreprise.
 *
 * La valeur par défaut est lue depuis DEFAULT_COMPANY_ID (env optionnel)
 * ou tombe sur "demo" si non définie.
 */
export default function RootPage() {
  const defaultCompanyId =
    process.env.NEXT_PUBLIC_DEFAULT_COMPANY_ID ?? 'demo';

  redirect(`/${defaultCompanyId}`);
}
