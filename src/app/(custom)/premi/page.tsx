// @polsia:user-owned — i «Premi Solco» non ci sono più: il vecchio indirizzo porta ai piani.
import { permanentRedirect } from 'next/navigation';

export default function RewardsPage(): never {
  permanentRedirect('/piani');
}
