import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Set dynamic canonical URL for search indexing
if (typeof document !== 'undefined') {
  const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
  let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.appendChild(canonical);
  }
  canonical.href = canonicalUrl;
}

createRoot(document.getElementById('root')!).render(<App />);
