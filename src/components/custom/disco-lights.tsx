// @polsia:user-owned

import styles from './disco-lights.module.css';

export function DiscoLights({ surface = 'landing' }: { surface?: 'landing' | 'login' }) {
  return (
    <div aria-hidden="true" className={`${styles.lights} ${styles[surface]}`}>
      <div className={styles.beams} />
      <div className={styles.reflections} />
    </div>
  );
}
