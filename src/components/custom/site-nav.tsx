// @polsia:user-owned — global navigation rendered from src/lib/nav.ts.

'use client';

import { ChevronDown, Disc3, LogOut, Menu } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as React from 'react';
import { toast } from 'sonner';
import { AuthNav } from '@/components/custom/auth-nav';
import { SnowToggle } from '@/components/custom/snowfall';
import { TelegramButton } from '@/components/custom/telegram-button';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useSession } from '@/lib/auth-client';
import { siteName } from '@/lib/brand';
import { SIGN_OUT_FAILED_MESSAGE, signOutAndStopMusic } from '@/lib/music/player-session';
import { hidesTabBar, type NavGroup, type NavItem, navItems, tabItems } from '@/lib/nav';
import { cn } from '@/lib/utils';

// The installed auth module owns the reactive account actions and session seam.
function useIsAuthenticated(): boolean {
  const { data } = useSession();
  return Boolean(data?.user);
}

function visibleItems(group: NavGroup, isAuthenticated: boolean): NavItem[] {
  return navItems
    .filter((item) => item.group === group && (!item.requiresAuth || isAuthenticated))
    .sort(
      (a, b) =>
        (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) ||
        a.label.localeCompare(b.label),
    );
}

// Inline top-bar slots (a slot = one link OR one `menu` dropdown), capped so the
// bar can't grow wide. Kept here (not a sibling module) so a template upgrade
// re-stamps the whole nav as one user-owned file rather than seeding an orphan.
const MAX_PRIMARY_SLOTS = 5;

type NavSlot =
  | { readonly type: 'link'; readonly item: NavItem }
  | { readonly type: 'menu'; readonly label: string; readonly items: readonly NavItem[] };

const itemOrder = (i: NavItem) => i.order ?? Number.MAX_SAFE_INTEGER;
const slotOrder = (s: NavSlot) =>
  s.type === 'link' ? itemOrder(s.item) : Math.min(...s.items.map(itemOrder));
const slotLabel = (s: NavSlot) => (s.type === 'link' ? s.item.label : s.label);

// Items sharing a `menu` collapse into one dropdown (at their earliest position);
// the rest stay links. Sorts by `order` then label.
function buildPrimarySlots(items: readonly NavItem[]): NavSlot[] {
  const links: NavSlot[] = [];
  const menus = new Map<string, NavItem[]>();
  for (const item of items) {
    if (item.menu) {
      const bucket = menus.get(item.menu);
      if (bucket) bucket.push(item);
      else menus.set(item.menu, [item]);
    } else {
      links.push({ type: 'link', item });
    }
  }
  const menuSlots: NavSlot[] = [...menus].map(([label, its]) => ({
    type: 'menu',
    label,
    items: [...its].sort((a, b) => itemOrder(a) - itemOrder(b) || a.label.localeCompare(b.label)),
  }));
  return [...links, ...menuSlots].sort(
    (a, b) => slotOrder(a) - slotOrder(b) || slotLabel(a).localeCompare(slotLabel(b)),
  );
}

// At most MAX_PRIMARY_SLOTS triggers render; the rest collapse into "More".
function splitPrimarySlots(slots: NavSlot[]): { inline: NavSlot[]; overflow: NavSlot[] } {
  if (slots.length <= MAX_PRIMARY_SLOTS) return { inline: slots, overflow: [] };
  return {
    inline: slots.slice(0, MAX_PRIMARY_SLOTS - 1),
    overflow: slots.slice(MAX_PRIMARY_SLOTS - 1),
  };
}

// Member and admin shells own navigation on their routes, including loading states.
// La pagina di stato (/stato, servita anche su status.solcomusic.online) è volutamente spoglia:
// mostra SOLO lo stato dell'API/servizio, senza intestazione, footer o barra di Solco.
function hasOwnNavigation(pathname: string) {
  return (
    pathname === '/stato' ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/dashboard' ||
    pathname.startsWith('/dashboard/')
  );
}

export function SiteNav() {
  const pathname = usePathname();
  if (hasOwnNavigation(pathname)) return null;
  // The home page renders the same top bar itself (see src/app/(setup)/page.tsx).
  if (pathname === '/') return null;
  return <AppTopBar />;
}

/** Barra superiore condivisa: marchio, schede desktop, account e menu mobile. */
export function AppTopBar() {
  const isAuthenticated = useIsAuthenticated();
  // The brand links home, so drop a redundant '/' item from the rendered links.
  const primary = visibleItems('primary', isAuthenticated).filter((item) => item.href !== '/');
  const secondary = visibleItems('secondary', isAuthenticated);

  // Top-bar slots (links + `menu` dropdowns); `inline` renders, `overflow` → "More".
  const slots = buildPrimarySlots(primary);
  const { inline, overflow } = splitPrimarySlots(slots);
  const collapsedCount = primary.length + secondary.length;

  // Controlled so a drawer link both navigates AND dismisses the overlay; without
  // this the Sheet stays open over the new route after client-side navigation.
  const [open, setOpen] = React.useState(false);

  const pathname = usePathname();

  // Menu del telefono: senza le voci che la barra delle schede in basso mostra già (Cerca, Radio,
  // Podcast, Libreria), dove quella barra è visibile. Sul computer restano nella barra in alto.
  const tabHrefs = new Set(hidesTabBar(pathname) ? [] : tabItems.map((tab) => tab.href));
  const drawerSlots = buildPrimarySlots(primary.filter((item) => !tabHrefs.has(item.href)));

  // Exact match for the root; segment-boundary match for everything else so
  // '/blog' highlights on '/blog/post' but '/' never matches every route.
  const isActive = (href: string) =>
    href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
  const isSlotActive = (slot: NavSlot) =>
    slot.type === 'link' ? isActive(slot.item.href) : slot.items.some((i) => isActive(i.href));

  return (
    <header
      data-arcade-nav
      className="sticky top-0 z-40 w-full border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60"
    >
      <nav
        aria-label="Navigazione principale"
        className="mx-auto flex h-16 max-w-screen-xl items-center gap-3 px-4 sm:px-6"
      >
        <Link
          href="/"
          className="mr-2 inline-flex shrink-0 items-center gap-2 text-xl font-bold tracking-tight"
          aria-current={pathname === '/' ? 'page' : undefined}
        >
          <Disc3 className="size-6 text-primary" aria-hidden="true" />
          {siteName}
        </Link>

        {/* Desktop (md+): inline slots — direct links + `menu` dropdowns */}
        <div className="hidden items-center gap-1 md:flex">
          {inline.map((slot) =>
            slot.type === 'link' ? (
              <Button
                key={slot.item.href}
                asChild
                variant="ghost"
                size="sm"
                className={cn(isActive(slot.item.href) && 'bg-accent text-accent-foreground')}
              >
                <Link
                  href={slot.item.href}
                  aria-current={isActive(slot.item.href) ? 'page' : undefined}
                >
                  {slot.item.label}
                </Link>
              </Button>
            ) : (
              <DropdownMenu key={`menu:${slot.label}`}>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={cn(isSlotActive(slot) && 'bg-accent text-accent-foreground')}
                  >
                    {slot.label}
                    <ChevronDown className="ml-1 size-4 opacity-60" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="mythic-dropdown">
                  {slot.items.map((item) => (
                    <DropdownMenuItem key={item.href} asChild>
                      <Link
                        href={item.href}
                        aria-current={isActive(item.href) ? 'page' : undefined}
                      >
                        {item.label}
                      </Link>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ),
          )}

          {/* Overflow: everything past the cap collapses here so the bar can't grow wide */}
          {overflow.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn(overflow.some(isSlotActive) && 'bg-accent text-accent-foreground')}
                >
                  Altro
                  <ChevronDown className="ml-1 size-4 opacity-60" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="mythic-dropdown">
                {overflow.map((slot, index) => {
                  // Separate a menu group from its neighbours, but not plain links.
                  const fenced =
                    index > 0 && (slot.type === 'menu' || overflow[index - 1]?.type === 'menu');
                  return (
                    <React.Fragment
                      key={slot.type === 'link' ? slot.item.href : `menu:${slot.label}`}
                    >
                      {fenced && <DropdownMenuSeparator />}
                      {slot.type === 'link' ? (
                        <DropdownMenuItem asChild>
                          <Link
                            href={slot.item.href}
                            aria-current={isActive(slot.item.href) ? 'page' : undefined}
                          >
                            {slot.item.label}
                          </Link>
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuGroup>
                          <DropdownMenuLabel>{slot.label}</DropdownMenuLabel>
                          {slot.items.map((item) => (
                            <DropdownMenuItem key={item.href} asChild>
                              <Link
                                href={item.href}
                                aria-current={isActive(item.href) ? 'page' : undefined}
                              >
                                {item.label}
                              </Link>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuGroup>
                      )}
                    </React.Fragment>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {/* Right cluster: ml-auto pushes it right at every breakpoint. 8px tra i pulsanti (touch
            spacing) e, sul telefono, aree da 44px (touch target). */}
        <div className="ml-auto flex items-center gap-2">
          <SnowToggle />
          {/* Desktop secondary buttons */}
          <div className="hidden items-center gap-1 md:flex">
            {secondary.map((item) => (
              <Button key={item.href} asChild variant="secondary" size="sm">
                <Link href={item.href} aria-current={isActive(item.href) ? 'page' : undefined}>
                  {item.label}
                </Link>
              </Button>
            ))}
          </div>
          <AuthNav className="flex items-center gap-2" />

          {/* Mobile (below md): burger + drawer — only when there's something to collapse */}
          {collapsedCount > 0 && (
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="size-11 md:hidden">
                  <Menu />
                  <span className="sr-only">Apri il menu</span>
                </Button>
              </SheetTrigger>
              <SheetContent side="right" aria-describedby={undefined} className="flex flex-col">
                <SheetHeader>
                  <SheetTitle className="text-left">{siteName}</SheetTitle>
                </SheetHeader>
                <nav
                  aria-label="Navigazione mobile"
                  className="mt-6 flex flex-col gap-1 overflow-y-auto"
                >
                  {/* All slots but the tab-bar ones, no overflow; a `menu` slot becomes a labeled section. */}
                  {drawerSlots.map((slot) =>
                    slot.type === 'link' ? (
                      <Button
                        key={slot.item.href}
                        asChild
                        variant="ghost"
                        className={cn(
                          'w-full justify-start',
                          isActive(slot.item.href) && 'bg-accent text-accent-foreground',
                        )}
                      >
                        <Link
                          href={slot.item.href}
                          aria-current={isActive(slot.item.href) ? 'page' : undefined}
                          onClick={() => setOpen(false)}
                        >
                          {slot.item.label}
                        </Link>
                      </Button>
                    ) : (
                      <div key={`menu:${slot.label}`} className="flex flex-col gap-1">
                        <p className="px-3 pt-2 text-xs font-medium text-muted-foreground">
                          {slot.label}
                        </p>
                        {slot.items.map((item) => (
                          <Button
                            key={item.href}
                            asChild
                            variant="ghost"
                            className={cn(
                              'w-full justify-start pl-6',
                              isActive(item.href) && 'bg-accent text-accent-foreground',
                            )}
                          >
                            <Link
                              href={item.href}
                              aria-current={isActive(item.href) ? 'page' : undefined}
                              onClick={() => setOpen(false)}
                            >
                              {item.label}
                            </Link>
                          </Button>
                        ))}
                      </div>
                    ),
                  )}
                  {secondary.length > 0 && (
                    <div className="mt-2 flex flex-col gap-1 border-t border-border pt-4">
                      {secondary.map((item) => (
                        <Button
                          key={item.href}
                          asChild
                          variant="secondary"
                          className="w-full justify-start"
                        >
                          <Link
                            href={item.href}
                            aria-current={isActive(item.href) ? 'page' : undefined}
                            onClick={() => setOpen(false)}
                          >
                            {item.label}
                          </Link>
                        </Button>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 flex flex-col gap-1 border-t border-border pt-4">
                    <TelegramButton variant="menu" onClick={() => setOpen(false)} />
                  </div>
                  {/* «Esci» sul telefono sta qui, non nell'header: una sola azione principale in alto. */}
                  {isAuthenticated ? <SignOutMenuItem onDone={() => setOpen(false)} /> : null}
                </nav>
              </SheetContent>
            </Sheet>
          )}
        </div>
      </nav>
    </header>
  );
}

/** «Esci» in fondo al menu del telefono (sul computer resta accanto al profilo, in AuthNav). */
function SignOutMenuItem({ onDone }: { onDone: () => void }) {
  return (
    <div className="mt-2 border-t border-border pt-4">
      <Button
        type="button"
        variant="ghost"
        className="h-11 w-full justify-start text-muted-foreground"
        onClick={async () => {
          onDone();
          if (!(await signOutAndStopMusic('/'))) toast.error(SIGN_OUT_FAILED_MESSAGE);
        }}
      >
        <LogOut aria-hidden="true" />
        Esci
      </Button>
    </div>
  );
}

export function SiteFooter() {
  const isAuthenticated = useIsAuthenticated();
  const pathname = usePathname();
  if (hasOwnNavigation(pathname)) return null;

  const footer = visibleItems('footer', isAuthenticated);
  if (pathname === '/') return null;
  if (footer.length === 0) return null;

  return (
    // pb-20: spazio sotto l'ultima riga per il pulsante fisso dell'assistenza, che non la copre.
    <footer className="border-t border-border pb-20">
      <nav
        aria-label="Navigazione a piè di pagina"
        className="mx-auto flex max-w-screen-xl flex-wrap items-center gap-1 px-4 py-6 text-sm"
      >
        {footer.map((item) => (
          <Button key={item.href} asChild variant="link" size="sm">
            <Link href={item.href}>{item.label}</Link>
          </Button>
        ))}
        <TelegramButton variant="link" />
      </nav>
    </footer>
  );
}
