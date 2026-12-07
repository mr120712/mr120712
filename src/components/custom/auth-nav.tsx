// @polsia:user-owned — seeded by polsia/modules/better-auth; restyle freely. Per un account Premium
// la stellina «Premium» sull'icona del profilo (stato dal player: GET /api/music/access); per un
// account non Premium, accanto all'icona, il pulsante «Abbonati» verso /piani.
'use client';

import { Crown, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { toast } from 'sonner';
import { useOptionalMusicPlayer } from '@/components/custom/music/music-player';
import { PremiumStarDot } from '@/components/custom/premium-badge';
import { Button } from '@/components/ui/button';
import { useSession } from '@/lib/auth-client';
import { SIGN_OUT_FAILED_MESSAGE, signOutAndStopMusic } from '@/lib/music/player-session';
import styles from './auth-nav.module.css';

export function AuthNav({ className }: { className?: string }) {
  const { data: session, isPending } = useSession();
  const pathname = usePathname();
  // Il player controlla già il Premium (e lo ricontrolla quando cambia l'account): nessuna richiesta
  // in più. Fuori dal player (componente reso da solo) niente stellina.
  const premiumState = useOptionalMusicPlayer()?.premium;
  const premium = premiumState === true;
  // «Abbonati» solo quando il player ha CONFERMATO che l'account non è Premium (null = ancora in
  // verifica: niente pulsante che compare e sparisce a un Premium) e non già sulla pagina dei piani.
  const showSubscribe =
    premiumState === false && pathname !== '/piani' && !pathname.startsWith('/piani/');

  // Render nothing until the session resolves — avoids a Sign-in→Profile flash.
  if (isPending) return null;

  if (!session?.user) {
    return (
      <nav className={className ?? 'flex items-center gap-2'} aria-label="Account">
        {pathname !== '/login' && (
          <Button asChild variant="ghost" size="sm">
            <Link className="authLogin" href="/login">
              Accedi
            </Link>
          </Button>
        )}
        {pathname !== '/signup' && (
          <Button asChild size="sm" className="hidden sm:inline-flex">
            <Link className="authSignup" href="/signup">
              Registrati
            </Link>
          </Button>
        )}
      </nav>
    );
  }

  return (
    <nav className={className ?? 'flex items-center gap-2'} aria-label="Account">
      {showSubscribe ? (
        <Link
          className={`authSubscribe ${styles.subscribe}`}
          href="/piani"
          aria-label="Abbonati a Premium"
          title="Abbonati a Premium"
        >
          <Crown aria-hidden="true" className={styles.icon} strokeWidth={2} />
          <span aria-hidden="true" className={styles.label}>
            Abbonati
          </span>
        </Link>
      ) : null}
      <Button
        asChild
        variant="ghost"
        size="icon"
        className="relative size-11 md:size-9"
        aria-label={premium ? 'Profilo, account Premium' : 'Profilo'}
        title={premium ? 'Profilo · Premium' : undefined}
      >
        <Link className="authProfile" href="/profile">
          <UserRound aria-hidden="true" />
          {premium ? <PremiumStarDot /> : null}
        </Link>
      </Button>
      {/* Sul telefono «Esci» è in fondo al menu (site-nav.tsx): qui solo da md in su. */}
      <Button
        className="authSignOut hidden md:inline-flex"
        variant="outline"
        size="sm"
        type="button"
        onClick={async () => {
          if (!(await signOutAndStopMusic('/'))) toast.error(SIGN_OUT_FAILED_MESSAGE);
        }}
      >
        Esci
      </Button>
    </nav>
  );
}
