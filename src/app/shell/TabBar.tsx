import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, type CSSProperties } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useModules } from '@/db/hooks';
import { sectionHidden } from '@/domain/modules';
import { LiquidLayer } from '@/ui/liquid/LiquidLayer';
import { spring } from '@/ui/motion';
import { sectionOf, TAB_NAV } from '../nav';

export function TabBar() {
  const { pathname } = useLocation();
  const section = sectionOf(pathname);
  const modules = useModules();
  const items = TAB_NAV.filter((n) => !sectionHidden(n.to, modules));
  const index = items.findIndex((n) => n.to === section);
  return (
    <nav className="tabbar" aria-label="Navegación principal">
      <div className="tabbar__panel glass glass--nav" style={{ '--tabs': items.length } as CSSProperties}>
        <LiquidLayer preset="bar" />
        <TabLens index={index} />
        {items.map((item) => {
          const active = section === item.to;
          const Icon = item.icon;
          return (
            <NavLink key={item.to} to={item.to} className="tab" aria-current={active ? 'page' : undefined}>
              <motion.span animate={{ y: active ? -1 : 0, scale: active ? 1.06 : 1 }} transition={spring.bouncy} style={{ display: 'grid' }}>
                <Icon aria-hidden="true" />
              </motion.span>
              <span>{item.short}</span>
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * The selected tab's lens. It glides to the new tab (a CSS transition on
 * transform, so it stays smooth while the next screen loads) and, like a
 * drop of liquid, stretches on the way and settles with a small wobble. The
 * further it travels, the more it stretches.
 */
function TabLens({ index }: { index: number }) {
  const drop = useRef<HTMLSpanElement>(null);
  const prev = useRef(index);
  const reduce = useReducedMotion();

  useEffect(() => {
    const from = prev.current;
    prev.current = index;
    const el = drop.current;
    if (!el || reduce || from < 0 || index < 0 || from === index || typeof el.animate !== 'function') return;
    const s = Math.min(0.12 + 0.07 * Math.abs(index - from), 0.34);
    el.animate(
      [
        { transform: 'scale(1, 1)' },
        { transform: `scale(${1 + s}, ${1 - s * 0.42})`, offset: 0.34 },
        { transform: `scale(${1 - s * 0.16}, ${1 + s * 0.12})`, offset: 0.7 },
        { transform: 'scale(1, 1)' },
      ],
      { duration: 540, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }, [index, reduce]);

  return (
    <span className="tab-lens" data-hidden={index < 0} style={{ '--i': Math.max(index, 0) } as CSSProperties} aria-hidden="true">
      <span ref={drop} className="tab-lens__drop">
        <LiquidLayer preset="lens" />
      </span>
    </span>
  );
}
