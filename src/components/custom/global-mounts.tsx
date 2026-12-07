// @polsia:user-owned — the agent OWNS this file (edit freely).
// Writable home for root/global UI (Cmd+K palette, global keyboard listeners,
// app-wide overlays/dialogs), mounted once at the app root by layout.tsx.
// Put root mounts here, NOT in framework-owned layout.tsx. Returns null by default.

'use client';

import { AmbientDepth } from '@/components/custom/ambient-depth';
import { AppTabBar } from '@/components/custom/app-tab-bar';
import { ConnectionStatus } from '@/components/custom/connection-status';
import { MotionKitProvider } from '@/components/custom/motion-kit/motion-kit-provider';
import { FeaturedOfflineSyncMount } from '@/components/custom/music/featured-offline-sync-mount';
import { ServiceWorkerRegistration } from '@/components/custom/service-worker-registration';
import { Snowfall } from '@/components/custom/snowfall';
import { SolcoSupportChat } from '@/components/custom/solco-support-chat';
import { TelegramMiniApp } from '@/components/custom/telegram-mini-app';
import { VisitBeacon } from '@/components/custom/visit-beacon';
import { DeviceOwnerSync } from '@/lib/local-music/device-owner';

export function GlobalMounts() {
  return (
    <MotionKitProvider>
      <AmbientDepth />
      <SolcoSupportChat />
      <AppTabBar />
      {/* Avviso «offline» / «il server non risponde» e aggiornamento dei dati al ritorno. */}
      <ConnectionStatus />
      <Snowfall />
      <ServiceWorkerRegistration />
      <TelegramMiniApp />
      {/* Copie offline dei brani in evidenza: revoca in ogni pagina (carica il resto solo se ce ne sono). */}
      <FeaturedOfflineSyncMount />
      {/* Brani offline legati all'account: all'accesso di un altro account si cancellano. */}
      <DeviceOwnerSync />
      {/* Statistiche di visita della scheda Visitatori (admin): solo il percorso, senza cookie. */}
      <VisitBeacon />
    </MotionKitProvider>
  );
}
