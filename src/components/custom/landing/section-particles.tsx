'use client';

import { type CSSProperties, useEffect, useRef } from 'react';
import styles from './section-particles.module.css';

const particles = Array.from({ length: 28 }, (_, index) => {
  const x = (index * 37 + 11) % 100;
  const y = (index * 61 + 17) % 100;
  return {
    id: index,
    style: {
      '--particle-x': `${x}%`,
      '--particle-y': `${y}%`,
      '--particle-dx': `${(x - 50) * 0.9}px`,
      '--particle-dy': `${-14 - (index % 7) * 6}px`,
      '--particle-size': `${index % 7 === 0 ? 3 : 1 + (index % 3) * 0.5}px`,
      '--particle-delay': `${(index * 43) % 320}ms`,
    } as CSSProperties,
  };
});

export function SectionParticles() {
  const fieldRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const field = fieldRef.current;
    const host = field?.parentElement;
    if (!field || !host || typeof IntersectionObserver !== 'function') return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry) field.toggleAttribute('data-in-view', entry.intersectionRatio >= 0.22);
      },
      { threshold: 0.22 },
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  return (
    <span ref={fieldRef} className={styles.field} aria-hidden="true">
      <span className={styles.drift}>
        {particles.map(({ id, style }) => (
          <span key={id} style={style} />
        ))}
      </span>
    </span>
  );
}
