// @polsia:user-owned — «Esplora tutto»: menu a tendina grande (mega menu) della Home, con le sezioni
// di Solco raggruppate, animazione di apertura a cascata e bordo luminoso. Tastiera e lettori di
// schermo come un normale menu (Radix DropdownMenu).
'use client';

import {
  BarChart3,
  Bot,
  ChevronDown,
  Crown,
  Disc3,
  Download,
  Gift,
  GraduationCap,
  Library,
  type LucideIcon,
  Mic,
  Music4,
  Radio,
  Scale,
  Smartphone,
  Sparkles,
  Wand2,
} from 'lucide-react';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import styles from './explore-mega-menu.module.css';

interface MegaLink {
  href: string;
  label: string;
  hint: string;
  icon: LucideIcon;
}

const groups: { title: string; links: MegaLink[] }[] = [
  {
    title: 'Ascolta',
    links: [
      { href: '/generi', label: 'Generi', hint: 'Dal jazz alla trap', icon: Disc3 },
      { href: '/radio', label: 'Radio dal vivo', hint: 'Stazioni da tutto il mondo', icon: Radio },
      { href: '/podcasts', label: 'Podcast', hint: 'Storie da ascoltare', icon: Mic },
      { href: '/classici', label: 'Classici', hint: 'I brani senza tempo', icon: Music4 },
    ],
  },
  {
    title: 'Scopri con l’AI',
    links: [
      {
        href: '/search?ai=1',
        label: 'Cerca con l’AI',
        hint: 'Descrivi cosa vuoi sentire',
        icon: Sparkles,
      },
      {
        href: '/crea-playlist',
        label: 'Crea playlist',
        hint: 'Da un’atmosfera o un brano',
        icon: Wand2,
      },
      { href: '/bot', label: 'Bot', hint: 'Chiedi, ascolta, scopri', icon: Bot },
      { href: '/compare', label: 'Confronto AI', hint: 'Modelli a confronto', icon: Scale },
    ],
  },
  {
    title: 'La tua musica',
    links: [
      { href: '/library', label: 'Libreria', hint: 'Playlist e preferiti', icon: Library },
      {
        href: '/statistiche',
        label: 'Statistiche',
        hint: 'Il tuo anno in musica',
        icon: BarChart3,
      },
      {
        href: '/#la-tua-musica',
        label: 'Musica offline',
        hint: 'Ascolta senza rete',
        icon: Download,
      },
      { href: '/flashcards', label: 'Flashcard', hint: 'Impara giocando', icon: GraduationCap },
    ],
  },
  {
    title: 'Solco',
    links: [
      { href: '/piani', label: 'Premium', hint: 'Senza limiti', icon: Crown },
      { href: '/premi#invita', label: 'Invita amici', hint: 'Premi per te e per loro', icon: Gift },
      { href: '/app', label: 'Installa l’app', hint: 'Android e iPhone', icon: Smartphone },
      { href: '/guida', label: 'Guida', hint: 'Primi passi su Solco', icon: Sparkles },
    ],
  },
];

export function ExploreMegaMenu() {
  let index = 0;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger className={styles.trigger}>
        <span className={styles.triggerGlow} aria-hidden="true" />
        <Sparkles className={styles.triggerSpark} aria-hidden="true" />
        Esplora tutto
        <ChevronDown className={styles.chevron} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={12}
        collisionPadding={16}
        className={styles.panel}
      >
        <div className={styles.aurora} aria-hidden="true" />
        <div className={styles.grid}>
          {groups.map((group) => (
            <DropdownMenuGroup key={group.title} className={styles.group}>
              <DropdownMenuLabel className={styles.groupTitle}>{group.title}</DropdownMenuLabel>
              {group.links.map(({ href, label, hint, icon: Icon }) => {
                const i = index++;
                return (
                  <DropdownMenuItem key={href} asChild className={styles.item}>
                    <Link href={href} style={{ '--i': i } as CSSProperties}>
                      <span className={styles.itemIcon}>
                        <Icon aria-hidden="true" />
                      </span>
                      <span className={styles.itemText}>
                        <strong>{label}</strong>
                        <small>{hint}</small>
                      </span>
                    </Link>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
