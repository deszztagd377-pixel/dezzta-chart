import React from 'react';
import { Activity } from 'lucide-react';
import './Header.css';

const Header: React.FC = () => (
  <header className="header">
    <div className="header-brand" aria-label="DEZZTA CHART market intelligence">
      <span className="header-mark" aria-hidden="true"><Activity size={17} strokeWidth={2.2} /></span>
      <span className="header-brand__copy">
        <strong className="header-title">DEZZTA <span>CHART</span></strong>
        <small>MARKET INTELLIGENCE TERMINAL</small>
      </span>
    </div>
    <span className="header-mode">HYBRID PRO</span>
  </header>
);
export default Header;
