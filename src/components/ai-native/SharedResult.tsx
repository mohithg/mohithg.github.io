import { useEffect, useMemo, useState } from 'react';
import type { LevelId } from '../../lib/ai-native/model';
import { nextMoves, type MoveLinks } from '../../lib/ai-native/moves';
import { resultFromDims } from '../../lib/ai-native/score';
import { decodeShare } from '../../lib/ai-native/share';
import ResultView from './ResultView';
import './check.css';

interface Props {
  /** The level this page is for. */
  level: LevelId;
  /** A live post per dimension, from liveMoveLinks() in the page's frontmatter. */
  links: MoveLinks;
}

/** The shared result from the URL hash, shown only when it belongs to this page's level. */
export default function SharedResult({ level, links }: Props) {
  const [hash, setHash] = useState('');

  useEffect(() => {
    const read = () => setHash(location.hash);
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  const result = useMemo(() => {
    const dims = decodeShare(hash);
    if (!dims) return null;
    const r = resultFromDims(dims);
    return r.overall === level ? r : null;
  }, [hash, level]);

  // Hide the page's static level block while a shared result renders in its place.
  const shown = result !== null;
  useEffect(() => {
    const el = document.querySelector('[data-static-level]');
    if (!el) return;
    if (shown) el.setAttribute('data-shared', '');
    else el.removeAttribute('data-shared');
    return () => el.removeAttribute('data-shared');
  }, [shown]);

  if (!result) return null;

  return (
    <div className="ck-app ck-app-result">
      <p className="rv-eyebrow" style={{ marginBottom: '1.25rem' }}>
        Someone shared their result
      </p>
      <ResultView key={hash} result={result} moves={nextMoves(result, links)} shareUrl={null} shared />
    </div>
  );
}
