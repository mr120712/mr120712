// @polsia:user-owned — landing pubblica con accesso, scelta della lingua e piani.
'use client';

import { ArrowUpRight, Disc3, Mic, Radio } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  BeatMarquee,
  KineticWords,
  Magnetic,
  ScrollProgress,
  Spotlight,
  TiltCard,
} from '@/components/custom/landing/landing-motion';
import { LanguageMenu } from '@/components/custom/landing/language-menu';
import { SectionParticles } from '@/components/custom/landing/section-particles';
import { VinylDissolve } from '@/components/custom/landing/vinyl-dissolve';
import { getSolcoProPricing } from '@/lib/business/solco-pro-pricing';
import {
  DEFAULT_LANDING_LOCALE,
  formatLandingPrice,
  isLandingLocale,
  LANDING_LOCALE_STORAGE_KEY,
  LANDING_LOCALES,
  LANDING_MESSAGES,
  type LandingLocale,
  type LandingPlanId,
  resolveLandingLocale,
} from '@/lib/i18n/landing';
import styles from './landing-page.module.css';

const listeningLinks = [
  { href: '/search', key: 'music', icon: Disc3 },
  // Radio: la vetrina pubblica (elenco leggibile senza account), non la pagina dietro il login.
  { href: '/ascolta/radio', key: 'radio', icon: Radio },
  { href: '/podcasts', key: 'podcasts', icon: Mic },
] as const;

const FEATURED_PLAN: LandingPlanId = 'premium';

function readStoredLocale(): string | null {
  try {
    return window.localStorage.getItem(LANDING_LOCALE_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Scelta fatta in questa visita: vale anche se la landing viene rimontata (es. la sessione viene
 * ricontrollata) e quando lo storage non è disponibile (navigazione privata).
 */
let chosenThisVisit: LandingLocale | null = null;

/** Lingua del visitatore: scelta di questa visita, ?lang=, la scelta salvata, il browser (client). */
function initialLocale(): LandingLocale {
  if (typeof window === 'undefined') return DEFAULT_LANDING_LOCALE;
  if (chosenThisVisit) return chosenThisVisit;
  return resolveLandingLocale({
    param: new URLSearchParams(window.location.search).get('lang'),
    stored: readStoredLocale(),
    browser: typeof navigator !== 'undefined' ? (navigator.languages ?? [navigator.language]) : [],
  });
}

export function LandingPage() {
  // Primo disegno sempre nella lingua predefinita: è l'HTML del server (quello che leggono Google e
  // chi apre la pagina senza JavaScript) e deve coincidere con l'idratazione. La lingua del
  // visitatore (scelta di questa visita, ?lang=, quella salvata, il browser) arriva subito dopo.
  const [locale, setLocale] = useState<LandingLocale>(DEFAULT_LANDING_LOCALE);
  const t = LANDING_MESSAGES[locale];
  const { plans } = getSolcoProPricing();

  useEffect(() => {
    const preferred = initialLocale();
    if (preferred !== DEFAULT_LANDING_LOCALE) setLocale(preferred);
  }, []);

  // <html lang> segue la lingua mostrata (lettori di schermo, traduttori, sillabazione); tornando
  // all'app (dopo l'accesso) si ripristina quella dell'app.
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute('lang');
    root.setAttribute('lang', locale);
    return () => {
      if (previous) root.setAttribute('lang', previous);
      else root.removeAttribute('lang');
    };
  }, [locale]);

  const changeLocale = (next: string) => {
    if (!isLandingLocale(next)) return;
    chosenThisVisit = next;
    setLocale(next);
    try {
      window.localStorage.setItem(LANDING_LOCALE_STORAGE_KEY, next);
    } catch {
      // Storage non disponibile: la scelta vale per questa visita (chosenThisVisit).
    }
    // Un ?lang= nel link non deve riportare indietro la lingua appena scelta.
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('lang')) {
        url.searchParams.set('lang', next);
        window.history.replaceState(window.history.state, '', url);
      }
    } catch {
      // URL non aggiornabile: la scelta resta comunque in chosenThisVisit.
    }
  };

  return (
    <main className={styles.page}>
      <ScrollProgress />
      <section aria-labelledby="landing-title">
        <div className={styles.heroContent}>
          <header className={styles.topbar}>
            <Link href="/" className={styles.brand} aria-current="page">
              <Disc3 aria-hidden="true" />
              Solco
            </Link>
            <div className={styles.topActions}>
              <LanguageMenu
                value={locale}
                options={LANDING_LOCALES}
                label={t.languageLabel}
                onChange={changeLocale}
              />
              <Link className={styles.topLogin} href="/login">
                {t.login}
              </Link>
            </div>
          </header>

          <Spotlight className={styles.spread}>
            <div className={styles.copy} data-landing-particles="">
              <SectionParticles />
              <h1 id="landing-title" className={styles.title}>
                <KineticWords text={t.titleLine1} />
                <br />
                {/* La seconda riga ha il riflesso animato sul testo (background-clip: text): resta
                    intera, le parole separate lo spezzerebbero. */}
                <span className={styles.titleAccent}>{t.titleLine2}</span>
              </h1>
              <p className={styles.lead}>{t.lead}</p>
              <div className={styles.actions}>
                <Magnetic>
                  <Link className={styles.secondary} href="/login">
                    {t.ctaLogin}
                  </Link>
                </Magnetic>
              </div>
              <p className={styles.legal}>
                {t.legal.before}
                <Link href="/terms">{t.legal.terms}</Link>
                {t.legal.middle}
                <Link href="/privacy">{t.legal.privacy}</Link>
                {t.legal.after}
                {t.appLanguageNote ? ` ${t.appLanguageNote}` : null}
              </p>
              {/* Guida per chi inizia (/guida, pubblica e in italiano: l'etichetta lo dice). */}
              <p className={styles.legal}>
                <Link href="/guida" hrefLang="it" className={styles.guideLink}>
                  {t.guideLink}
                </Link>
              </p>
            </div>
            <TiltCard className={styles.heroArtTilt} max={7}>
              <div className={styles.heroArt}>
                <VinylDissolve label={t.vinylEffectLabel} />
              </div>
            </TiltCard>
          </Spotlight>
          <nav className={styles.listeningLinks} aria-label={t.kicker}>
            {listeningLinks.map(({ href, key, icon: Icon }) => (
              <Link key={href} href={href} data-landing-particles="">
                <SectionParticles />
                <Icon aria-hidden="true" />
                <span>{t.listening[key]}</span>
                <ArrowUpRight aria-hidden="true" />
              </Link>
            ))}
          </nav>
          {/* Nastro decorativo con le parole del kicker (nella lingua scelta). */}
          <BeatMarquee words={t.kicker.split(' · ')} />
        </div>
      </section>

      <div className={styles.inner}>
        <section className={styles.plans} aria-labelledby="landing-plans-heading">
          <div className={styles.plansHead} data-landing-particles="">
            <SectionParticles />
            <p className={styles.eyebrow}>{t.plansEyebrow}</p>
            <h2 id="landing-plans-heading" className={styles.plansTitle}>
              {t.plansTitle}
            </h2>
            <p className={styles.plansLead}>{t.plansLead}</p>
          </div>
          <div className={styles.planGrid}>
            {plans.map((plan) => {
              const summary = Object.hasOwn(t.plans, plan.id)
                ? t.plans[plan.id as LandingPlanId]
                : undefined;
              const featured = plan.id === FEATURED_PLAN;
              const free = plan.monthlyEuroCents === 0;
              return (
                <TiltCard
                  key={plan.id}
                  max={5}
                  className={
                    featured ? `${styles.planCard} ${styles.planFeatured}` : styles.planCard
                  }
                >
                  <SectionParticles />
                  {featured ? <span className={styles.planBadge}>{t.recommended}</span> : null}
                  <p className={styles.planName}>{plan.name}</p>
                  {summary?.tagline ? (
                    <p className={styles.planTagline}>{summary.tagline}</p>
                  ) : null}
                  <p className={styles.planPrice}>
                    <strong>{formatLandingPrice(plan.monthlyEuroCents, locale)}</strong>
                    {free ? null : <span className={styles.planPer}>{t.perMonth}</span>}
                  </p>
                  {free ? null : (
                    <p className={styles.planYear}>
                      {t.perYear(formatLandingPrice(plan.annualEuroCents, locale))}
                    </p>
                  )}
                  <ul className={styles.planPerks}>
                    {(summary?.perks ?? []).map((perk) => (
                      <li key={perk}>{perk}</li>
                    ))}
                  </ul>
                  <Link className={featured ? styles.planCtaPrimary : styles.planCta} href="/login">
                    {free ? t.planCtaFree : t.planCtaPaid}
                  </Link>
                </TiltCard>
              );
            })}
          </div>
          <p className={styles.plansNote}>
            {t.note.before}
            <strong>{t.note.strong}</strong>
            {t.note.after}
          </p>
        </section>
      </div>
    </main>
  );
}
