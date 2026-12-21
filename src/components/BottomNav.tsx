import React from 'react';
import { BarChart3, LineChart, ScanSearch, Settings } from 'lucide-react';
import './BottomNav.css';

export type NavItem = 'watchlist' | 'chart' | 'scanner' | 'settings';
interface BottomNavProps { activeItem: NavItem; onSelect: (item: NavItem) => void; }

const navItems = [
  { id: 'watchlist' as NavItem, label: 'Watchlist', icon: BarChart3 },
  { id: 'chart' as NavItem, label: 'Chart', icon: LineChart },
  { id: 'scanner' as NavItem, label: 'Scanner', icon: ScanSearch },
  { id: 'settings' as NavItem, label: 'Settings', icon: Settings },
];

const BottomNav: React.FC<BottomNavProps> = ({ activeItem, onSelect }) => (
  <nav className="bottom-nav" aria-label="Main navigation">
    {navItems.map(item => {
      const Icon = item.icon;
      const active = activeItem === item.id;
      return <button key={item.id} type="button" className={`nav-item ${active ? 'active' : ''}`} onClick={() => onSelect(item.id)} aria-current={active ? 'page' : undefined}>
        <Icon size={20} strokeWidth={active ? 2.5 : 2} /><span className="nav-label">{item.label}</span>
      </button>;
    })}
  </nav>
);
export default BottomNav;
