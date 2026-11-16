import { FOOTER_COLUMNS } from './content';
import { LogoLockup } from './primitives';

export function WelcomeFooter() {
  return (
    <footer className="wl-footer">
      <div className="wl-container">
        <div className="wl-footer-top">
          <div className="wl-footer-brand">
            <LogoLockup />
            <p>
              The AI-powered workspace for writing, editing, reviewing and researching serious
              documents.
            </p>
          </div>
          <nav className="wl-footer-columns" aria-label="Footer">
            {FOOTER_COLUMNS.map((column) => (
              <div key={column.title}>
                <p className="wl-footer-heading">{column.title}</p>
                <ul>
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <a href={link.href}>{link.label}</a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className="wl-footer-bottom">
          <span>© {new Date().getFullYear()} Delayance</span>
          <a href="#top">Back to top ↑</a>
        </div>
      </div>
    </footer>
  );
}
