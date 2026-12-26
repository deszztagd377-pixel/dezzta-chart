import React from 'react';
import './Header.css';

interface HeaderProps { onOpenAnalysis: () => void; }
const Header: React.FC<HeaderProps> = ({ onOpenAnalysis }) => (
  <header className="header">
    <div className="header-brand" aria-label="DEZZTA CHART market intelligence">
      <span className="header-mark" aria-hidden="true">
        <svg viewBox="0 0 40 32" role="presentation"><path d="M3 5h18c9 0 16 5 16 11S30 27 21 27H3l9-7h9c4 0 7-2 7-4s-3-4-7-4h-9L3 5Z" fill="currentColor"/><path d="M2 13h11l-7 6H0l2-6Z" fill="#42d8ff"/><path d="M8 26h12l-5 4H3l5-4Z" fill="#247bff"/></svg>
      </span>
      <span className="header-brand__copy">
        <strong className="header-title">DEZZTA <span>CHART</span></strong>
        <small>HYBRID PRO · MARKET INTELLIGENCE</small>
      </span>
    </div>
    <div className="header-actions">
      <span className="header-feed-state"><i/> FEED OFF</span>
      <span className="header-provider">BINANCE</span>
      <button type="button" className="header-analysis" aria-label="Open market analysis dashboard" onClick={onOpenAnalysis}><span/><span/><span/><span/></button>
    </div>
  </header>
);
export default Header;
