// @polsia:user-owned — pagina dei piani Solco (Free, Premium, Premium Plus, Family).
import type { Metadata } from 'next';
import Link from 'next/link';
import { PlanSubscribe } from '@/components/custom/plan-subscribe';
import {
  AI_MUSIC_MONTHLY_CREATIONS,
  aiMusicBenefit,
  aiMusicPlanId,
} from '@/lib/business/ai-music-plans';
import { FEATURED_FREE_MONTHLY_PLAYS, FREE_MONTHLY_PLAYS } from '@/lib/business/play-quota';
import { getSolcoProPricing } from '@/lib/business/solco-pro-pricing';
import styles from './piani.module.css';

export const metadata: Metadata = {
  title: 'Piani',
  description: 'Confronta i piani Solco: Free, Premium, Premium Plus e Family.',
  alternates: { canonical: '/piani' },
};

// I 40 ascolti Free valgono per brani Audius, brani di audio.com e podcast. Radio e video YouTube
// sono senza limiti per tutti (non contano: vedi countsTowardFreeQuota), quindi non sono vantaggi
// Premium. I brani in evidenza della Home hanno il loro conteggio Free (30 avvii al mese): si dice
// com'è, senza presentarli come un vantaggio Premium.
const freeBenefits = [
  `${FREE_MONTHLY_PLAYS} ascolti al mese di brani Audius, audio.com e podcast con un account gratuito`,
  `${FEATURED_FREE_MONTHLY_PLAYS} avvii al mese dei brani in evidenza della Home, con un conteggio a parte`,
  'Brani completi da Audius e podcast, anche in background',
  `Radio dal vivo da tutto il mondo senza limiti: non contano nei ${FREE_MONTHLY_PLAYS} ascolti`,
  `Video YouTube senza limiti nel player ufficiale: non contano nei ${FREE_MONTHLY_PLAYS} ascolti`,
  'Libreria con playlist, cartelle e cronologia',
];

const proBenefits = [
  'Ascolti illimitati di brani Audius, audio.com e podcast',
  'Cerca con l’AI: descrivi la musica che vuoi e Claude Opus 5.5 la trova per te',
  'Ascolto illimitato in background di brani Audius e podcast: continua a schermo bloccato o in un’altra app (non vale per i video YouTube)',
  'Statistiche avanzate',
  'Temi extra',
  'Card senza logo',
];

const faq = [
  {
    q: 'Come funziona «Crea musica con l’AI»?',
    a: `Descrivi quello che vuoi e l’AI lo crea: canzoni con voce (anche con il tuo testo), strumentali, basi e beat, jingle, colonne sonore, loop ed effetti sonori, in tutti i generi. Ogni piano include un numero di creazioni al mese: ${AI_MUSIC_MONTHLY_CREATIONS.premium} con Premium, ${AI_MUSIC_MONTHLY_CREATIONS['premium-plus']} con Premium Plus e ${AI_MUSIC_MONTHLY_CREATIONS.family} con Family. Il conteggio riparte ogni mese; una creazione non riuscita non conta. I brani restano privati nella tua libreria e puoi scaricarli.`,
  },
  {
    q: 'Come funziona la prova gratuita di 10 giorni?',
    a: 'Al primo abbonamento hai 10 giorni di Premium gratis. Inserisci subito carta o PayPal, ma il primo addebito arriva solo alla fine della prova; se disdici prima non paghi nulla. La prova vale una sola volta per account.',
  },
  {
    q: 'Come vengo addebitato?',
    a: 'All’inizio dell’abbonamento e poi a ogni rinnovo, ogni mese o ogni anno secondo il periodo scelto. Con Stripe trovi ricevute e fatture in “Gestisci abbonamento”; con PayPal nel tuo account PayPal.',
  },
  {
    q: 'Posso disdire quando voglio?',
    a: 'Sì, in qualsiasi momento: da “Gestisci abbonamento” (Stripe) o dal tuo account PayPal. Premium resta attivo fino alla fine del periodo già pagato e non ci sono altri addebiti.',
  },
  {
    q: 'Quali metodi di pagamento accettate?',
    a: 'Carte di credito e di debito, Apple Pay e Google Pay tramite Stripe, oppure PayPal.',
  },
  {
    q: 'Posso cambiare piano?',
    a: 'Sì. Con Stripe lo fai da “Gestisci abbonamento”; con PayPal disdici il piano attuale dal tuo account PayPal e ti abboni a quello nuovo.',
  },
  {
    q: `Cosa conta nei ${FREE_MONTHLY_PLAYS} ascolti del piano Free?`,
    a: `Ogni brano di Audius o di audio.com e ogni episodio di podcast che avvii; riprendere lo stesso brano entro 30 minuti non conta di nuovo. Le radio dal vivo e i video YouTube non contano mai, e nemmeno i brani di Apple Music ascoltati con il tuo abbonamento Apple. I brani in evidenza della Home hanno un conteggio a parte: con un account Free puoi avviarne ${FEATURED_FREE_MONTHLY_PLAYS} al mese. Il conteggio riparte ogni mese; con Premium non c’è limite.`,
  },
  {
    q: 'Ci sono pubblicità?',
    a: 'Solco non aggiunge pubblicità, in nessun piano. Radio e podcast possono contenere gli annunci trasmessi dalla stazione o dal programma; i video YouTube possono includere gli annunci di YouTube, che spariscono se hai YouTube Premium.',
  },
];

export default function PlansPage() {
  const { plans } = getSolcoProPricing();
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>PIANI</p>
        <h1>Scegli il tuo piano</h1>
        <p className={styles.lead}>Prezzi in euro. Puoi pagare al mese o all’anno.</p>
      </header>

      <PlanSubscribe
        plans={plans.map((plan) => ({
          id: plan.id,
          name: plan.name,
          monthlyEuroCents: plan.monthlyEuroCents,
          annualEuroCents: plan.annualEuroCents,
          annualSavingsEuroCents: plan.annualSavingsEuroCents,
          benefits: (() => {
            if (plan.monthlyEuroCents === 0) return freeBenefits;
            const aiPlan = aiMusicPlanId(plan.id);
            return [
              'Tutto quello che c’è in Free',
              ...(aiPlan ? [aiMusicBenefit(aiPlan)] : []),
              ...proBenefits,
            ];
          })(),
        }))}
      />

      <p className={styles.lead}>
        Vuoi Premium gratis? <Link href="/premi#invita">Invita amici, ottieni Premium gratis</Link>:
        30 giorni a entrambi per ogni amico che si abbona, fino a 12 mesi.
      </p>

      <section className={styles.faq} aria-labelledby="faq-heading">
        <h2 id="faq-heading">Domande frequenti</h2>
        {faq.map((item) => (
          <details key={item.q}>
            <summary>{item.q}</summary>
            <p>{item.a}</p>
          </details>
        ))}
      </section>
    </main>
  );
}
